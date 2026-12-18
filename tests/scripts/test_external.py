import io
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

from scripts import deploy, remote


class ExternalDeployment(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.env = self.root / 'station.env'
        self.env.write_text('WEB_DOMAIN=web.example.org\nRTC_DOMAIN=rtc.example.org\n'
                            'STUDIO_KEY=test\nGATEWAY=external\n')
        paths = patch.multiple(remote, BASE=self.root, CURRENT=self.root / 'current',
                               PREVIOUS=self.root / 'previous', ENV=self.env)
        paths.start()
        self.addCleanup(paths.stop)

    def test_render_default_is_independent_of_worker_url(self):
        for settings in ({}, {'RENDER_SIGNAL_URL': 'wss://rtc.example.org'}):
            self.assertTrue(remote.server_render(settings))
            self.assertFalse(remote.server_render(dict(settings, SERVER_RENDER='0')))
        with self.assertRaises(ValueError):
            remote.server_render({'SERVER_RENDER': 'no'})

    def test_delta_preserves_docker_tar_and_rejects_bad_cache(self):
        def bundle(version):
            stage = self.root / str(version)
            stage.mkdir()
            image = stage / 'web.tar'
            with tarfile.open(image, 'w') as archive:
                for name, blob in [('manifest', bytes(version)), ('layer', b'x' * 200001)]:
                    entry = tarfile.TarInfo(name)
                    entry.size = len(blob)
                    archive.addfile(entry, io.BytesIO(blob))
            original = image.read_bytes()
            deploy.pack_layers(stage, ['web.tar'], set(remote.cached_parts()))
            image.unlink()
            return stage, original

        for version in (1, 2):
            stage, original = bundle(version)
            if version == 2:
                self.assertLess(sum(p.stat().st_size for p in (stage / 'parts').iterdir()), 20000)
            remote.restore_images(stage)
            self.assertEqual((stage / 'web.tar').read_bytes(), original)
            remote.restore_images(stage)  # full archive needs no processing
        stage, _ = bundle(3)
        layer = max((self.root / 'image-cache').iterdir(), key=lambda p: p.stat().st_size)
        layer.write_bytes(b'broken')
        with self.assertRaisesRegex(RuntimeError, 'FULL=1'):
            remote.restore_images(stage)
        self.assertNotIn(layer.name, remote.cached_parts())

    @patch('scripts.deploy.sp.Popen')
    def test_upload_progress_and_ssh_error(self, popen):
        proc = popen.return_value.__enter__.return_value
        proc.wait.return_value = 0
        data = b'x' * 310000
        with patch('sys.stdout', new_callable=io.StringIO) as log:
            deploy.upload_archive('station', 'bundle.tar.gz', io.BytesIO(data))
        self.assertIn('100.0%', log.getvalue())
        self.assertIn('MB/s', log.getvalue())
        self.assertEqual(b''.join(c.args[0] for c in proc.stdin.write.call_args_list), data)
        proc.wait.return_value = 255
        with self.assertRaises(subprocess.CalledProcessError):
            deploy.upload_archive('station', 'bundle.tar.gz', io.BytesIO(data))

    def test_external_package_and_routes(self):
        # A tiny Git tree exercises the actual archive workflow without a Docker daemon.
        repo = self.root / 'repo'
        for directory in ['backend', 'frontend', 'infrastructure']:
            (repo / directory).mkdir(parents=True)
            (repo / directory / 'private-source').touch()
        for name in ['external.yaml', 'gateway.conf.template', 'render.grpc.template', 'livekit.server.yaml']:
            shutil.copyfile(Path('infrastructure') / name, repo / 'infrastructure' / name)
        subprocess.run(['git', 'init', '-q'], cwd=repo, check=True)
        subprocess.run(['git', 'add', '.'], cwd=repo, check=True)
        tree = subprocess.check_output(['git', 'write-tree'], cwd=repo, text=True).strip()
        run = subprocess.run

        def build(args, **kwargs):
            if args[0] == 'git':
                kwargs['cwd'] = repo
            if args[0] != 'docker':
                return run(args, **kwargs)
            self.assertIn('linux/amd64', args)
            target = args[args.index('--target') + 1]
            self.assertIn(target, ('web', 'renderer'))
            filename = 'web.tar' if target == 'web' else 'render.tar'
            (Path(kwargs['cwd']) / filename).write_bytes(b'image')

        with tempfile.TemporaryFile() as output, patch.object(deploy.sp, 'run', side_effect=build):
            deploy.package_external(tree, 'linux/amd64', 'default', output, server_render=False)
            output.seek(0)
            with tarfile.open(fileobj=output) as archive:
                self.assertIn('web.tar', archive.getnames())
                self.assertFalse(any('private-source' in path for path in archive.getnames()))
                self.assertNotIn('render.tar', archive.getnames())
        with tempfile.TemporaryFile() as output, patch.object(deploy.sp, 'run', side_effect=build):
            deploy.package_external(tree, 'linux/amd64', 'default', output)
            output.seek(0)
            with tarfile.open(fileobj=output) as archive:
                self.assertIn('render.tar', archive.getnames())
        remote.gateway_configs(repo, remote.configuration())
        web = (repo / 'gateway/web.example.org.conf').read_text()
        rtc = (repo / 'gateway/rtc.example.org.conf').read_text()
        self.assertIn('signaliki-web:18091', web)
        self.assertIn('grpc_pass grpc://$', web)
        self.assertIn('set $health_backend signaliki-livekit:7880', rtc)
        self.assertIn('location ~ ^/rtc(?:/|$)', rtc)
        self.assertIn('set $backend signaliki-web:8090', rtc)
        self.assertIn('location / { return 404; }', rtc)
        self.assertNotIn('grpc_pass', rtc)
        self.assertNotIn('<', web + rtc)

    @patch('scripts.remote.wait_ready')
    @patch('scripts.remote.idle')
    @patch('scripts.remote.compose')
    def test_first_activation_update_and_rollback(self, compose, idle, ready):
        old, new = self.root / 'old', self.root / 'new'
        old.mkdir()
        new.mkdir()
        remote.activate(old, False)
        ready.assert_not_called()
        self.assertFalse(remote.CURRENT.exists())
        self.assertEqual((self.root / 'pending').resolve(), old)
        ready.side_effect = RuntimeError('missing TLS')
        with self.assertRaises(RuntimeError):
            remote.run('activate')
        self.assertFalse(remote.CURRENT.exists())
        ready.side_effect = None
        remote.run('activate')
        self.assertEqual(remote.CURRENT.resolve(), old)
        with self.assertRaises(ValueError):
            remote.run('activate')
        remote.activate(new, False)
        idle.assert_called_once_with('https://web.example.org', 'test')
        remote.run('rollback')
        self.assertEqual(remote.CURRENT.resolve(), old)
        for call in compose.call_args_list:
            self.assertNotIn('build', call.args)
            self.assertNotIn('--scale', call.args)

    def test_no_implicit_migration(self):
        with self.assertRaises(ValueError):
            remote.provision('web.example.org', 'rtc.example.org', 'caddy')

    @patch('scripts.deploy.os.execv')
    @patch('scripts.deploy.sp.check_output')
    def test_worker_secret_stays_out_of_arguments(self, ssh, execute):
        ssh.return_value = 'WORKER_KEY=private-key\nWEB_DOMAIN=web.example.org\n'
        with patch.dict(os.environ, {'DEPLOY_HOST': 'test'}):
            execute.side_effect = SystemExit()
            with self.assertRaises(SystemExit):
                deploy.deploy('worker')
            self.assertEqual(os.environ['WORKER_URL'], 'https://web.example.org')
            self.assertEqual(os.environ['WORKER_KEY'], 'private-key')
            self.assertNotIn('private-key', str(execute.call_args))
