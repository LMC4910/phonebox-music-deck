import json
from contextlib import contextmanager
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock

import phonebox as pb

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'bridge'))
import deck


@contextmanager
def legacy_bundle(temp):
    # These tests copy the legacy sender but never execute it. A fresh
    # checkout has no compiled Windows binaries.
    source = Path(temp) / 'bundle'
    for name in ('extension', 'widget'):
        shutil.copytree(deck.SOURCE / name, source / name)
    (source / 'DeckSend.exe').write_bytes(b'test sender')
    with patch.object(deck, 'SOURCE', source), patch.object(sys, 'frozen', True, create=True):
        yield


class SettingsTests(unittest.TestCase):
    def setUp(self):
        self.original = {'pages': [{'id': 'music', 'widgets': []}], 'shortcuts': [{'id': 'abc'}],
                         'unrelated': {'enabled': True}}
        self.exe = Path('MusicDeck.exe')
        self.installed = pb.merge(self.original, self.exe, 'html')

    def test_preserve_upgrade_and_remove(self):
        self.assertEqual(len(self.original['pages']), 1)
        self.assertEqual(pb.merge(self.installed, self.exe, 'html'), self.installed)
        self.installed['pages'][-1]['enabled'] = False
        upgraded = pb.merge(self.installed, self.exe, 'html2')
        self.assertFalse(upgraded['pages'][-1]['enabled'])
        self.assertEqual(upgraded['shortcuts'][-1]['value']['max'], 500000000000)
        self.assertEqual(pb.merge(upgraded, self.exe, '', True), self.original)

    def test_conflicts(self):
        for field, key in [('pages', 'MusicDeck'), ('shortcuts', 'musicdeckcmd')]:
            for remove in [True, False]:
                with self.assertRaises(pb.SetupError):
                    pb.merge({**self.original, field: [dict(id=key)]}, self.exe, '', remove)
        self.installed['pages'][-1]['widgets'].append({})
        with self.assertRaises(pb.SetupError):
            pb.merge(self.installed, self.exe, '', True)

    def test_conditional_write_and_readback(self):
        agent = Mock()
        agent.settings.return_value = self.original, '13'
        with self.assertRaises(pb.SetupError):
            pb.apply(agent, self.original, '12', self.installed)
        agent.request.assert_called_once_with('PUT', '/api/settings', self.installed, '12')
        agent.request.reset_mock()
        self.assertFalse(pb.apply(agent, self.original, '13', self.original))
        agent.request.assert_not_called()

    def test_missing_version(self):
        agent = pb.Agent()
        agent.request = Mock(return_value=(self.original, None))
        with self.assertRaises(pb.SetupError):
            agent.settings()

    def test_upgrade_and_rollback_preserve_unrelated_settings(self):
        agent = Mock()
        sender = Path('DeckSend.exe')
        upgraded = pb.merge(self.installed, sender, 'new widget', previous=self.exe)
        self.assertEqual(upgraded['shortcuts'][-1]['cmd'], str(sender))
        current = {**upgraded, 'extra': 'user change'}
        agent.settings.return_value = current, '31'
        pb.rollback_settings(agent, self.installed, upgraded)
        agent.request.assert_called_once_with('PUT', '/api/settings', {**self.installed, 'extra':'user change'}, '31')

    def test_migration_conflict_restores_local_files_and_registration(self):
        agent = Mock()
        agent.settings.return_value = self.installed, '2'
        agent.request.side_effect = pb.SetupError('conflict')
        registry = Mock()
        registry.QueryValue.return_value = None
        def register(*args):
            registry.QueryValue.return_value = args[-1]
        registry.SetValue.side_effect = register
        with tempfile.TemporaryDirectory() as temp, patch.dict('os.environ', LOCALAPPDATA=temp), \
                patch.dict(sys.modules, winreg=registry), legacy_bundle(temp):
            root = Path(temp).resolve()/'Programs/PhoneBoxMusicDeck'
            root.mkdir(parents=True)
            (root/'DeckSend.exe').write_bytes(b'previous')
            self.installed['shortcuts'][-1]['cmd'] = str(root/'MusicDeck.exe')
            with self.assertRaisesRegex(pb.SetupError, 'conflict'):
                deck.install(agent)
            registry.DeleteKey.assert_called_once()
            self.assertEqual((root/'DeckSend.exe').read_bytes(), b'previous')
            self.assertFalse((root/'native-host.json').exists())

    @patch('http.client.HTTPConnection')
    def test_no_retry_on_conflict(self, http):
        response = http.return_value.getresponse.return_value
        response.status = 409
        with self.assertRaisesRegex(pb.SetupError, 'changed'):
            pb.Agent().request('PUT', '/api/settings', self.original, '19')
        request = http.return_value.request
        self.assertEqual(request.call_count, 1)
        self.assertEqual(request.call_args.args[3]['X-Config-Version'], '19')

    def test_new_user_install_repair_and_uninstall(self):
        agent = Mock()
        state = self.original
        agent.verify_refresh.return_value = 'verified'
        def save(method, path, data=None, version=None):
            nonlocal state
            if method == 'PUT':
                self.assertEqual(version, '12')
                state = data
        agent.settings.side_effect = lambda: (state, '12')
        agent.request.side_effect = save
        registry = Mock()
        registry.QueryValue.return_value = None
        def register(*args):
            registry.QueryValue.return_value = args[-1]
        registry.SetValue.side_effect = register
        with tempfile.TemporaryDirectory() as temp, patch.dict('os.environ', LOCALAPPDATA=temp), \
                patch.dict(sys.modules, winreg=registry), legacy_bundle(temp):
            _, folder = deck.install(agent)
            self.assertEqual((folder.parent / 'DeckSend.exe').read_bytes(), b'test sender')
            manifest = json.loads((folder.parent / 'native-host.json').read_bytes())
            self.assertEqual(manifest['allowed_origins'], [f'chrome-extension://{deck.extension_id(folder)}/'])
            self.assertTrue(Path(manifest['path']).exists())
            self.assertTrue((folder / 'manifest.json').exists())
            self.assertIn('up to date', deck.install(agent)[0])
            deck.install(agent, True)
            registry.DeleteKey.assert_called_once()
            self.assertEqual(state, self.original)
            self.assertFalse(Path(manifest['path']).exists())
