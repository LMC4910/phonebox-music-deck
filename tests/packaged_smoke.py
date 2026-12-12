"""Exercise the actual Windows EXE on a temporary command store, without Chrome or live PhoneBox."""
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root), str(root / 'bridge')]
from deck import extension_id

exe = root / 'dist/MusicDeckSetup.exe'
origin = 'chrome-extension://' + extension_id(exe.parent / 'extension') + '/'
token = 30000000 * 16384 + 11 * 1024
with tempfile.TemporaryDirectory() as tmp:
    env = dict(os.environ, LOCALAPPDATA=tmp)
    subprocess.run([exe, '--command', str(token)], check=True, env=env, timeout=20)
    body = json.dumps(dict(op='exchange', port=8765, active=True)).encode()
    message = struct.pack('<I', len(body)) + body
    reply = subprocess.run([exe, origin, '--parent-window=0'], input=message * 2,
                           stdout=subprocess.PIPE, check=True, env=env, timeout=20).stdout
    for expected in (token, None):
        size, = struct.unpack('<I', reply[:4])
        assert json.loads(reply[4:4+size]) == dict(ok=True, token=expected)
        reply = reply[4+size:]
    assert reply == b''
print('Packaged command and native host exchanged a single-use refresh token.')
