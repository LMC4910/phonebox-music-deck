"""Windows integration and latency test. No live PhoneBox, media or profile access."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import statistics
import struct
import subprocess
import sys
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT/'bridge')]
from deck import extension_id
from spool import take

sender = ROOT/'build/DeckSend.exe'
binary = sender.read_bytes()
pe = struct.unpack_from('<I', binary, 60)[0]
assert binary[pe:pe+4] == b'PE\0\0' and struct.unpack_from('<H', binary, pe+24+68)[0] == 2

user = ctypes.WinDLL('user32')
user.GetForegroundWindow.restype = wintypes.HWND
visible = set()
foreground = set()
stop = threading.Event()
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)


@callback
def inspect(hwnd, param):
    if user.IsWindowVisible(wintypes.HWND(hwnd)):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(wintypes.HWND(hwnd), ctypes.byref(pid))
        visible.add(pid.value)
        if user.GetForegroundWindow() == hwnd:
            foreground.add(pid.value)
    return True


def monitor():
    while not stop.wait(.003):
        user.EnumWindows(inspect, 0)


def exchange(proc, **fields):
    msg = json.dumps(dict(port=8765, op='exchange', stream=True, active=True, **fields)).encode()
    proc.stdin.write(struct.pack('<I', len(msg)) + msg)
    proc.stdin.flush()
    return receive(proc)


def receive(proc):
    size, = struct.unpack('<I', proc.stdout.read(4))
    return json.loads(proc.stdout.read(size))


def run():
    with tempfile.TemporaryDirectory() as tmp:
        os.environ['LOCALAPPDATA'] = tmp
        exe = ROOT/'dist/MusicDeckSetup.exe'
        command = [exe, 'chrome-extension://' + extension_id(exe.parent/'extension') + '/'] if '--packaged' in sys.argv else [
            sys.executable, '-I', ROOT/'bridge/host.py']
        token = 1234*16384 + 11*1024
        assert take(True) is None
        subprocess.run([sender, '--command', str(token)], check=True, timeout=4)
        assert take(True) == token and take(True) is None
        for bad in ('1','0','-1','1e5',str(token+1),'500000000000','12345 & calc'):
            assert subprocess.run([sender, '--command', bad], timeout=3).returncode != 0
        with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
            watchdog = threading.Timer(45, proc.kill)
            watchdog.start()
            try:
                hello = exchange(proc)
                assert hello.get('stream') is True, hello
                times = []
                pids = set()
                watcher = threading.Thread(target=monitor, daemon=True)
                watcher.start()
                for n in range(100):
                    value = token + n*16384
                    start = time.perf_counter()
                    with subprocess.Popen([sender, '--command', str(value)]) as client:
                        pids.add(client.pid)
                        response = receive(proc)
                        times.append((time.perf_counter()-start)*1000)
                        assert response['event'] == 'command' and response['token'] == value, response
                        assert client.wait(2) == 0
                    assert exchange(proc)['stream']
                stop.set()
                watcher.join()
                assert not pids.intersection(visible | foreground)
                print('100 sends, 0 visible sender windows or focus grabs sampled. Sender to host stdout: '
                      'median %.1f ms, p95 %.1f ms.' % (statistics.median(times), sorted(times)[94]))
                assert take(True) is None
            finally:
                proc.stdin.close()
                proc.wait(5)
                watchdog.cancel()


if __name__ == '__main__':
    run()
