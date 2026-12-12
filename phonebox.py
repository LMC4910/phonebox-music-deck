"""Version-checked changes to the running desktop agent. Never persist its settings."""
from copy import deepcopy
import http.client
import json
import re
import time

PAGE = 'musicdeck'
SHORTCUT = 'musicdeckcmd'
WIDGET = 'musicdeckplayer'
MARKER = '<!-- PhoneBox Music Deck managed widget -->'
PUSH = '/api/push/music_deck_v2'


class SetupError(Exception):
    pass


class Agent:
    def __init__(self, port=8765):
        if not 1024 <= port <= 65535:
            raise SetupError('Invalid local port.')
        self.port = port

    def request(self, method, path, data=None, version=None):
        client = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        headers = {}
        if version:
            headers['X-Config-Version'] = version
        if data is not None:
            data = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
            headers['Content-Type'] = 'application/json'
        try:
            client.request(method, path, data, headers)
            response = client.getresponse()
            body = response.read()
            if response.status == 409:
                raise SetupError('Settings changed during setup. Retry after closing PhoneBox Settings.')
            if response.status == 404 and path == PUSH:
                return {}, None
            if not 200 <= response.status < 300:
                raise SetupError(f'PhoneBox returned HTTP {response.status} for {path.split("?")[0]}.')
            return (json.loads(body) if body and method == 'GET' else {}), response.getheader('X-Config-Version')
        except (OSError, ValueError, http.client.HTTPException) as exc:
            raise SetupError(f'Check that PhoneBox is running on port {self.port}, then retry.') from exc
        finally:
            client.close()

    def settings(self):
        config, version = self.request('GET', '/api/settings')
        if (not re.fullmatch('[0-9]{1,19}', version or '') or not isinstance(config, dict)
                or not all(isinstance(config.get(k), list) for k in ('pages', 'shortcuts'))):
            raise SetupError('Expected a PhoneBox agent with versioned settings (tested on 0.11.0).')
        return config, version

    def verify_refresh(self):
        def read():
            return self.request('GET', PUSH)[0].get('data', {})
        state = read()
        rev = state.get('rev')
        if (state.get('schema') != 2 or type(rev) is not int or not 1 <= rev <= 30000000
                or not state.get('cap', {}).get('refresh') or abs(time.time()*1000-state.get('observedAt', 0)) > 35000):
            raise SetupError('No fresh player. Enable Music Deck and open one YouTube Music player.')
        token = rev * 16384 + 11 * 1024
        self.request('POST', f'/api/run/{SHORTCUT}?value={token}')
        for _ in range(30):
            time.sleep(.4)
            result = read()
            ack = result.get('ack') or {}
            if ack.get('token') == token:
                if ack.get('status') != 'ok' or result.get('rev') == rev:
                    raise SetupError('Player changed during verification. Try again.')
                transport = 'Live commands' if result.get('transport') == 'stream' else 'Compatibility mode'
                return f"Refresh acknowledged. {transport}. State: {result.get('state')}, loaded rows: {len(result.get('rows', []))}."
        raise SetupError('No refresh acknowledgement. Check Chrome extension status and the PhoneBox shortcut.')


def entry(items, key):
    matches = [item for item in items if item['id'].casefold() == key]
    if len(matches) > 1:
        raise SetupError(f'Duplicate PhoneBox ID {key}. Resolve it in Settings first.')
    return matches[0] if matches else None


def merge(config, executable, html, remove=False, previous=None):
    result = deepcopy(config)
    pages, shortcuts = result['pages'], result['shortcuts']
    page, shortcut = entry(pages, PAGE), entry(shortcuts, SHORTCUT)
    if page is not None:
        widgets = page.get('widgets') or []
        if (len(widgets) != 1 or widgets[0].get('type') != 'html' or widgets[0].get('id') != WIDGET
                or MARKER not in widgets[0].get('options', {}).get('html', '')):
            raise SetupError('A different page uses ID musicdeck. No changes made.')
    owned = {str(executable)}
    if previous and page is not None:
        owned.add(str(previous))
    if shortcut is not None and (shortcut.get('cmd') not in owned or shortcut.get('args') != '--command {value}'):
        raise SetupError('A different shortcut uses ID musicdeckcmd. No changes made.')
    if remove:
        if page is not None:
            pages.remove(page)
        if shortcut is not None:
            shortcuts.remove(shortcut)
        return result
    if page is None:
        page = dict(id=PAGE, title='Music Deck', icon='🎧', enabled=True,
                    widgets=[dict(id=WIDGET, type='html', x=0, y=0, w=12, h=6, options={})])
        pages.append(page)
    page['widgets'][0]['options']['html'] = html.rstrip() + '\n' + MARKER
    if shortcut is None:
        shortcut = dict(id=SHORTCUT, label='Music Deck command', icon='🎧', toggle=False)
        shortcuts.append(shortcut)
    shortcut.update(cmd=str(executable), args='--command {value}', value=dict(min=1, max=500000000000, step=1))
    return result


def rollback_settings(agent, before, desired):
    """Restore only entries still matching the attempted installation."""
    current, version = agent.settings()
    restored = deepcopy(current)
    for key, name in [('pages', PAGE), ('shortcuts', SHORTCUT)]:
        item = entry(restored[key], name)
        old, new = entry(before[key], name), entry(desired[key], name)
        if item == old:
            continue
        if not item or not new or not all(item.get(k) == v for k, v in new.items()):
            raise SetupError('Settings changed during rollback. Review Music Deck in PhoneBox Settings.')
        if old is None:
            restored[key].remove(item)
        else:
            restored[key][restored[key].index(item)] = old
    if restored != current:
        agent.request('PUT', '/api/settings', restored, version)


def apply(agent, config, version, desired):
    if config != desired:
        agent.request('PUT', '/api/settings', desired, version)
    current, _ = agent.settings()
    for key, name in [('pages', PAGE), ('shortcuts', SHORTCUT)]:
        actual, want = entry(current[key], name), entry(desired[key], name)
        if want is None:
            ok = actual is None
        elif key == 'shortcuts':
            ok = actual and all(actual.get(k) == want[k] for k in ('cmd', 'args', 'value'))
        else:
            ok = actual and actual['widgets'][0]['options']['html'] == want['widgets'][0]['options']['html']
        if not ok:
            raise SetupError(f'PhoneBox did not retain the expected {name} settings. Check Settings before retrying.')
    return config != desired
