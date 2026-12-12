"""Windows setup, Chrome native messaging entry point and PhoneBox shortcut."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import tempfile

from phonebox import Agent, SetupError, apply, merge, rollback_settings, PUSH
from spool import submit

HOST = 'com.phoneboxcommunity.musicdeck'
KEY = 'Software\\Google\\Chrome\\NativeMessagingHosts\\' + HOST
SOURCE = Path(__file__).resolve().parent
EXT_FILES = ('manifest.json', 'worker.js', 'content.js', 'provider.js', 'protocol.js', 'setup.html', 'setup.js')


def extension_id(folder):
    # Chromium hashes the absolute unpacked path as UTF-16 on Windows.
    path = str(folder)
    if path[1:2] == ':':
        path = path[0].upper() + path[1:]
    return hashlib.sha256(path.encode('utf-16le')).hexdigest()[:32].translate(
        str.maketrans('0123456789abcdef', 'abcdefghijklmnop'))


def registration():
    import winreg
    try:
        return winreg.QueryValue(winreg.HKEY_CURRENT_USER, KEY) or None
    except FileNotFoundError:
        return None


def replace(dest, data):
    if dest.exists() and dest.read_bytes() == data:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
        temp = Path(tmp.name)
        tmp.write(data)
    try:
        os.replace(temp, dest)
    finally:
        temp.unlink(missing_ok=True)


def install(agent, remove=False):
    import winreg
    if not getattr(sys, 'frozen', False):
        raise SetupError('Run the built MusicDeckSetup.exe.')
    # The SQLite state directory may be owner-only. Keep installed programs
    # separate so Chrome and PhoneBox inherit the user's Programs permissions.
    root = Path(os.environ['LOCALAPPDATA']).resolve() / 'Programs' / 'PhoneBoxMusicDeck'
    # Chrome may hold the previous executable open until the extension reloads.
    binary = Path(sys.executable).read_bytes()
    exe = root / ('MusicDeckHost-' + hashlib.sha256(binary).hexdigest()[:16] + '.exe')
    old_exe = root / 'MusicDeck.exe'
    sender = root / 'DeckSend.exe'
    manifest = root / 'native-host.json'
    legacy_record = root / 'previous-registration.txt'
    existing = registration()
    legacy = existing if existing and Path(existing) != manifest else None
    if not legacy and legacy_record.is_file():
        legacy = legacy_record.read_text(encoding='utf-8')
    folder = root / 'extension'
    if legacy:
        old = Path(legacy)
        folder = old.parent.parent / 'extension'
        if not remove:
            info = json.loads(old.read_text(encoding='utf-8-sig'))
            extension = json.loads((folder / 'manifest.json').read_text(encoding='utf-8-sig'))
            if (info.get('name') != HOST or extension.get('name') != 'PhoneBox Music Deck'
                    or info.get('allowed_origins') != ['chrome-extension://' + extension_id(folder) + '/']
                    or Path(info['path']) != old.parent / 'launch-host.cmd' or not Path(info['path']).is_file()):
                raise SetupError('Another bridge owns this Chrome registration. Remove it before installing.')
    config, version = agent.settings()
    html = (SOURCE / 'widget/music-deck.html').read_text(encoding='utf-8')
    desired = merge(config, sender, html, remove, previous=old_exe)
    if remove:
        apply(agent, config, version, desired)
        if existing and Path(existing) == manifest and registration() == existing:
            if legacy and Path(legacy).is_file():
                winreg.SetValue(winreg.HKEY_CURRENT_USER, KEY, winreg.REG_SZ, legacy)
            else:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, KEY)
        if not legacy and manifest.is_file():
            agent.request('DELETE', PUSH)
            for name in EXT_FILES:
                (folder / name).unlink(missing_ok=True)
        for file in (manifest, legacy_record, sender, old_exe, *host_files(root)):
            if Path(sys.executable) != file:
                file.unlink(missing_ok=True)
        return 'Music Deck removed from PhoneBox. ' + ('Your earlier beta files remain.' if legacy
                else 'Remove Music Deck from Chrome as well.'), None

    backups = {}
    def write(path, data):
        old_data = path.read_bytes() if path.is_file() else None
        if old_data != data:
            replace(path, data)
            backups[path] = old_data

    registered = committed = False
    try:
        write(exe, binary)
        bundled = SOURCE / 'DeckSend.exe'
        if not bundled.exists():
            bundled = SOURCE / 'build/DeckSend.exe'
        write(sender, bundled.read_bytes())
        if legacy:
            write(legacy_record, legacy.encode())
        for name in EXT_FILES:
            write(folder / name, (SOURCE / 'extension' / name).read_bytes())
        host = dict(name=HOST, type='stdio', description='PhoneBox Music Deck', path=str(exe),
                    allowed_origins=['chrome-extension://' + extension_id(folder) + '/'])
        write(manifest, json.dumps(host).encode())
        if registration() != existing:
            raise SetupError('Chrome registration changed during setup. Retry.')
        if existing != str(manifest):
            winreg.SetValue(winreg.HKEY_CURRENT_USER, KEY, winreg.REG_SZ, str(manifest))
            registered = True
        if registration() != str(manifest):
            raise SetupError('Chrome registration failed.')
        if config != desired:
            agent.request('PUT', '/api/settings', desired, version)
            committed = True
        apply(agent, desired, version, desired)  # verify the saved entries without a second PUT
    except Exception:
        if committed:
            rollback_settings(agent, config, desired)
        if registered and registration() == str(manifest):
            if existing:
                winreg.SetValue(winreg.HKEY_CURRENT_USER, KEY, winreg.REG_SZ, existing)
            else:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, KEY)
        for path, prior in reversed(list(backups.items())):
            if prior is None:
                path.unlink(missing_ok=True)
            else:
                replace(path, prior)
        raise

    for file in host_files(root):
        if file != exe and file != Path(sys.executable):
            try:
                file.unlink(missing_ok=True)
            except PermissionError:
                pass  # still connected to Chrome, clean up on a subsequent setup
    status = 'Music Deck installed with silent controls.' if committed or backups else 'Music Deck is up to date.'
    try:
        status += '\n' + agent.verify_refresh()
    except SetupError as error:
        status += '\nRefresh check: ' + str(error)
    if legacy or existing:
        return status + '\n\nClick Reload for Music Deck at chrome://extensions and reopen YouTube Music for live commands. Keep the extension folder in place.', None
    return (status + '\n\nIn the Chrome profile for YouTube Music, open chrome://extensions. Enable Developer mode and choose Load unpacked. Select the extension folder shown after OK.\n\nEnable Music Deck in its extension options, save and reopen YouTube Music.', folder)


def host_files(root):
    return [file for file in root.glob('MusicDeckHost*.exe')
            if re.fullmatch(r'MusicDeckHost(?:04|-[0-9a-f]{16})\.exe', file.name)]


def main():
    args = sys.argv[1:]
    if args[:1] == ['--command']:
        try:
            return 0 if (len(args) == 2 and re.fullmatch('[0-9]{1,12}', args[1]) and submit(int(args[1]))) else 1
        except (sqlite3.Error, OSError):
            return 1
    if args and args[0].startswith('chrome-extension://'):
        root = Path(sys.executable).parent
        legacy = root / 'previous-registration.txt'
        folder = Path(legacy.read_text(encoding='utf-8')).parent.parent / 'extension' if legacy.exists() else root / 'extension'
        origin = 'chrome-extension://' + extension_id(folder) + '/'
        if args[0] != origin:
            return 1
        import host  # starts the stdio loop
        return 0
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--uninstall', action='store_true')
    mode.add_argument('--verify', action='store_true')
    mode.add_argument('--check', action='store_true')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--quiet', action='store_true')
    opts = parser.parse_args()
    folder = None
    try:
        agent = Agent(opts.port)
        if opts.verify:
            message = agent.verify_refresh()
        elif opts.check:
            agent.settings()
            message = 'PhoneBox versioned settings available.'
        else:
            message, folder = install(agent, opts.uninstall)
        code = 0
    except (OSError, ValueError, KeyError, TypeError, SetupError) as error:
        message = str(error) if isinstance(error, SetupError) else 'Check the installation files and close Music Deck before trying again. Error: ' + type(error).__name__
        code = 1
    if opts.quiet or opts.verify or opts.check:
        print(message)
    else:
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, message, 'PhoneBox Music Deck', 16 if code else 64)
        if folder:
            os.startfile(folder.parent)
    return code


if __name__ == '__main__':
    sys.exit(main())
