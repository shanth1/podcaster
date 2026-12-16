import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from scripts import station, remote


class Controller(unittest.TestCase):
    def test_flags(self):
        with patch.dict(os.environ, {'GPU':'1','LAN':'1','SITE':'classroom'}, clear=True):
            cfg = station.settings()
            self.assertTrue(cfg['native'])
            self.assertEqual(cfg['network'], 'lan')
            self.assertEqual(cfg['site'], 'classroom')
            self.assertEqual(cfg['port'], 8443)
            os.environ['MOCK'] = '1'
            with self.assertRaises(ValueError):
                station.settings()

    def test_invalid_site(self):
        with patch.dict(os.environ, {'SITE':'../other'}, clear=True):
            with self.assertRaises(ValueError):
                station.settings()

    def test_restart_and_stop(self):
        with tempfile.TemporaryDirectory() as d, patch.object(station, 'RUNTIME',Path(d)), patch.object(station,'STATE',Path(d)/'state.json'), patch.object(station,'compose') as compose, patch.object(station,'start') as start:
            state={'config':{'gpu':True,'site':'classroom'},'compose':True}
            station.save(state)
            station.main('restart')
            station.main('down')
            compose.assert_called_once_with(state,'down','--remove-orphans')
            start.assert_called_once_with(state['config'])

    def test_refuses_ambiguous_flags(self):
        with patch.dict(os.environ, {'GPU':'yes'}, clear=True):
            with self.assertRaises(ValueError):
                station.settings()


class Releases(unittest.TestCase):
    def test_domains_must_match_existing_install(self):
        with tempfile.TemporaryDirectory() as d:
            env = Path(d) / 'station.env'
            env.write_text('WEB_DOMAIN=web.example.org\nRTC_DOMAIN=rtc.example.org\n')
            with patch.object(remote, 'ENV', env), patch.object(remote.sp, 'run') as run:
                with self.assertRaisesRegex(ValueError, 'Domains differ'):
                    remote.provision('web.example.org', 'other.example.org')
                run.assert_not_called()

    @patch('scripts.remote.time.sleep')
    @patch('scripts.remote.urllib.request.urlopen')
    def test_livekit_unavailable(self, request, sleep):
        web = MagicMock()
        web.__enter__.return_value.status = 204
        rtc = MagicMock()
        rtc.__enter__.return_value.status = 200
        rtc.__enter__.return_value.read.return_value = b'Wrong site'
        request.side_effect = lambda url, timeout: web if url.endswith('/healthz') else rtc
        with self.assertRaisesRegex(RuntimeError, 'rtc.example.org'):
            remote.wait_ready('https://web.example.org', 'https://rtc.example.org/')

    def test_deploy_and_rollback(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve()
            env=root/'station.env'
            env.write_text('WEB_DOMAIN=web.example.org\nRTC_DOMAIN=rtc.example.org\nSTUDIO_KEY=secret\n')
            old,new=root/'old',root/'new'
            old.mkdir()
            new.mkdir()
            with patch.multiple(remote, BASE=root, CURRENT=root/'current', PREVIOUS=root/'previous', ENV=env), patch.object(remote,'compose') as compose, patch.object(remote,'idle') as idle, patch.object(remote, 'wait_ready') as check:
                remote.activate(old,True)
                check.assert_called_once_with('https://web.example.org', 'https://rtc.example.org/')
                remote.activate(new,True)
                self.assertEqual(remote.CURRENT.resolve(),new)
                self.assertEqual(remote.PREVIOUS.resolve(),old)
                remote.activate(remote.PREVIOUS.resolve(),False)
                self.assertEqual(remote.CURRENT.resolve(),old)
                idle.side_effect=RuntimeError('busy')
                compose.reset_mock()
                with self.assertRaises(RuntimeError):
                    remote.activate(new,True)
                self.assertFalse(any('up' in c.args for c in compose.call_args_list))
                self.assertEqual(remote.CURRENT.resolve(),old)
                idle.side_effect=None
                compose.reset_mock()
                compose.side_effect=[None,None,RuntimeError('failed to start'),None]
                with self.assertRaises(RuntimeError):
                    remote.activate(new,True)
                self.assertEqual(compose.call_args.args[0],old)
                self.assertEqual(remote.CURRENT.resolve(),old)
