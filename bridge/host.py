"""Chrome stdio host. Only writes the add-on's fixed PhoneBox push key."""
import http.client
import json
import math
import re
import sqlite3
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from spool import take, token_valid

KEY = '/api/push/music_deck_v2'
MAX_FRAME = 100000
STATES = ('waiting','ready','queue-unavailable','offline','multiple-sources')
output_lock = threading.Lock()
listener = None
active = False


def send(result):
    encoded = json.dumps(result, ensure_ascii=True).encode('ascii')
    with output_lock:
        sys.stdout.buffer.write(struct.pack('<I', len(encoded)) + encoded)
        sys.stdout.buffer.flush()


def forward(proc):
    try:
        for line in proc.stdout:
            token, sent = map(int, line.split())
            if proc is listener and active and token_valid(token) and -50 <= time.time()*1000 - sent < 7000:
                send(dict(event='command', token=token, sent=sent))
    except (OSError, ValueError):
        pass
    finally:
        if proc.poll() is None:
            proc.terminate()


def streaming():
    global listener
    if sys.platform != 'win32':
        return False
    if listener is None or listener.poll() is not None:
        folder = Path(__file__).resolve().parent
        sender = folder / 'DeckSend.exe' if getattr(sys, 'frozen', False) else folder.parent / 'build/DeckSend.exe'
        if not sender.is_file():
            return False
        proc = subprocess.Popen([str(sender), '--listen'], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
        if proc.stdout.readline().strip() != b'ready':
            proc.stdin.close()
            return False
        listener = proc
        threading.Thread(target=forward, args=(proc,), daemon=True).start()
    return True

def frame_read():
    h = sys.stdin.buffer.read(4)
    if not h:
        return None
    if len(h)!=4:
        raise EOFError
    n=struct.unpack('<I',h)[0]
    if not 0<n<=MAX_FRAME:
        raise EOFError
    b=sys.stdin.buffer.read(n)
    if len(b)!=n:
        raise EOFError
    v=json.loads(b)
    if not isinstance(v,dict):
        raise ValueError
    return v

def string(v,n):
    return ' '.join(v.split())[:n] if isinstance(v,str) else ''

def num(v, hi):
    return v if type(v) in (int,float) and 0<=v<=hi and math.isfinite(v) else 0

def record(v):
    return v if isinstance(v,dict) else {}

def payload(p):
    if not isinstance(p,dict) or p.get('schema')!=2 or p.get('state') not in STATES:
        raise ValueError
    t=record(p.get('track'))
    rows=p.get('rows')
    rows=rows[:30] if isinstance(rows,list) and p['state']=='ready' else []
    capabilities=record(p.get('cap'))
    rev=p.get('rev')
    rev=rev if type(rev) is int and 1<=rev<=30000000 else 0
    data=dict(schema=2,rev=rev,state=p['state'],
        transport='stream' if listener is not None and listener.poll() is None else 'compatibility',
        observedAt=num(p.get('observedAt'),10**14),queueMode='up-next' if p.get('queueMode')=='up-next' else 'loaded',
        track={k:string(t.get(k),130) for k in ('title','artist','album')},
        cap={k:capabilities.get(k) is True for k in ('play','previous','next','seek','volume','shuffle','repeat','refresh')},
        playback=p['playback'] if p.get('playback') in ('playing','buffering','paused') else 'unknown',
        position=num(p.get('position'),86400),duration=num(p.get('duration'),86400),volume=num(p.get('volume'),100),
        shuffleOn=p.get('shuffleOn') is True,repeatMode=string(p.get('repeatMode'),40),partial=p.get('partial') is True,
        rows=[dict(title=string(r.get('title'),130), artist=string(r.get('artist'),130),
                   **{k:r.get(k)is True for k in ('current','play','remove','move')}) for r in rows if isinstance(r,dict)])
    art=p.get('art')
    if isinstance(art,str) and len(art)<=16100 and re.fullmatch(r'data:image/webp;base64,[A-Za-z0-9+/]+={0,2}',art):
        data['art']=art
    ack=record(p.get('ack'))
    if token_valid(ack.get('token')):
        data['ack']=dict(token=ack['token'],status='ok' if ack.get('status')=='ok' else 'error',detail=string(ack.get('detail'),150))
    return json.dumps(data,ensure_ascii=False,separators=(',',':')).encode('utf-8','replace')

def phonebox(port,method,body=None):
    client=http.client.HTTPConnection('127.0.0.1',port,timeout=2)
    try:
        client.request(method,KEY+('?ttl=35' if method=='POST' else ''),body=body,
            headers={'Content-Type':'application/json'} if body else {})
        status=client.getresponse().status
    finally:
        client.close()
    if not (200<=status<300 or method=='DELETE' and status==404):
        return {'ok':False,'error':'PhoneBox returned HTTP '+str(status)}
    return {'ok':True}

def serve(msg):
    global active
    port,op,state=msg.get('port'),msg.get('op'),msg.get('state')
    if type(port)is not int or not 1024<=port<=65535:
        raise ValueError
    if op=='clear':
        active=False
        take(False)
        return phonebox(port,'DELETE')
    if op not in ('exchange','publish'):
        raise ValueError
    if op=='exchange' and msg.get('active') is not True:
        active=False
    result=phonebox(port,'POST',payload(state)) if state is not None else {'ok':True}
    if op=='exchange':
        active = result['ok'] and msg.get('active') is True
        if msg.get('stream') is True:
            result['stream'] = active and streaming()
        if result['ok'] and not result.get('stream'):
            result['token']=take(active)
    return result

while True:
    try:
        message=frame_read()
        if message is None:
            break
        result=serve(message)
    except EOFError:
        break
    except (ValueError,TypeError,OverflowError):
        result={'ok':False,'error':'Bridge rejected the message.'}
    except (OSError,http.client.HTTPException):
        result={'ok':False,'error':'Cannot reach the local PhoneBox agent. Check its port.'}
    except sqlite3.Error:
        result={'ok':False,'error':'The local command store is unavailable.'}
    send(result)

active = False
if listener is not None:
    listener.stdin.close()
    listener.wait(timeout=2)
