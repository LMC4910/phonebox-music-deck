"""Developer-only build. Customers need no Python, Go, .NET or separate bridge."""
import hashlib
import gzip
import io
import json
import os
import re
from pathlib import Path
import subprocess
import struct
import sys
import tarfile
import zipfile

root = Path(__file__).resolve().parent
os.chdir(root)
version = json.loads(Path('extension/manifest.json').read_text())['version']
store_id = os.environ.get('MUSIC_DECK_STORE_ID','')
if store_id and not re.fullmatch('[a-p]{32}', store_id):
    raise ValueError('MUSIC_DECK_STORE_ID must be the 32-letter Chrome Web Store item ID')
release = root / 'dist' / version
release.mkdir(parents=True, exist_ok=True)
build = root / 'build' / 'bundles'
build.mkdir(parents=True, exist_ok=True)
subprocess.run([sys.executable, 'build.py'], check=True)
env = dict(os.environ, CGO_ENABLED='0', GOPROXY='off', GOCACHE=str(root/'build/go-cache'), GOTMPDIR=str(build))
subprocess.run(['go','test','-count=1','.'], env=dict(env,TEMP=str(build),TMP=str(build)),check=True)

# Only extension assets belong in the Chrome Web Store upload.
store_dir = root / 'build/webstore'
store_dir.mkdir(exist_ok=True)
with zipfile.ZipFile(store_dir / f'Music-Deck-{version}-Chrome.zip', 'w') as upload:
    for pattern in ('manifest.json', 'setup.html', '*.js', 'icon*.png'):
        for path in sorted(Path('extension').glob(pattern)):
            upload.writestr(zipfile.ZipInfo(path.name), path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)

def launcher(system, option):
    if system == 'windows':
        return ('''@echo off
setlocal
set "arch=amd64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "arch=arm64"
if /i "%PROCESSOR_ARCHITEW6432%"=="ARM64" set "arch=arm64"
"%~dp0bin\\MusicDeck-%arch%.exe" ''' + option + ' %*\n').replace('\n','\r\n').encode('ascii')
    return ('''#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "$(uname -m)" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64) arch=amd64 ;;
  *) echo "Music Deck requires x64 or ARM64"; exit 1 ;;
esac
exec "./bin/MusicDeck-$arch" ''' + option + ' "$@"\n').encode()

hashes = []
for system,label,ext in [('windows','Windows','cmd'),('linux','Linux','sh'),('darwin','macOS','command')]:
    files = {}
    for arch in ['amd64','arm64']:
        name = 'MusicDeck-' + arch + ('.exe' if system=='windows' else '')
        target = build / (system+'-'+name)
        flags = '-s -w' + (' -H=windowsgui' if system=='windows' else '')
        if store_id:
            flags += ' -X main.storeID=' + store_id
        print('Building',system,arch,flush=True)
        subprocess.run(['go','build','-trimpath','-buildvcs=false','-ldflags',flags,'-o',str(target),'.'],
                       env=dict(env,GOOS=system,GOARCH=arch),check=True)
        image = target.read_bytes()
        if system=='windows':
            pe, = struct.unpack_from('<I',image,60)
            assert image[pe:pe+4]==b'PE\0\0'
            assert struct.unpack_from('<H',image,pe+4)[0]=={'amd64':0x8664,'arm64':0xaa64}[arch]
            assert struct.unpack_from('<H',image,pe+24+68)[0]==2  # GUI, no console
        elif system=='linux':
            assert image[:4]==b'\x7fELF' and struct.unpack_from('<H',image,18)[0]=={'amd64':62,'arm64':183}[arch]
        else:
            assert struct.unpack_from('<II',image)==(0xfeedfacf,{'amd64':0x1000007,'arm64':0x100000c}[arch])
        files['bin/'+name] = image
    for action,option in [('Install',''),('Verify','--verify'),('Uninstall','--uninstall'),('Logs','--logs')]:
        files[action+'.'+ext] = launcher(system,option)
    files['Read me.txt'] = (f'Music Deck {version} for {label}\n\n'
      f'1. Extract this archive. Run PhoneBox Agent and close its settings editor.\n'
      f'2. Run Install.{ext} as your own user. Keep the bin folder next to it during setup.\n'
      '3. Follow the setup page in your browser. Approve the extension in the Chrome profile you use for YouTube Music. For upgrades, a connected version 0.8.0 or later can reload automatically. If needed open the extension popup and select Reload Music Deck.\n'
      '4. Select Music Deck on your phone. Tap Resume music to start or reconnect to YouTube Music.\n\n'
      'Resume can open Chrome and YouTube Music on demand. To disable this or select a Chrome profile, open Music Deck options. '
      'If playback stalls, the player may appear briefly without requesting focus. Music Deck checks that playback advances before confirming. '
      'If YouTube Music has no track to resume, choose a song in the player first.\n'
      'Approving the extension enables local playback sharing and control. Disable it in the extension popup at any time. '
      'Use one Chrome profile. No additional runtime or service is required.\n'
      f'Run Verify.{ext} for a refresh test. To remove, disable sharing, run Uninstall.{ext} with PhoneBox running, then remove the extension in Chrome.\n'
      f'For troubleshooting, use Download logs in Chrome or open the local desktop log folder with Logs.{ext}.\n'
      'Check SHA256SUMS.txt before installing. No admin or sudo needed.\n').encode()
    name='Music-Deck-'+version+'-'+label
    if system=='linux':
        archive=release/(name+'.tar.gz')
        # Keep timestamps and local paths out of the published gzip header.
        with archive.open('wb') as raw, gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as gz, tarfile.open(fileobj=gz, mode='w') as tar:
            for path,data in files.items():
                member=tarfile.TarInfo('Music Deck/'+path)
                member.size=len(data)
                member.mode=0o644 if path.endswith('.txt') else 0o755
                tar.addfile(member,io.BytesIO(data))
        with tarfile.open(archive) as tar:
            for path,data in files.items():
                assert tar.extractfile('Music Deck/'+path).read()==data
    else:
        archive=release/(name+'.zip')
        with zipfile.ZipFile(archive,'w') as z:
            for path,data in files.items():
                member=zipfile.ZipInfo('Music Deck/'+path)
                member.create_system=3
                member.external_attr=(0o100644 if path.endswith('.txt') else 0o100755)<<16
                z.writestr(member,data,compress_type=zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(archive) as z:
            for path,data in files.items():
                assert z.read('Music Deck/'+path)==data
    hashes.append(hashlib.sha256(archive.read_bytes()).hexdigest()+'  '+archive.name)
(release/'SHA256SUMS.txt').write_text('\n'.join(hashes)+'\n',encoding='ascii',newline='\n')
print('\n'.join(hashes))
