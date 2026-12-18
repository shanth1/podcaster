import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import remote, station


class AccessCommands(unittest.TestCase):
    def test_idle_uses_container_socket_for_each_gateway(self):
        for gateway, manifest, web in [('external','external.yaml','signaliki-web'),
                                       ('caddy','server.yaml','web')]:
            with self.subTest(gateway=gateway), tempfile.TemporaryDirectory() as path:
                release = Path(path).resolve()
                (release/'infrastructure').mkdir()
                (release/'infrastructure'/manifest).write_text('STUDIO_ORIGIN: https://station.example.org')
                with patch.object(remote, 'CURRENT', release), patch.object(remote, 'configuration',
                        return_value={'GATEWAY':gateway}), patch.object(remote,'compose') as compose:
                    remote.idle('https://station.example.org','')
                    compose.assert_called_once_with(release,'exec','-T',web,'/station','-admin','idle')

    def test_local_passkeys_require_domain(self):
        with patch.dict(station.os.environ, {'PASSKEYS':'1','NETWORK':'lan'}, clear=True):
            with self.assertRaises(ValueError):
                station.settings()
