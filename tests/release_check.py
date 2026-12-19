"""Check release downloads without rebuilding, extracting or installing them."""
import hashlib
import json
from pathlib import Path
import struct
import tarfile
import zipfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / 'extension/manifest.json').read_text())['version']
release = root / 'dist' / version


def read_archive(path):
    if path.suffix == '.zip':
        with zipfile.ZipFile(path) as archive:
            return [(m.filename, m.external_attr >> 16, archive.read(m)) for m in archive.infolist()]
    with tarfile.open(path) as archive:
        return [(m.name, m.mode, archive.extractfile(m).read()) for m in archive]


def check_image(system, arch, image):
    arm = arch == 'arm64'
    if system == 'windows':
        pe, = struct.unpack_from('<I', image, 60)
        assert image[pe:pe+4] == b'PE\0\0'
        assert struct.unpack_from('<H', image, pe+4)[0] == (0xaa64 if arm else 0x8664)
        assert struct.unpack_from('<H', image, pe+24+68)[0] == 2, 'Expected GUI subsystem'
    elif system == 'linux':
        assert image[:6] == b'\x7fELF\x02\x01'
        assert struct.unpack_from('<H', image, 18)[0] == (183 if arm else 62)
    else:
        assert struct.unpack_from('<II', image) == (0xfeedfacf, 0x100000c if arm else 0x1000007)
        offset = 32
        for _ in range(struct.unpack_from('<I', image, 16)[0]):
            cmd, size = struct.unpack_from('<II', image, offset)
            if cmd == 0x1d:  # LC_CODE_SIGNATURE
                blob, = struct.unpack_from('<I', image, offset+8)
                magic, _, count = struct.unpack_from('>III', image, blob)
                assert magic == 0xfade0cc0
                for i in range(count):
                    slot, start = struct.unpack_from('>II', image, blob+12+i*8)
                    if slot == 0:
                        flags, = struct.unpack_from('>I', image, blob+start+12)
                        return 'ad hoc signature' if flags & 2 else 'signature requires macOS validation'
                raise ValueError('Missing CodeDirectory')
            offset += size
        return 'no embedded signature'
    return 'headers OK'


def main():
    if not __debug__:
        raise RuntimeError('Run without Python optimization to enable checks')
    with zipfile.ZipFile(root / f'build/webstore/Music-Deck-{version}-Chrome.zip') as upload:
        files = set(upload.namelist())
        config = json.loads(upload.read('manifest.json'))
        assert config['version'] == version and config['manifest_version'] == 3
        expected = {'manifest.json', 'setup.html', *config['icons'].values(),
                    *(p.name for p in (root / 'extension').glob('*.js'))}
        assert files == expected and len(files) == len(upload.namelist())
        for name in expected:
            assert upload.read(name) == (root / 'extension' / name).read_bytes()
        for size, icon in config['icons'].items():
            assert struct.unpack_from('>II', upload.read(icon), 16) == (int(size), int(size))
    lines = (release / 'SHA256SUMS.txt').read_text().splitlines()
    hashes = {name: digest for digest, name in (line.split('  ') for line in lines)}
    assert len(lines) == len(hashes) == 3
    for system, label, ext in [('windows', 'Windows', 'cmd'), ('linux', 'Linux', 'sh'), ('darwin', 'macOS', 'command')]:
        suffix = '.tar.gz' if system == 'linux' else '.zip'
        path = release / f'Music-Deck-{version}-{label}{suffix}'
        assert hashlib.sha256(path.read_bytes()).hexdigest() == hashes[path.name], path
        entries = read_archive(path)
        files = {name: content for name, mode, content in entries}
        assert len(entries) == len(files) == 7
        assert files['Music Deck/Read me.txt'].startswith(f'Music Deck {version} for {label}'.encode())
        for name, mode, _ in entries:
            if not name.endswith('.txt') and system != 'windows':
                assert mode & 0o111 == 0o111, name
        for action, arg in [('Install', ''), ('Uninstall', '--uninstall'), ('Verify', '--verify'), ('Logs', '--logs')]:
            launcher = files[f'Music Deck/{action}.{ext}'].decode()
            assert 'amd64' in launcher and 'arm64' in launcher
            command = launcher.splitlines()[-1].removeprefix('exec ').split()
            assert 'MusicDeck-' in command[0] and command[1:-1] == arg.split(), action
        for arch in ['amd64', 'arm64']:
            name = 'MusicDeck-' + arch + ('.exe' if system == 'windows' else '')
            image = files['Music Deck/bin/' + name]
            assert image == (root / 'build/bundles' / (system + '-' + name)).read_bytes(), name
            # A cached binary with a newer archive name must not pass release checks.
            for asset in [*sorted((root / 'extension').glob('*.js')), *sorted((root / 'extension').glob('*.png')),
                          *sorted((root / 'installer').glob('*')), root / 'extension/manifest.json',
                          root / 'extension/setup.html', root / 'widget/music-deck.html']:
                data = asset.read_bytes()
                assert data and data in image, f'{name} has missing or stale {asset.name}'
            print(label, arch, check_image(system, arch, image))
        print(path.name, 'checksum, contents, permissions and launcher arguments OK')


if __name__ == '__main__':
    main()
