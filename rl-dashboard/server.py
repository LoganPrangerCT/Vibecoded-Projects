"""Loopback dashboard + read-only official Stats API recorder."""
import argparse
import copy
import json
import os
import re
import threading
import time
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tools.build_offline import build
from tools.cloud import CloudError, login_code, logout, reset_session, sync as sync_cloud
from tools.collect import ARENAS, DIST, PLAYLISTS, STATE, atomic_json, collect, load_config, utc

LOCK = threading.RLock()
STATUS = {'app': 'rl-performance-studio', 'connected': False, 'message': 'Waiting for Rocket League', 'live': None, 'revision': None}


def find_game_config_dir():
    """Locate Rocket League's TAGame/Config folder across common Epic & Steam installs."""
    cfg = load_config()
    custom = cfg.get('install_dir')
    if custom:
        candidate = Path(custom) / 'TAGame' / 'Config'
        if (candidate / 'TAStatsAPI.ini').exists() or (candidate / 'DefaultStatsAPI.ini').exists():
            return candidate

    manifests = Path(os.environ.get('PROGRAMDATA', 'C:/ProgramData')) / 'Epic/EpicGamesLauncher/Data/Manifests'
    if manifests.exists():
        for item in manifests.glob('*.item'):
            try:
                meta = json.loads(item.read_text(encoding='utf-8', errors='replace'))
            except (OSError, ValueError):
                continue
            loc = meta.get('InstallLocation') or ''
            if meta.get('AppName') == 'Sugar' or 'rocketleague' in loc.replace(' ', '').lower():
                candidate = Path(loc) / 'TAGame' / 'Config'
                if (candidate / 'TAStatsAPI.ini').exists() or (candidate / 'DefaultStatsAPI.ini').exists():
                    return candidate

    roots = ['C:/', 'D:/', 'E:/']
    subpaths = [
        'Program Files/Epic Games/rocketleague/TAGame/Config',
        'Program Files (x86)/Epic Games/rocketleague/TAGame/Config',
        'rocketleague/TAGame/Config',
        'Program Files (x86)/Steam/steamapps/common/rocketleague/TAGame/Config',
        'SteamLibrary/steamapps/common/rocketleague/TAGame/Config',
        'Games/Rocket League/TAGame/Config',
    ]
    for root in roots:
        for sub in subpaths:
            candidate = Path(root) / sub
            if (candidate / 'TAStatsAPI.ini').exists() or (candidate / 'DefaultStatsAPI.ini').exists():
                return candidate
    return None


def enable_capture(config=None):
    """Use the user override so game updates do not reset the enabled rate."""
    if config is None:
        config = find_game_config_dir()
    if config is None:
        return 'Stats API config not auto-detected; live capture activates once Rocket League install folder is found.'
    target = config / 'TAStatsAPI.ini'
    default = config / 'DefaultStatsAPI.ini'
    if not target.exists() and not default.exists():
        return 'Stats API config missing; game installation could not be found.'
    text = (target if target.exists() else default).read_text(encoding='utf-8-sig')
    for key, value in [('PacketSendRate', 2), ('WebPort', 49124)]:
        pattern = rf'(?m)^{key}\s*=.*$'
        if re.search(pattern, text):
            text = re.sub(pattern, f'{key}={value}', text)
        else:
            text += f'\n{key}={value}\n'
    if not target.exists() or target.read_text(encoding='utf-8-sig') != text:
        if target.exists():
            backup = STATE / 'TAStatsAPI.original.ini'
            if not backup.exists():
                backup.parent.mkdir(exist_ok=True)
                backup.write_bytes(target.read_bytes())
        target.write_text(text, encoding='utf-8')
    return None


def refresh(force_cloud=False):
    with LOCK:
        if force_cloud:
            cloud = sync_cloud(force=True)
        else:
            path = STATE / 'cloud.json'
            cloud = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
        STATUS['cloud'] = {k: cloud.get(k) for k in ['status', 'error', 'synced']}
        data = collect()
        build()
        STATUS['revision'] = data['generated']
        return data


class Recorder:
    def __init__(self):
        self.matches = {}
        self.active = None
        self.started = None
        self.pending_winner = None
        self.goals = []
        self.history_replay = False
        path = STATE / 'matches.json'
        if path.exists():
            self.matches = {m['id']: m for m in json.loads(path.read_text(encoding='utf-8'))}

    def handle(self, packet):
        event, data = packet.get('Event'), packet.get('Data', {})
        if not isinstance(data, dict):
            return
        if event == 'ReplayCreated':
            self.history_replay = True
            self.active = None
            self.pending_winner = None
        elif event in ('MatchCreated', 'MatchInitialized'):
            self.history_replay = False
            if self.active and self.active.get('MatchGuid') != data.get('MatchGuid'):
                self.active = None
            self.started = utc()
            self.pending_winner = None
            self.goals = []
        elif event == 'GoalScored':
            scorer = data.get('Scorer', {})
            self.goals.append({'name': scorer.get('Name', ''), 'team': scorer.get('TeamNum'),
                               'speed_kph': round(data.get('GoalSpeed', 0) * .036, 1)})
        elif event == 'UpdateState':
            if not isinstance(data.get('Players'), list) or not isinstance(data.get('Game'), dict):
                return
            if self.active and self.active.get('MatchGuid') != data.get('MatchGuid'):
                self.pending_winner = None
                self.goals = []
                self.started = utc()
            self.active = copy.deepcopy(data)
            game = data['Game']
            # A history replay can emit UpdateState too; only record live online games.
            if game.get('bHasWinner') and self.pending_winner is None:
                winner = next((t.get('TeamNum') for t in game.get('Teams', []) if t.get('Name') == game.get('Winner')), None)
                self.pending_winner = winner
            STATUS['live'] = self.preview()
            self.finish()
        elif event == 'MatchEnded':
            if self.active and data.get('MatchGuid') == self.active.get('MatchGuid'):
                self.pending_winner = data.get('WinnerTeamNum')
                self.finish()
        elif event == 'MatchDestroyed':
            self.finish()
            self.active = None
            STATUS['live'] = None

    def preview(self):
        if not self.active:
            return None
        game = self.active['Game']
        return {'arena': ARENAS.get(game.get('Arena'), game.get('Arena', 'Map')),
                'clock': game.get('TimeSeconds'), 'overtime': game.get('bOvertime', False),
                'teams': [{k: t.get(k) for k in ['TeamNum', 'Name', 'Score']} for t in game.get('Teams', [])],
                'players': [{k: p.get(k) for k in ['Name', 'TeamNum', 'Score', 'Goals', 'Assists', 'Saves', 'Shots']} for p in self.active['Players']]}

    def finish(self):
        if self.pending_winner not in (0, 1) or not self.active:
            return
        state = self.active
        game = state['Game']
        guid = state.get('MatchGuid')
        if not guid or game.get('bReplay') or self.history_replay:
            return
        cfg = load_config()
        account_id = cfg.get('account_id', '').strip()
        player_name = cfg.get('display_name', '').strip()
        if not account_id and not player_name:
            return
        own = next((p for p in state['Players'] if account_id and p.get('PrimaryId', '').split('|')[1:2] == [account_id]), None)
        if not own and player_name and not account_id:
            own = next((p for p in state['Players'] if str(p.get('Name', '')).casefold() == player_name.casefold()), None)
        if not own or own.get('TeamNum') not in (0, 1):
            return

        def player(p):
            return dict(name=str(p.get('Name', 'Unknown')), team=p.get('TeamNum'),
                        **{k.lower(): p.get(k, 0) for k in ['Score', 'Goals', 'Assists', 'Saves', 'Shots']})

        roster = [player(p) for p in state['Players'] if p.get('TeamNum') in (0, 1)]
        scores = [next((t.get('Score', 0) for t in game.get('Teams', []) if t.get('TeamNum') == n), 0) for n in (0, 1)]
        pid = game.get('PlaylistId')
        mode = PLAYLISTS.get(pid, f'Playlist {pid}')
        old = self.matches.get(guid)
        match = dict(id=guid, date=old['date'] if old else self.started or utc(),
                     arena=ARENAS.get(game.get('Arena'), game.get('Arena', 'Unknown map')), mode=mode,
                     playlist=pid, kind='Ranked' if pid in (10, 11, 13, 27, 28, 29, 30) else 'Casual' if pid in (1, 2, 3, 4) else 'Private' if pid == 0 else 'Other',
                     result='Win' if own.get('TeamNum') == self.pending_winner else 'Loss',
                     scores=scores, team=own['TeamNum'], own=player(own), roster=roster,
                     duration=None, source='Live Stats API', title=mode, goals=copy.deepcopy(self.goals))
        with LOCK:
            if self.matches.get(guid) == match:
                return
            self.matches[guid] = match
            atomic_json(STATE / 'matches.json', list(self.matches.values()))


def sync_loop():
    while True:
        time.sleep(15)
        try:
            refresh()
        except Exception as exc:
            STATUS['sync_error'] = f'Import failed: {type(exc).__name__}; previous snapshot retained.'
        else:
            STATUS.pop('sync_error', None)


def record_loop():
    import websocket
    recorder = Recorder()
    while True:
        connection = None
        try:
            warning = enable_capture()
            if warning:
                STATUS['config_error'] = warning
            else:
                STATUS.pop('config_error', None)
            connection = websocket.create_connection('ws://127.0.0.1:49124', timeout=8, http_proxy_host=None, suppress_origin=True)
            STATUS.update(connected=True, message='Connected to Rocket League')
            while True:
                try:
                    raw = connection.recv()
                except websocket.WebSocketTimeoutException:
                    continue
                if not raw:
                    break
                try:
                    recorder.handle(json.loads(raw))
                except (ValueError, TypeError, KeyError, IndexError):
                    STATUS['message'] = 'Ignored an incomplete game packet'
        except (OSError, websocket.WebSocketException):
            pass
        finally:
            STATUS.update(connected=False, message='Waiting for Rocket League · live capture starts when the game opens', live=None)
            if connection:
                connection.close()
        time.sleep(4)


class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        allowed = (f'http://127.0.0.1:{self.server.server_port}', f'http://localhost:{self.server.server_port}')
        if self.headers.get('Host') not in tuple(h.removeprefix('http://') for h in allowed) or self.headers.get('Origin') not in allowed:
            self.send_error(403)
            return
        content_type = self.headers.get('Content-Type', '')
        if self.path not in ('/api/cloud/login', '/api/cloud/sync', '/api/cloud/logout', '/api/session/reset') or not content_type.startswith('application/json'):
            self.send_error(404)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length < 8192:
                raise ValueError()
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict) or (self.path == '/api/cloud/login' and not isinstance(payload.get('code'), str)):
                raise ValueError()
            with LOCK:
                if self.path == '/api/cloud/login':
                    login_code(payload['code'])
                    data = refresh(force_cloud=True)
                elif self.path == '/api/cloud/logout':
                    logout()
                    data = refresh(force_cloud=False)
                elif self.path == '/api/session/reset':
                    reset_session()
                    data = refresh(force_cloud=False)
                else:
                    data = refresh(force_cloud=True)
            body = json.dumps(data).encode()
        except CloudError as exc:
            body = json.dumps({'error': str(exc)}).encode()
            self.send_response(400)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(body)
            return
        except (ValueError, KeyError, TypeError):
            self.send_error(400, 'Invalid request payload')
            return
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get('Host') not in (f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'):
            self.send_error(403)
            return
        route = self.path.split('?')[0]
        if route == '/api/status':
            body = json.dumps(STATUS).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)
        elif route == '/api/refresh':
            try:
                data = refresh()
            except Exception:
                self.send_error(500, 'Import failed; previous snapshot retained')
                return
            body = json.dumps(data).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)
        elif route in ('/data.json', '/data.js') and (STATE / route.lstrip('/')).exists():
            runtime_file = STATE / route.lstrip('/')
            body = runtime_file.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json' if route.endswith('.json') else 'application/javascript; charset=utf-8')
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--open', action='store_true')
    parser.add_argument('--port', type=int, default=8770)
    args = parser.parse_args()
    reset_session()
    enable_capture()
    refresh()
    http = ThreadingHTTPServer(('127.0.0.1', args.port), partial(Handler, directory=str(DIST)))
    threading.Thread(target=record_loop, daemon=True).start()
    threading.Thread(target=sync_loop, daemon=True).start()
    print(f'Rocket League Performance Studio: http://127.0.0.1:{args.port}/', flush=True)
    if args.open:
        webbrowser.open(f'http://127.0.0.1:{args.port}/')
    try:
        http.serve_forever()
    except KeyboardInterrupt:
        http.server_close()
