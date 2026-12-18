"""Send a committed release to a Linux host over SSH."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess as sp
import sys
import tempfile
import tarfile
import time


def revision(ref):
    commit = sp.check_output(['git', 'rev-parse', '--verify', '--end-of-options',
                              ref + '^{commit}'], text=True).strip()
    if not re.fullmatch('[0-9a-f]{40,64}', commit):
        raise ValueError('Invalid Git commit')
    for name in ['infrastructure/server.yaml', 'backend/cmd/server/main.go', 'frontend/package.json']:
        sp.run(['git', 'cat-file', '-e', commit + ':' + name], check=True)
    return commit


def remote(host, *args, capture=False):
    script = Path(__file__).with_name('remote.py').read_bytes()
    return sp.run(['ssh', host, shlex.join(['python3', '-', *args])], input=script,
                  stdout=sp.PIPE if capture else None, check=True).stdout


@contextmanager
def stage(label):
    start = time.monotonic()
    print(f'→ {label}', flush=True)
    yield
    print(f'✓ {label} · {time.monotonic() - start:.1f} s', flush=True)


def upload_archive(host, name, archive):
    size = archive.seek(0, os.SEEK_END)
    archive.seek(0)
    start = last = time.monotonic()
    sent = 0
    with sp.Popen(['ssh', host, 'umask 077 && cat > ' + name], stdin=sp.PIPE) as proc:
        while chunk := archive.read(256 * 1024):
            proc.stdin.write(chunk)
            sent += len(chunk)
            now = time.monotonic()
            if sent == size or now - last >= 1:
                speed = sent / max(now - start, .001)
                print(f'  SSH {sent*100/size:5.1f}% · {sent/1e6:.1f}/{size/1e6:.1f} MB'
                      f' · {speed/1e6:.1f} MB/s · ETA {(size-sent)/speed:.0f} s', flush=True)
                last = now
        proc.stdin.close()
        if proc.wait():
            raise sp.CalledProcessError(proc.returncode, ['ssh', host, 'upload'])


def image_parts(image):
    # Preserve the exact docker-load archive including headers and padding.
    # Split at large layer boundaries so a changed manifest cannot shift them.
    offset = 0
    with tarfile.open(image, 'r:') as tar, image.open('rb') as raw:
        for entry in tar:
            if not entry.isfile() or entry.size < 128 * 1024:
                continue
            if entry.offset_data > offset:
                yield raw.read(entry.offset_data - offset)
            yield raw.read(entry.size)
            offset = entry.offset_data + entry.size
        tail = raw.read()
        if tail:
            yield tail


def pack_layers(directory, images, cached):
    folder = directory / 'parts'
    folder.mkdir()
    manifest = {}
    reused = total = 0
    for image in images:
        manifest[image] = []
        for blob in image_parts(directory / image):
            digest = hashlib.sha256(blob).hexdigest()
            manifest[image].append(digest)
            total += len(blob)
            path = folder / digest
            if digest in cached or path.exists():
                reused += len(blob)
            else:
                path.write_bytes(blob)
    (directory / 'images.json').write_text(json.dumps(manifest))
    print(f'  Reused {reused/1e6:.1f} of {total/1e6:.1f} MB before compression', flush=True)
    return ['images.json', 'parts']


def package_external(commit, platform, site, archive, server_render=True, cached=None):
    if platform not in ('linux/amd64', 'linux/arm64'):
        raise ValueError(f'Unsupported Docker platform: {platform}')
    files = ['infrastructure/' + name for name in
             ('external.yaml', 'livekit.server.yaml', 'gateway.conf.template', 'render.grpc.template')]
    with tempfile.TemporaryDirectory() as temp:
        # Use the selected Git tree even when VERSION differs from the checkout.
        with tempfile.TemporaryFile() as source:
            sp.run(['git', 'archive', commit, 'backend', 'frontend', 'infrastructure'],
                   stdout=source, check=True)
            source.seek(0)
            sp.run(['tar', '-xf', '-', '-C', temp], stdin=source, check=True)
        for name in files:
            if not (Path(temp) / name).is_file():
                raise ValueError(f'{commit} lacks {name}. Choose a release with external gateway support.')
        targets = [('web', 'web', ['--build-arg', 'STATION_SITE=' + site])]
        if server_render and 'signaliki-render:' in (Path(temp) / 'infrastructure/external.yaml').read_text():
            targets.append(('renderer', 'render', []))

        def build(target):
            stage_name, name, extra = target
            with stage(f'Local build · {stage_name} · {platform}'):
                sp.run(['docker', 'buildx', 'build', '--progress=plain', '--platform', platform, '--target', stage_name,
                        *extra, '-t', f'podcaster-{name}:' + commit, '-f', 'infrastructure/Dockerfile',
                        '--output', f'type=docker,dest={name}.tar', '.'], cwd=temp, check=True)
            return name + '.tar'

        with ThreadPoolExecutor(max_workers=2) as pool:
            images = list(pool.map(build, targets))
        with stage('Package images'):
            files += images if cached is None else pack_layers(Path(temp), images, cached)
            sp.run(['tar', '-czf', '-', *files], cwd=temp, stdout=archive, check=True)


def deploy(action):
    host = os.environ.get('DEPLOY_HOST', '')
    if not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.@-]*', host):
        raise ValueError('Set DEPLOY_HOST to a user@host or an SSH alias')
    if action == 'worker':
        # Capture only the two required values. Never put the key on a command line.
        data = sp.check_output(['ssh', host, "test -L podcaster/current && "
                                "grep -E '^(WEB_DOMAIN|WORKER_KEY)=' podcaster/shared/station.env"],
                               text=True)
        settings = dict(line.split('=', 1) for line in data.splitlines())
        os.environ['WORKER_URL'] = 'https://' + settings['WEB_DOMAIN']
        os.environ['WORKER_KEY'] = settings['WORKER_KEY']
        os.execv('bin/station-render', ['bin/station-render'])
    args = [action]
    if action == 'provision':
        args += [os.environ['WEB_DOMAIN'], os.environ['RTC_DOMAIN'], os.getenv('GATEWAY', 'caddy')]
    if action == 'deploy':
        version = os.getenv('VERSION')
        if not version and sp.check_output(['git', 'status', '--porcelain']):
            raise ValueError('Commit changes first or specify VERSION explicitly')
        commit = revision(version or 'HEAD')
        name = '.station-' + secrets.token_hex(16) + '.tar.gz'
        with tempfile.TemporaryFile() as archive:
            with stage('Check server profile'):
                profile = json.loads(remote(host, 'profile', capture=True))
            if profile['gateway'] == 'external':
                package_external(commit, profile['platform'], profile['site'], archive,
                                 profile.get('server_render', True),
                                 None if os.getenv('FULL') == '1' else set(profile.get('cached', [])))
            else:
                sp.run(['git', 'archive', '--format=tar.gz', commit], stdout=archive, check=True)
            with stage('Upload ' + commit[:10]):
                upload_archive(host, name, archive)
        args += [commit, name, profile['gateway']]
    if action == 'deploy':
        with stage('Install and verify HTTPS'):
            remote(host, *args)
    else:
        remote(host, *args)


if __name__ == '__main__':
    try:
        deploy(sys.argv[1])
    except (KeyError, ValueError, OSError, tarfile.TarError, sp.CalledProcessError) as exc:
        sys.exit(str(exc))
