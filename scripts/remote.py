"""Runs over SSH. Keep credentials and recordings outside release directories."""
import fcntl
import hashlib
import shutil
import http.cookiejar
import json
import os
from pathlib import Path
import re
import secrets
import subprocess as sp
import sys
import tempfile
import time
import urllib.request

BASE = Path.home() / 'podcaster'
SHARED = BASE / 'shared'
RELEASES = BASE / 'releases'
ENV = SHARED / 'station.env'
CURRENT = BASE / 'current'
PREVIOUS = BASE / 'previous'


def configuration():
    return dict(line.split('=', 1) for line in ENV.read_text().splitlines()
                if '=' in line and not line.startswith('#'))


def server_render(settings):
    enabled = settings.get('SERVER_RENDER', '1')
    if enabled not in ('0', '1'):
        raise ValueError('SERVER_RENDER must be 0 or 1')
    return enabled == '1'


def validate_domains(web, rtc):
    for domain in (web, rtc):
        if not re.fullmatch(r'([a-zA-Z0-9][a-zA-Z0-9-]*\.)+[a-zA-Z]{2,63}', domain):
            raise ValueError('Invalid public domain')
    if web.lower() == rtc.lower():
        raise ValueError('Use separate station and RTC domains')


def platform():
    sp.run(['docker', 'network', 'inspect', 'web-gateway'], stdout=sp.DEVNULL, check=True)
    arch = sp.check_output(['docker', 'version', '--format', '{{.Server.Os}}/{{.Server.Arch}}'],
                           text=True).strip()
    if arch not in ('linux/amd64', 'linux/arm64'):
        raise ValueError(f'Unsupported Docker platform: {arch}')
    return arch


def provision(web, rtc, gateway='caddy'):
    validate_domains(web, rtc)
    if gateway not in ('external', 'caddy'):
        raise ValueError('GATEWAY must be external or caddy')
    if ENV.exists():
        settings = configuration()
        if (settings.get('WEB_DOMAIN'), settings.get('RTC_DOMAIN')) != (web, rtc):
            raise ValueError(f'Domains differ from {ENV}. Check the existing configuration.')
        if settings.get('GATEWAY', 'caddy') != gateway:
            raise ValueError('Gateway differs from existing installation. Use a fresh installation.')
    if gateway == 'external':
        platform()
    sp.run(['docker', 'compose', 'version'], check=True)
    sp.run(['docker', 'info', '--format', '{{.ServerVersion}}'], check=True)
    SHARED.mkdir(exist_ok=True)
    # Create as the deployment user, then give the web container its dedicated directory.
    recordings = SHARED / 'recordings'
    if not recordings.exists():
        recordings.mkdir(mode=0o700)
    if recordings.stat().st_uid != 65532:
        sp.run(['docker', 'run', '--rm', '-v', str(recordings) + ':/recordings',
                'alpine:3.22', 'chown', '65532:65532', '/recordings'], check=True)
    if not ENV.exists():
        with ENV.open('x') as out:
            print('WEB_DOMAIN=' + web, 'RTC_DOMAIN=' + rtc, sep='\n', file=out)
            print('GATEWAY=' + gateway, file=out)
            for key in ['STUDIO_KEY', 'WORKER_KEY', 'WATCH_KEY', 'LIVEKIT_SECRET']:
                print(key + '=' + secrets.token_hex(32), file=out)
    print('Configuration:', ENV, '(existing credentials preserved)')


def compose(release, *args):
    filename = 'external.yaml' if configuration().get('GATEWAY') == 'external' else 'server.yaml'
    env = dict(os.environ, RELEASE=release.name, RECORDINGS_HOST_DIR=str(SHARED / 'recordings'))
    if filename == 'external.yaml':
        # A rollback may target a release packaged without a renderer image.
        env['SERVER_RENDER'] = '1' if (release / 'server-render').exists() else '0'
    sp.run(['docker', 'compose', '-p', 'podcaster', '--env-file', str(ENV),
            '-f', str(release / 'infrastructure' / filename), *args], check=True, env=env)


def control(release, action):
    web = 'signaliki-web' if configuration().get('GATEWAY') == 'external' else 'web'
    compose(release, 'exec', '-T', web, '/station', '-admin', action)


def idle(url, key):
    # The running release may still predate the private control socket.
    release = CURRENT.resolve(strict=True)
    file = 'external.yaml' if configuration().get('GATEWAY') == 'external' else 'server.yaml'
    manifest = release / 'infrastructure' / file
    if manifest.exists() and 'STUDIO_ORIGIN:' in manifest.read_text():
        return control(release, 'idle')
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    body = json.dumps({'Key': key}).encode()
    req = urllib.request.Request(url + '/api/login', data=body, headers={'Content-Type': 'application/json'})
    with client.open(req, timeout=8) as resp:
        if resp.status != 204:
            raise RuntimeError('Could not verify studio access')
    with client.open(url + '/api/config', timeout=8) as resp:
        room = json.load(resp)['room']
    with client.open(url + '/api/rooms/' + room + '/broadcast', timeout=8) as resp:
        if json.load(resp)['phase'] not in ('idle', 'ended', 'failed'):
            raise RuntimeError('Active broadcast. Finish it before deployment.')


def link(name, target):
    temp = BASE / ('.link-' + secrets.token_hex(8))
    temp.symlink_to(target)
    temp.replace(name)


def wait_ready(url, rtc):
    for _ in range(45):
        try:
            with urllib.request.urlopen(url + '/healthz', timeout=4) as response:
                if response.status != 204:
                    raise OSError('Unexpected station health response')
            with urllib.request.urlopen(rtc, timeout=4) as response:
                if response.status != 200 or response.read(32).strip() != b'OK':
                    raise OSError('Unexpected LiveKit health response')
            return
        except OSError as exc:
            error = exc
            time.sleep(2)
    raise RuntimeError(f'Check HTTPS endpoints {url}/healthz and {rtc}') from error


def gateway_configs(release, settings):
    validate_domains(settings['WEB_DOMAIN'], settings['RTC_DOMAIN'])
    source = release / 'infrastructure'
    template = (source / 'gateway.conf.template').read_text()
    grpc = (source / 'render.grpc.template').read_text()
    directory = release / 'gateway'
    directory.mkdir(exist_ok=True)
    health = '''location = / {
        set $health_backend signaliki-livekit:7880;
        proxy_pass http://$health_backend;
    }
    location / { return 404; }'''
    for role in ['web', 'rtc']:
        domain = settings[role.upper() + '_DOMAIN']
        config = template.replace('<DOMAIN>', domain).replace('<ROLE>', role)
        config = config.replace('<UPSTREAM>', 'signaliki-web:8090')
        config = config.replace('<EXTRA>', grpc if role == 'web' else health)
        config = config.replace('<PATH>', '/' if role == 'web' else '~ ^/rtc(?:/|$)')
        (directory / (domain + '.conf')).write_text(config)


def cached_parts():
    directory = BASE / 'image-cache'
    return [p.name for p in directory.glob('*') if re.fullmatch('[a-f0-9]{64}', p.name) and p.is_file()]


def restore_images(stage):
    index = stage / 'images.json'
    if not index.exists():  # FULL=1 or an older client
        return
    images = json.loads(index.read_text())
    if 'web.tar' not in images or set(images) - {'web.tar', 'render.tar'}:
        raise ValueError('Unexpected Docker bundle')
    cache = BASE / 'image-cache'
    cache.mkdir(mode=0o700, exist_ok=True)
    needed = set()
    for name, parts in images.items():
        with (stage / name).open('xb') as out:
            for digest in parts:
                if not re.fullmatch('[a-f0-9]{64}', digest):
                    raise ValueError('Invalid Docker layer ID')
                needed.add(digest)
                part = stage / 'parts' / digest
                src = part if part.exists() else cache / digest
                check = hashlib.sha256()
                if not src.is_file():
                    raise RuntimeError('Missing cached image data. Retry make deploy FULL=1')
                with src.open('rb') as stream:
                    while chunk := stream.read(1024 * 1024):
                        check.update(chunk)
                        out.write(chunk)
                if check.hexdigest() != digest:
                    if src != part:
                        src.unlink()
                    raise RuntimeError('Image data mismatch. Retry make deploy FULL=1')
    # Cache only one bundle. Rollback uses Docker images, never this cache.
    for digest in needed:
        incoming = stage / 'parts' / digest
        if incoming.exists():
            incoming.replace(cache / digest)
    for digest in set(cached_parts()) - needed:
        (cache / digest).unlink()
    shutil.rmtree(stage / 'parts')
    index.unlink()


def install(commit, upload, gateway):
    if not re.fullmatch('[0-9a-f]{40,64}', commit) or not re.fullmatch(r'\.station-[0-9a-f]{32}\.tar\.gz', upload):
        raise ValueError('Invalid release')
    release = RELEASES / commit
    archive = Path.home() / upload
    try:
        settings = configuration()
        if gateway != settings.get('GATEWAY', 'caddy'):
            raise ValueError('Gateway configuration changed during deployment')
        if not release.exists() or gateway == 'external':
            with tempfile.TemporaryDirectory(dir=RELEASES) as temp:
                sp.run(['tar', '-xzf', str(archive), '-C', temp], check=True)
                stage = Path(temp)
                if gateway == 'external':
                    platform()
                    gateway_configs(stage, settings)
                    print('VPS · Restore and verify Docker images', flush=True)
                    restore_images(stage)
                    image = stage / 'web.tar'
                    sp.run(['docker', 'load', '-i', str(image)], check=True)
                    image.unlink()
                    renderer = stage / 'render.tar'
                    if renderer.exists():
                        sp.run(['docker', 'load', '-i', str(renderer)], check=True)
                        renderer.unlink()
                        (stage / 'server-render').touch()
                    if release.exists():
                        marker = release / 'server-render'
                        if (stage / 'server-render').exists():
                            marker.touch()
                        else:
                            marker.unlink(missing_ok=True)
                if not release.exists():
                    stage.rename(release)
    finally:
        archive.unlink(missing_ok=True)
    activate(release, gateway != 'external')


def activate(release, build):
    settings = configuration()
    rtc = 'https://' + settings['RTC_DOMAIN'] + '/'
    url = 'https://' + settings['WEB_DOMAIN']
    scale = 'render=' + ('1' if server_render(settings) else '0')
    previous = CURRENT.resolve(strict=True) if CURRENT.exists() else None
    compose(release, 'config', '--quiet')
    if build:
        print('VPS · Build Docker images', flush=True)
        compose(release, 'build')
    if previous:
        idle(url, settings.get('STUDIO_KEY', ''))
    external = settings.get('GATEWAY') == 'external'
    args = ('up', '-d', '--wait', '--no-build')
    if not external:
        args += ('--scale', scale)
    pending = BASE / 'pending'
    if external and not previous:
        pending.unlink(missing_ok=True)
    try:
        compose(release, *args)
        if external and not previous:
            link(pending, release)
            print('Pending:', release.name, 'Install configs from ~/podcaster/pending/gateway/')
            print('After gateway reload run make activate. Do not start a broadcast yet.')
            return
        print('VPS · Check HTTPS', flush=True)
        wait_ready(url, rtc)
    except Exception:
        if previous:
            compose(previous, *args)
        raise
    if previous and previous != release:
        link(PREVIOUS, previous)
    link(CURRENT, release)
    print('Active:', release.name, url)


def main(action, *args):
    os.umask(0o077)
    RELEASES.mkdir(parents=True, exist_ok=True)
    with (BASE / '.deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return run(action, *args)


def run(action, *args):
    if action == 'provision':
        return provision(*args)
    if not ENV.exists():
        raise RuntimeError('Run make provision first')
    settings = configuration()
    gateway = settings.get('GATEWAY', 'caddy')
    if action in ('owner', 'recover-owner', 'notifications'):
        return control(CURRENT.resolve(strict=True), action)
    if action == 'profile':
        profile = {'gateway': gateway}
        if gateway == 'external':
            profile.update(platform=platform(), cached=cached_parts(), site=settings.get('STATION_SITE', 'default'),
                           server_render=server_render(settings))
        print(json.dumps(profile))
    elif action == 'activate':
        pending = BASE / 'pending'
        if gateway != 'external' or CURRENT.exists() or not pending.exists():
            raise ValueError('No pending first deployment')
        release = pending.resolve(strict=True)
        url = 'https://' + settings['WEB_DOMAIN']
        wait_ready(url, 'https://' + settings['RTC_DOMAIN'] + '/')
        link(CURRENT, release)
        pending.unlink()
        print('Active:', release.name, url)
    elif action in ('status', 'logs'):
        if not CURRENT.exists():
            # A failed first installation has no current symlink yet.
            command = ['ps', '-a'] if action == 'status' else ['logs', '--tail', '100']
            return sp.run(['docker', 'compose', '-p', 'podcaster', *command], check=True)
        compose(CURRENT.resolve(strict=True), *(['ps'] if action == 'status' else ['logs', '--tail', '100']))
    elif action == 'deploy':
        install(*args)
    elif action == 'rollback':
        activate(PREVIOUS.resolve(strict=True), False)
    else:
        raise ValueError('Unknown action')


if __name__ == '__main__':
    main(*sys.argv[1:])
