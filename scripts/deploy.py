"""Send a committed release to a Linux host over SSH."""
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


def deploy(action):
    host = os.environ.get('DEPLOY_HOST', '')
    if not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.@-]*', host):
        raise ValueError('Set DEPLOY_HOST to a user@host or an SSH alias')
    args = [action]
    if action == 'provision':
        args += [os.environ['WEB_DOMAIN'], os.environ['RTC_DOMAIN']]
    if action == 'deploy':
        version = os.getenv('VERSION')
        if not version and sp.check_output(['git', 'status', '--porcelain']):
            raise ValueError('Commit changes first or specify VERSION explicitly')
        commit = revision(version or 'HEAD')
        name = '.station-' + secrets.token_hex(16) + '.tar.gz'
        with tempfile.TemporaryFile() as archive:
            sp.run(['git', 'archive', '--format=tar.gz', commit], stdout=archive, check=True)
            archive.seek(0)
            sp.run(['ssh', host, 'umask 077 && cat > ' + name], stdin=archive, check=True)
        args += [commit, name]
    script = Path(__file__).with_name('remote.py').read_bytes()
    sp.run(['ssh', host, shlex.join(['python3', '-', *args])], input=script, check=True)


if __name__ == '__main__':
    try:
        deploy(sys.argv[1])
    except (KeyError, ValueError, OSError, sp.CalledProcessError) as exc:
        sys.exit(str(exc))
