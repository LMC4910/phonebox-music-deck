"""Run on Linux. Install and remove the shipped archive in a temporary Chrome profile."""
import json
import os
import platform
import queue
import struct
import subprocess
import tarfile
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

project = Path(__file__).resolve().parents[1]
version = json.loads((project / 'extension/manifest.json').read_text())['version']
archive = project / f'dist/{version}/Music-Deck-{version}-Linux.tar.gz'
settings = {'pages': [{'id': 'existing'}], 'shortcuts': [], 'unrelated': 'unchanged'}
original = settings.copy()
commands = queue.Queue()
push = {}
revision = 1

class MockAgent(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, value):
        self.send_response(200)
        self.send_header('X-Config-Version', str(revision))
        self.end_headers()
        self.wfile.write(json.dumps(value).encode())

    def do_GET(self):
        if self.path == '/api/info':
            return self.respond({'version': '0.13.0'})
        self.respond(settings if self.path == '/api/settings' else {'data': push})

    def do_PUT(self):
        global revision, settings
        assert self.path == '/api/settings'
        assert self.headers['X-Config-Version'] == str(revision)
        settings = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        revision += 1
        self.respond({})

    def do_POST(self):
        global push
        if self.path.startswith('/api/run/musicdeckcmd?value='):
            commands.put(self.path.split('=')[1])
        else:
            assert self.path == '/api/push/music_deck_v2?ttl=35'
            push = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.respond({})

    def do_DELETE(self):
        self.respond({})

def receive():
    n, = struct.unpack('<I', host.stdout.read(4))
    return json.loads(host.stdout.read(n))

def exchange(require_ok=True, **msg):
    body = json.dumps(dict(port=port, **msg)).encode()
    host.stdin.write(struct.pack('<I', len(body)) + body)
    host.stdin.flush()
    result = receive()
    if require_ok:
        assert result['ok'], result
    return result

with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), MockAgent) as agent:
    threading.Thread(target=agent.serve_forever, daemon=True).start()
    port = agent.server_port
    config = Path(tmp) / 'config'
    env = dict(os.environ, HOME=tmp, XDG_CONFIG_HOME=str(config))
    with tarfile.open(archive) as tar:
        tar.extractall(tmp, filter='data')
    base = Path(tmp) / 'Music Deck'
    def command(name):
        return [base / f'{name}.sh', '--quiet', '--port', str(port)]
    # Capture the loopback setup URL in place of opening the user's browser.
    opener = Path(tmp) / 'xdg-open'
    opener.write_text('#!/bin/sh\nprintf %s "$1" > "$HOME/setup-url"\n')
    opener.chmod(0o700)
    url_file = Path(tmp) / 'setup-url'
    browser = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with subprocess.Popen([base/'Install.sh', '--port', str(port)],
                          env=dict(env, PATH=tmp+os.pathsep+env['PATH'])) as setup:
        try:
            for _ in range(100):
                if url_file.exists() and url_file.stat().st_size:
                    break
                time.sleep(0.05)
            origin, key = url_file.read_text().split('/#')
            assert origin.startswith('http://127.0.0.1:') and len(key)==64
            with browser.open(origin, timeout=5) as page:
                assert b'Set up Music Deck' in page.read()
            def step(action):
                req = urllib.request.Request(origin+'/setup', json.dumps(dict(action=action,port=port)).encode(),
                                             {'Origin':origin,'X-Music-Deck':key,'Content-Type':'application/json'})
                with browser.open(req, timeout=10) as reply:
                    return json.load(reply)
            assert step('inspect')['os']=='Linux' and revision==1
            assert Path(step('install')['folder']).is_dir()
            assert step('install')['port']==port and revision==2
            assert step('finish')=={} and setup.wait(5)==0
        finally:
            if setup.poll() is None:
                setup.terminate()
    subprocess.run(command('Install'), env=env, check=True, timeout=12, capture_output=True)
    assert revision == 2 and len(settings['pages']) == 2
    manifest = config / 'google-chrome/NativeMessagingHosts/com.phoneboxcommunity.musicdeck.json'
    native = json.loads(manifest.read_text())
    installed = Path(native['path'])
    assert installed.is_file() and settings['shortcuts'][0]['cmd'] == str(installed)
    assert (installed.parent / 'extension/manifest.json').exists()
    with subprocess.Popen([installed,native['allowed_origins'][0]], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as host:
        try:
            assert exchange(op='setup')['port'] == port
            assert exchange(op='checkSetup')['ok'] and revision == 2
            settings['shortcuts'] = []
            revision += 1
            check = exchange(op='checkSetup', require_ok=False)
            assert check['missing'] == 'shortcut' and revision == 3
            assert exchange(op='repairSetup', repairVersion=check['repairVersion'])['ok']
            assert revision == 4 and settings['shortcuts'][0]['cmd'] == str(installed)
            state = dict(schema=2, state='ready', rev=123, observedAt=int(time.time()*1000), cap=dict(refresh=True),
                         track=dict(title='PRIVATE_TRACK', artist='PRIVATE_ARTIST'))
            assert exchange(op='exchange', stream=True, active=True, state=state)['stream']
            with subprocess.Popen(command('Verify'), env=env) as verify:
                token = commands.get(timeout=5)
                subprocess.run([installed, '--command', token], env=env, check=True, timeout=5)
                event = receive()
                assert event['token'] == int(token) and event['event'] == 'command'
                state.update(rev=124,ack=dict(token=int(token),status='ok'))
                exchange(op='publish', state=state, commandSent=event['sent'])
                assert verify.wait(10) == 0
            for sent in (event['sent']+1, event['sent']+2):
                state.update(ack=dict(token=123*16384+1025,status='error',detail='play() interrupted PRIVATE_TRACK'))
                exchange(op='publish', state=state, commandSent=sent)
            records = exchange(op='diagnostics')['entries']
            trace = str(int(token)//16384)+'-'+str(event['sent'])
            assert {'command.sent','command.result'} <= {e['event'] for e in records if e.get('traceId') == trace}
            assert {e['traceId'] for e in records if e.get('reason') == 'play_interrupted'} == {
                '123-'+str(event['sent']+1), '123-'+str(event['sent']+2)}
            assert {'wizard.install', 'phonebox.settings_write', 'bridge.repairSetup',
                    'command.sent', 'command.result', 'verify.end'} <= {e['event'] for e in records}
            assert any(e.get('command')=='refresh' and e['revision']==123 for e in records)
            text = json.dumps(records)
            assert all(secret not in text for secret in ('PRIVATE_TRACK','PRIVATE_ARTIST',tmp,key,native['allowed_origins'][0]))
            assert exchange(op='exchange', stream=True, active=True)['stream']
        finally:
            host.stdin.close()
            host.wait(5)
    subprocess.run(command('Uninstall'), env=env, check=True, timeout=10)
    assert settings == original and not manifest.exists() and not installed.exists()
    print('Linux lifecycle and refresh passed:', platform.machine())
