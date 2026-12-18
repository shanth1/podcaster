"""Send a committed release to a Linux host over SSH."""
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess as sp
import sys
import tempfile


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


def package_external(commit, platform, site, archive, server_render=False):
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
        sp.run(['docker', 'buildx', 'build', '--platform', platform, '--target', 'web',
                '--build-arg', 'STATION_SITE=' + site, '-t', 'podcaster-web:' + commit,
                '-f', 'infrastructure/Dockerfile', '--output', 'type=docker,dest=web.tar', '.'],
               cwd=temp, check=True)
        files.append('web.tar')
        if server_render:
            if 'signaliki-render:' not in (Path(temp) / 'infrastructure/external.yaml').read_text():
                raise ValueError('This release lacks server rendering with the external gateway')
            sp.run(['docker', 'buildx', 'build', '--platform', platform, '--target', 'renderer',
                    '-t', 'podcaster-render:' + commit, '-f', 'infrastructure/Dockerfile',
                    '--output', 'type=docker,dest=render.tar', '.'], cwd=temp, check=True)
            files.append('render.tar')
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
            profile = json.loads(remote(host, 'profile', capture=True))
            if profile['gateway'] == 'external':
                package_external(commit, profile['platform'], profile['site'], archive, profile.get('server_render', False))
            else:
                sp.run(['git', 'archive', '--format=tar.gz', commit], stdout=archive, check=True)
            archive.seek(0)
            sp.run(['ssh', host, 'umask 077 && cat > ' + name], stdin=archive, check=True)
        args += [commit, name, profile['gateway']]
    remote(host, *args)


if __name__ == '__main__':
    try:
        deploy(sys.argv[1])
    except (KeyError, ValueError, OSError, sp.CalledProcessError) as exc:
        sys.exit(str(exc))
