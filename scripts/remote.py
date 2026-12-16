"""Runs over SSH. Keep credentials and recordings outside release directories."""
import fcntl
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


def provision(web, rtc):
    for domain in (web, rtc):
        if not re.fullmatch(r'([a-zA-Z0-9][a-zA-Z0-9-]*\.)+[a-zA-Z]{2,63}', domain):
            raise ValueError('Invalid public domain')
    if web.lower() == rtc.lower():
        raise ValueError('Use separate station and RTC domains')
    if ENV.exists():
        settings = configuration()
        if (settings.get('WEB_DOMAIN'), settings.get('RTC_DOMAIN')) != (web, rtc):
            raise ValueError(f'Domains differ from {ENV}. Check the existing configuration.')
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
            for key in ['STUDIO_KEY', 'WORKER_KEY', 'WATCH_KEY', 'LIVEKIT_SECRET']:
                print(key + '=' + secrets.token_hex(32), file=out)
    print('Configuration:', ENV, '(existing credentials preserved)')


def compose(release, *args):
    env = dict(os.environ, RELEASE=release.name, RECORDINGS_HOST_DIR=str(SHARED / 'recordings'))
    sp.run(['docker', 'compose', '-p', 'podcaster', '--env-file', str(ENV),
            '-f', str(release / 'infrastructure/server.yaml'), *args], check=True, env=env)


def idle(url, key):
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


def activate(release, build):
    settings = configuration()
    rtc = 'https://' + settings['RTC_DOMAIN'] + '/'
    url = 'https://' + settings['WEB_DOMAIN']
    scale = 'render=0' if settings.get('RENDER_SIGNAL_URL') else 'render=1'
    previous = CURRENT.resolve(strict=True) if CURRENT.exists() else None
    compose(release, 'config', '--quiet')
    if build:
        compose(release, 'build')
    if previous:
        idle(url, settings['STUDIO_KEY'])
    args = ('up', '-d', '--wait', '--no-build', '--scale', scale)
    try:
        compose(release, *args)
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
    lock = (BASE / '.deploy.lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX)
    if action == 'provision':
        return provision(*args)
    if not ENV.exists():
        raise RuntimeError('Run make provision first')
    if action in ('status', 'logs'):
        if not CURRENT.exists():
            # A failed first installation has no current symlink yet.
            command = ['ps', '-a'] if action == 'status' else ['logs', '--tail', '100']
            return sp.run(['docker', 'compose', '-p', 'podcaster', *command], check=True)
        compose(CURRENT.resolve(strict=True), *(['ps'] if action == 'status' else ['logs', '--tail', '100']))
    elif action == 'deploy':
        commit, upload = args
        if not re.fullmatch('[0-9a-f]{40,64}', commit) or not re.fullmatch(r'\.station-[0-9a-f]{32}\.tar\.gz', upload):
            raise ValueError('Invalid release')
        release = RELEASES / commit
        archive = Path.home() / upload
        try:
            if not release.exists():
                with tempfile.TemporaryDirectory(dir=RELEASES) as temp:
                    sp.run(['tar', '-xzf', str(archive), '-C', temp], check=True)
                    Path(temp).rename(release)
        finally:
            archive.unlink(missing_ok=True)
        activate(release, True)
    elif action == 'rollback':
        activate(PREVIOUS.resolve(strict=True), False)
    else:
        raise ValueError('Unknown action')


if __name__ == '__main__':
    main(*sys.argv[1:])
