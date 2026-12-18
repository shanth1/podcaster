"""Local controller. One isolated Compose project and one state file per checkout."""
import fcntl
import hashlib
import json
import ipaddress
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import socket
import ssl
import subprocess as sp
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / 'tmp/runtime'
STATE = RUNTIME / 'state.json'
PROJECT = 'station-' + hashlib.sha256(str(ROOT).encode()).hexdigest()[:12]
AUTH = ROOT / 'data/access'
LOG = RUNTIME / 'station.log'


def settings():
    defaults = {}
    if Path('.env').exists():
        for line in Path('.env').read_text().splitlines():
            line = line.strip()
            if line and not line.startswith('#'):
                name, value = line.split('=', 1)
                defaults[name] = value.strip()
    env = {**defaults, **os.environ}
    for flag in ['LAN', 'GPU', 'MOCK', 'NATIVE', 'PASSKEYS']:
        if env.get(flag, '0') not in ('0', '1'):
            raise ValueError(flag + ' must be 0 or 1')
    lan, gpu, mock = (env.get(k) == '1' for k in ['LAN', 'GPU', 'MOCK'])
    network = env.get('NETWORK', 'lan' if lan else 'local')
    if network not in ('tailscale', 'local', 'lan'):
        raise ValueError('NETWORK must be local, lan or tailscale')
    lan = network != 'local'
    passkeys = env.get('PASSKEYS') == '1'
    if passkeys and (mock or network == 'lan'):
        raise ValueError('Passkeys require localhost or NETWORK=tailscale')
    if mock and (lan or gpu):
        raise ValueError('MOCK only supports localhost without GPU')
    site = env.get('SITE', 'default')
    if not re.fullmatch('[a-z][a-z0-9-]*', site) or not Path('frontend/sites', site, 'site.json').exists():
        raise ValueError('Unknown site')
    port = int(env.get('LAN_PORT' if lan else 'STATION_PORT', 8443 if lan else 8080 if mock else 8090))
    if not 1 <= port <= 65535:
        raise ValueError('Invalid port')
    signal_port = int(env.get('SIGNAL_PORT', 18880 if lan else 17880))
    if not 1024 <= signal_port <= 65533:
        raise ValueError('Invalid SIGNAL_PORT')
    return dict(passkeys=passkeys, network=network, signal=signal_port, auto_signal='SIGNAL_PORT' not in env, lan=lan, gpu=gpu, mock=mock, native=mock or gpu or env.get('NATIVE') == '1',
                site=site, port=port, ip=env.get('STATION_MEDIA_IP', ''),
                recordings=str(Path(env.get('RECORDINGS_DIR', 'recordings')).resolve()))


def secret(name):
    AUTH.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = AUTH / name
    if not path.exists():
        with path.open('x') as stream:
            stream.write(secrets.token_hex(24) + '\n')
        path.chmod(0o600)
    return path.read_text().strip()


def environment(s):
    cfg = s['config']
    env = dict(os.environ, STATION_SITE=cfg['site'], RECORDINGS_DIR=cfg['recordings'])
    if cfg['mock']:
        return env
    lan = cfg['lan']
    bind = s['host'] + ':' + str(cfg['port'])
    port = s['signal']
    env.update(TCP_PORT=str(port+1), UDP_PORT=str(port+2), LIVEKIT_API=f'http://127.0.0.1:{port}',
               RENDER_SIGNAL_URL=f'ws://127.0.0.1:{port}', STATION_MEDIA_IP=s['ip'], LIVEKIT_SECRET=secret('livekit'), WORKER_KEY=secret('worker'),
               SIGNAL_PORT=str(port), DEV_BIND=bind, DEV_LOOPBACK='0' if lan else '1',
               DEV_UID=str(os.getuid()), DEV_GID=str(os.getgid()), DEV_RECORDINGS=cfg['recordings'],
               DEV_TLS=str(ROOT / s['tls']), STATION_LAN_DIR='/tls' if lan else '',
               LIVEKIT_URL='wss://' + s['domain'] + ':' + str(cfg['port']) if lan else f'ws://127.0.0.1:{cfg["port"]}')
    if cfg['native']:
        env.pop('STATION_LAN_DIR', None)
        env.pop('DEV_LOOPBACK', None)
    if lan:
        env['STATION_TLS_DOMAIN'] = s['domain'] if cfg['network'] == 'tailscale' else ''
        Path("data/pair").mkdir(parents=True, exist_ok=True, mode=0o700)
        env.update(PAIR_DIR=str(ROOT / "data/pair"), STUDIO_KEY=secret('studio'), WATCH_KEY=secret('watch'))
    env['STUDIO_ORIGIN'] = ''
    if cfg.get('passkeys'):
        env['STUDIO_ORIGIN'] = s['url']
        env['STUDIO_DIR'] = str(ROOT / 'data/studio')
    if cfg['gpu']:
        env['BEVY_RENDERER'] = str(ROOT / 'renderer-bevy/target/release/station-bevy')
    return env


def compose(s, *args):
    cmd = ['docker', 'compose', '-p', PROJECT, '-f', 'infrastructure/local.yaml']
    if not s['config']['native']:
        cmd += ['-f', 'infrastructure/dev.yaml']
    sp.run(cmd + list(args), env=environment(s), check=True)


def save(s):
    tmp = STATE.with_suffix('.new')
    tmp.write_text(json.dumps(s))
    tmp.replace(STATE)


def owned(s):
    if not s.get('pid'):
        return False
    result = sp.run(['ps', '-ww', '-p', str(s['pid']), '-o', 'command='], capture_output=True, text=True)
    return result.stdout.strip().startswith(str(ROOT / 'bin' / s['binary']) + ' ')


def stop(s):
    if not s:
        print('Already stopped')
        return
    if owned(s):
        os.kill(s['pid'], signal.SIGTERM)
        for _ in range(100):
            if not owned(s):
                break
            time.sleep(.1)
        else:
            raise RuntimeError('Still stopping. Retry make down.')
    if s.get('compose'):
        compose(s, 'down', '--remove-orphans')
    STATE.unlink(missing_ok=True)
    print('Stopped')


def ready(s):
    if s['config']['native'] and not owned(s):
        return False
    try:
        handlers = [urllib.request.ProxyHandler({})]
        if s['config']['network']=='lan':
            ctx = ssl.create_default_context(cafile=str(Path(s['tls']) / 'podcaster-ca.crt'))
            handlers.append(urllib.request.HTTPSHandler(context=ctx))
        path = '/api/config' if s['config']['mock'] else '/healthz'
        with urllib.request.build_opener(*handlers).open(s['url'] + path, timeout=1) as r:
            return r.status in (200, 204)
    except OSError:
        return False


def status(s):
    if not s:
        print('Stopped')
        return
    cfg = s['config']
    print('Running' if ready(s) else 'Not ready', '·', 'native' if cfg['native'] else 'Docker',
          '·', 'mock' if cfg['mock'] else 'GPU' if cfg['gpu'] else 'CPU', '·', cfg['site'])
    if not cfg['mock']:
        print('LiveKit', s['signal'], 'TCP ·', s['signal']+1, 'TCP ·', s['signal']+2, 'UDP')
    print('Studio ', s['url'] + '/studio')
    print('Viewer ', s['url'] + '/watch')
    if cfg.get('passkeys'):
        print('Owner   make owner | make recover-owner')
    elif cfg['lan']:
        crt = Path(s['tls']) / 'podcaster-ca.crt'
        print('Access  data/access/studio and data/access/watch')
        print('Owner   make pair')
        if crt.exists():
            print('CA     ', crt)
            print('SHA256 ', hashlib.sha256(ssl.PEM_cert_to_DER_cert(crt.read_text())).digest().hex(':'))


def doctor(cfg):
    tools = ['go'] if cfg['mock'] else ['docker']
    if cfg['native'] and not cfg['mock']:
        tools += ['go', 'yarn', 'node', 'ffmpeg', 'cc']
    if cfg['network']=='tailscale':
        tools.append('tailscale')
    if cfg['gpu']:
        tools += ['cargo']
    missing = [name for name in tools if not shutil.which(name)]
    if missing:
        raise RuntimeError('Missing: ' + ', '.join(missing))
    if not cfg['mock']:
        sp.run(['docker', 'compose', 'version'], check=True)
        sp.run(['docker', 'info', '--format', '{{.ServerVersion}}'], check=True)
    print('Tools OK:', ', '.join(tools))


def media_ports(cfg, ip):
    # Docker Desktop can reserve a port even when a native bind would succeed.
    published = sp.check_output(['docker', 'ps', '--format', '{{.Ports}}'], text=True)
    for offset in range(0, 60 if cfg['auto_signal'] else 1, 3):
        port = cfg['signal'] + offset
        if cfg['port'] in range(port, port+3):
            continue
        try:
            for index in range(3):
                if f':{port+index}->' in published:
                    raise OSError('Published by a container')
                with socket.socket(socket.AF_INET, socket.SOCK_DGRAM if index==2 else socket.SOCK_STREAM) as probe:
                    probe.bind(('127.0.0.1' if index==0 else ip, port+index))
            return port
        except OSError:
            continue
    raise RuntimeError('LiveKit ports unavailable. Set SIGNAL_PORT to the start of a free port range.')


def prepare(cfg):
    doctor(cfg)
    ip = cfg['ip']
    domain = None
    if cfg['network']=='tailscale':
        info = json.loads(sp.check_output(['tailscale','status','--json']))
        domain = info['Self']['DNSName'].rstrip('.')
        ip = next((x for x in info['Self']['TailscaleIPs'] if ':' not in x), '')
        if not domain.endswith('.ts.net') or not ip:
            raise RuntimeError('Enable Tailscale with MagicDNS and HTTPS first')
    if not cfg['mock'] and not ip:
        ip = sp.check_output(['sh', '-c', '. scripts/address.sh; echo "$STATION_MEDIA_IP"'], text=True).strip()
    if not cfg['mock']:
        socket.inet_pton(socket.AF_INET, ip)
    host = ip if cfg['lan'] else '127.0.0.1'
    if cfg['network']=='lan' and not any(ipaddress.ip_address(ip) in ipaddress.ip_network(cidr)
                                        for cidr in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')):
        raise ValueError('LAN requires a private IPv4 address')
    tls = 'data/certificates/' + ip if cfg['lan'] else 'tmp/runtime/empty'
    Path(tls).mkdir(mode=0o700, parents=True, exist_ok=True)
    if domain:
        sp.run(['tailscale','cert','--cert-file='+tls+'/server.pem','--key-file='+tls+'/server.key',domain],check=True)
    elif cfg['lan']:
        # Reuse a previously trusted certificate without exposing access keys in the TLS mount.
        old = Path('tmp/lan', ip)
        names = ['server.pem','server.key','podcaster-ca.crt']
        if not any(Path(tls).iterdir()) and all((old / name).is_file() for name in names):
            for name in names:
                shutil.copyfile(old / name, Path(tls) / name)
    if cfg.get('passkeys'):
        Path('data/studio').mkdir(mode=0o700, parents=True, exist_ok=True)
        if not cfg['lan']:
            domain = 'localhost'
    domain = domain or host
    s = dict(config=cfg, ip=ip, host=host, domain=domain, tls=tls,
             signal=None if cfg['mock'] else media_ports(cfg, ip),
             url=('https' if cfg['lan'] else 'http') + '://' + domain + ':' + str(cfg['port']))
    if not cfg['mock']:
        Path('data/pair').mkdir(mode=0o700, parents=True, exist_ok=True)
        template = Path('infrastructure/livekit.local.yaml').read_text()
        template = re.sub(r'1788[012]', lambda m: str(s['signal'] + int(m.group()) - 17880), template)
        (RUNTIME / 'livekit.yaml').write_text(template)
        Path(cfg['recordings']).mkdir(mode=0o700, parents=True, exist_ok=True)
    if cfg['native']:
        targets = ['simulator'] if cfg['mock'] else ['build']
        sp.run(['make'] + targets + (['bevy-build'] if cfg['gpu'] else []), env=environment(s), check=True)
    else:
        compose(s, 'build')
    return s


def start(cfg):
    s = prepare(cfg)
    addr = s['host'] + ':' + str(cfg['port'])
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        probe.bind((s['host'], cfg['port']))
    try:
        if not cfg['mock']:
            s['compose'] = True
            save(s)
            compose(s, 'up', '-d', '--wait')
        if cfg['native']:
            s['binary'] = 'station-simulator' if cfg['mock'] else 'station-server'
            args = [str(ROOT / 'bin' / s['binary']), '-addr', addr]
            if not cfg['mock']:
                args += ['-worker', 'bin/station-render', '-rpc', '127.0.0.1:0']
            if cfg['lan']:
                args += ['-lan', s['tls']]
            with LOG.open('w') as log:
                proc = sp.Popen(args, env=environment(s), start_new_session=True, stdin=sp.DEVNULL, stdout=log, stderr=log)
            s['pid'] = proc.pid
            save(s)
        for _ in range(100):
            if ready(s):
                status(s)
                return
            if cfg['native'] and proc.poll() is not None:
                break
            time.sleep(.15)
        if cfg['native']:
            print(LOG.read_text()[-1500:], file=sys.stderr)
        raise RuntimeError('Station health check failed')
    except BaseException:
        stop(s)
        raise


def main(action):
    os.chdir(ROOT)
    os.umask(0o077)
    RUNTIME.mkdir(parents=True, exist_ok=True)
    with (RUNTIME / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        dispatch(action, lock)


def dispatch(action, lock):
    s = json.loads(STATE.read_text()) if STATE.exists() else None
    if action == 'status':
        status(s)
    elif action == 'doctor':
        doctor(settings())
    elif action == 'setup':
        if s:
            raise RuntimeError('Run make down before setup')
        prepare(settings())
    elif action == 'up':
        if s:
            status(s)
            if not ready(s) or settings() != s['config']:
                raise RuntimeError('Run make down before changing configuration')
        else:
            start(settings())
    elif action == 'down':
        stop(s)
    elif action == 'restart':
        cfg = s['config'] if s else settings()
        stop(s)
        start(cfg)
    elif not s:
        raise RuntimeError('Run make up first')
    elif action in ('owner', 'recover-owner', 'notifications'):
        if not s['config'].get('passkeys'):
            raise RuntimeError('Start with PASSKEYS=1 or use ENV=prod for SSH')
        if s['config']['native']:
            sp.run(['bin/station-server', '-admin', action], env=environment(s), check=True)
        else:
            compose(s, 'exec', '-T', 'web', '/station', '-admin', action)
    elif action == 'pair':
        if s['config'].get('passkeys'):
            raise ValueError('Use make owner with PASSKEYS=1')
        if not s['config']['lan'] or not ready(s):
            raise ValueError('Pairing requires a running HTTPS station')
        pin = f'{secrets.randbelow(100000000):08d}'
        path = Path('data/pair/pair.json')
        temporary = path.with_suffix('.new')
        temporary.write_text(json.dumps({'pin': pin, 'until': int(time.time()) + 300}))
        temporary.replace(path)
        print('One-time studio code (5 min):', pin)
    elif action == 'logs':
        lock.close()
        if s['config']['native']:
            sp.run(['tail', '-n', '80', '-f', str(LOG)], check=True)
        else:
            compose(s, 'logs', '-f', '--tail', '80')
    elif action == 'test-e2e':
        if s['config']['mock'] or not ready(s):
            raise RuntimeError('Start a real, idle station first')
        env = dict(environment(s), STATION_URL=s['url'])
        if s['config']['network']=='lan':
            sp.run(['sh', 'tests/browser/lan.sh'], env=env, check=True)
        else:
            for test in ['devices', 'station']:
                sp.run([sys.executable, 'tests/browser/' + test + '.py'], env=env, check=True)
    else:
        raise ValueError('Unknown action')


if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except (ValueError, OSError, RuntimeError, sp.CalledProcessError) as exc:
        sys.exit(str(exc))
