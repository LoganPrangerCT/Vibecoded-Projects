"""Authenticated, read-only PsyNet match history. Credentials never enter snapshots.

Protocol reference: https://github.com/rlrml/rlru/tree/main/crates/psynet
Epic authentication reference: https://github.com/rlrml/rlru/blob/main/src/auth.rs
"""
import argparse
import base64
import csv
import ctypes
import hashlib
import hmac
import json
import math
import os
import re
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

from .collect import ARENAS, PLAYLISTS, STATE, atomic_json, game_directory, load_config, save_config, utc

EGS_ID = '34a02cf8f4414e29b15921876da36f9a'
EGS_BASIC = base64.b64encode((EGS_ID + ':daafbccc737745039dffe53d94fc76cf').encode()).decode()
EOS_BASIC = 'eHl6YTc4OTFwNUQ3czlSNkdtNm1vVEhXR2xvZXJwN0I6S25oMThkdTROVmxGcyszdVErWlBwRENWdG8wV1lmNHlYUDgrT2N3VnQxbw=='
DEPLOYMENT = 'da32ae9c12ae40e8a112c52e1f17f3ba'
SIGNING_KEY = b'c338bd36fb8c42b1a431d30add939fc7'
LOGIN_URL = 'https://www.epicgames.com/id/login?redirectUrl=' + urllib.parse.quote(
    'https://www.epicgames.com/id/api/redirect?clientId=' + EGS_ID + '&responseType=code', safe='')
LOCK = threading.RLock()


class CloudError(Exception):
    pass


class CloudPaused(CloudError):
    pass


def require_game_closed():
    """PsyNet authenticates a game session and can displace the active client."""
    if os.name != 'nt':
        return
    try:
        result = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq RocketLeague.exe', '/FO', 'CSV', '/NH'],
                                capture_output=True, text=True, timeout=10,
                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except (OSError, subprocess.TimeoutExpired):
        raise CloudPaused('Cloud import paused: could not verify that Rocket League is closed') from None
    if result.returncode:
        raise CloudPaused('Cloud import paused: could not verify that Rocket League is closed')
    if any(row and row[0].casefold() == 'rocketleague.exe' for row in csv.reader(result.stdout.splitlines())):
        raise CloudPaused('Cloud import paused while Rocket League is running. Close the game before importing cloud history.')


def request(url, params=None, headers=None, form=False):
    body = None if params is None else (urllib.parse.urlencode(params).encode() if form else json.dumps(params, separators=(',', ':')).encode())
    header = {'User-Agent': 'UELauncher/11.0.1 Windows', **(headers or {})}
    if body is not None:
        header.setdefault('Content-Type', 'application/x-www-form-urlencoded' if form else 'application/json')
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=header), timeout=20) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        raise CloudError(f'Cloud service returned HTTP {exc.code}') from None
    except (OSError, ValueError):
        raise CloudError('Cloud service unavailable or returned invalid data') from None


def protect(raw, decrypt=False):
    """Windows DPAPI binds the saved login to this Windows user."""
    if os.name != 'nt':
        return raw
    class Blob(ctypes.Structure):
        _fields_ = [('size', ctypes.c_ulong), ('data', ctypes.POINTER(ctypes.c_ubyte))]
    buf = ctypes.create_string_buffer(raw)
    source = Blob(len(raw), ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte)))
    output = Blob()
    function = ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData
    if not function(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output)):
        raise CloudError('Could not unlock the saved Epic login; sign in again')
    try:
        return ctypes.string_at(output.data, output.size)
    finally:
        ctypes.windll.kernel32.LocalFree(output.data)


def save_token(token, display_name=None):
    account_id = token.get('account_id')
    if not account_id or not isinstance(account_id, str):
        raise CloudError('Epic response did not include an account ID')
    existing_name = load_config().get('display_name')
    name = display_name or token.get('displayName') or token.get('display_name') or existing_name or 'Player'
    STATE.mkdir(exist_ok=True)
    path = STATE / 'epic-login.bin'
    temporary = path.with_suffix('.tmp')
    payload = {k: token[k] for k in ['account_id', 'access_token', 'refresh_token', 'expires_at']}
    payload['display_name'] = name
    temporary.write_bytes(protect(json.dumps(payload).encode()))
    if os.name != 'nt':
        os.chmod(temporary, 0o600)
    temporary.replace(path)
    save_config({'account_id': account_id, 'display_name': name})


def eos_token(params):
    return request('https://api.epicgames.dev/epic/oauth/v2/token',
                   {**params, 'deployment_id': DEPLOYMENT, 'scope': 'basic_profile'},
                   {'Authorization': 'Basic ' + EOS_BASIC}, form=True)


def login_code(code):
    require_game_closed()
    code = code.strip()
    if code.startswith('{'):
        try:
            payload = json.loads(code)
        except ValueError:
            raise CloudError('Invalid JSON pasted. Copy either the authorizationCode value or the full JSON from Epic.') from None
        action = payload.get('metadata', {}).get('correctiveAction')
        if action in ('PRIVACY_POLICY_ACCEPTANCE', 'EULA_ACCEPTANCE'):
            raise CloudError('Epic requires agreement acceptance. Open the Epic Games Store in the same browser, review the policy prompt, then get a fresh authorizationCode.')
        if payload.get('errorCode'):
            raise CloudError('Epic did not issue an authorizationCode. Complete sign-in on Epic Games, then retry.')
        code = payload.get('authorizationCode', '')
    if not isinstance(code, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{16,512}', code):
        raise CloudError('Paste a valid authorizationCode (or the full JSON response) from the Epic sign-in page.')
    token = request('https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token',
                    {'grant_type': 'authorization_code', 'code': code, 'token_type': 'eg1'},
                    {'Authorization': 'Basic ' + EGS_BASIC}, form=True)
    account_id = token.get('account_id')
    if not account_id:
        raise CloudError('Epic login did not return an account ID.')
    display_name = token.get('displayName') or 'Player'
    exchange = request('https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/exchange',
                       headers={'Authorization': 'Bearer ' + token['access_token']})
    eos = eos_token({'grant_type': 'exchange_code', 'exchange_code': exchange['code']})
    save_token(eos, display_name=display_name)
    return {'account_id': account_id, 'display_name': display_name}


def reset_session():
    """Clear active login session so the next run always starts at onboarding."""
    with LOCK:
        for name in ['epic-login.bin', 'config.json', 'data.json', 'data.js']:
            path = STATE / name
            if path.exists():
                path.unlink()


def logout():
    with LOCK:
        reset_session()
        for name in ['cloud.json', 'matches.json']:
            path = STATE / name
            if path.exists():
                path.unlink()


def access_token():
    require_game_closed()
    path = STATE / 'epic-login.bin'
    if not path.exists():
        raise CloudError('Epic sign-in required for cloud match history')
    token = json.loads(protect(path.read_bytes(), decrypt=True))
    display_name = token.get('display_name') or load_config().get('display_name') or 'Player'
    if datetime.fromisoformat(token['expires_at'].replace('Z', '+00:00')).timestamp() < time.time() + 900:
        token = eos_token({'grant_type': 'refresh_token', 'refresh_token': token['refresh_token']})
        save_token(token, display_name=display_name)
    return token['access_token'], token['account_id'], display_name


def build_id(version):
    crc = 0xffffffff
    for byte in version.encode('utf-16-le'):
        crc ^= byte << 24
        for _ in range(8):
            crc = ((crc << 1) ^ (0x04c11db7 if crc & 0x80000000 else 0)) & 0xffffffff
    result = crc ^ 0xffffffff
    return str(result if result < 0x80000000 else result - 0x100000000)


def game_build():
    logs = sorted((game_directory() / 'Logs').glob('Launch*.log'), key=lambda p: p.stat().st_mtime, reverse=True)
    for path in logs:
        version = None
        feature = None
        with path.open(encoding='utf-8', errors='replace') as lines:
            for line in lines:
                match = re.fullmatch(r'Log: GPsyonixBuildID ([0-9.]+)\s*', line)
                if match:
                    version = match[1]
                match = re.search(r'\bPrimeUpdate\d+(?:_\d+)*\b', line)
                if match:
                    feature = match[0]
                if version and feature:
                    return version, feature
    raise CloudError('Game build metadata unavailable. Launch Rocket League once on this PC, then retry.')


def signature(body):
    return base64.b64encode(hmac.new(SIGNING_KEY, b'-' + body, hashlib.sha256).digest()).decode()


def build_secret(version):
    """Cache the matching public SDK client-build key; never export it with stats."""
    path = STATE / 'psynet-build.json'
    cached = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    if cached.get('version') == version and re.fullmatch(r'[a-fA-F0-9]{64}', cached.get('secret', '')):
        return cached['secret']
    url = 'https://raw.githubusercontent.com/dank/rlapi/master/psynet.go'
    try:
        with urllib.request.urlopen(url, timeout=15) as response:
            source = response.read(1024 * 1024).decode('utf-8')
        metadata = {}
        for name in ['gameVersion', 'buildSecret']:
            match = re.search(r'\b' + name + r'\s*=\s*"([^"]+)"', source)
            if not match:
                raise ValueError()
            metadata[name] = match[1]
        if metadata['gameVersion'] != version or not re.fullmatch(r'[a-fA-F0-9]{64}', metadata['buildSecret']):
            raise ValueError()
    except (OSError, ValueError):
        raise CloudError('Cloud client build configuration needs an update; previous match history retained') from None
    atomic_json(path, {'version': version, 'secret': metadata['buildSecret']})
    return metadata['buildSecret']


class PsyNet:
    def __init__(self, token, account_id, player_name):
        import websocket
        require_game_closed()
        version, feature = game_build()
        self.headers = {'User-Agent': f'RL Win/{version} gzip', 'PsyBuildID': build_id(version), 'PsyEnvironment': 'Prod'}
        player = 'Epic|' + account_id + '|0'
        params = dict(Platform='Epic', PlayerName=player_name, PlayerID=account_id, Language='INT', AuthTicket=token,
                      BuildRegion='', FeatureSet=feature, Device='PC', LocalFirstPlayerID=player,
                      bSkipAuth=False, bSetAsPrimaryAccount=False, EpicAuthTicket=token, EpicAccountID=account_id)
        body = json.dumps(params, separators=(',', ':')).encode()
        response = request('https://api.rlpp.psynet.gg/rpc/Auth/AuthPlayer/v2', params,
                           {**self.headers, 'PsyBuildSecret': build_secret(version), 'Content-Type': 'application/x-www-form-urlencoded', 'PsyRequestID': 'PsyNetMessage_X_0', 'PsySig': signature(body)})
        result = self.unwrap(response)
        url = result['PerConURLv2']
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != 'wss' or not parsed.hostname.endswith('.psynet.gg'):
            raise CloudError('Unexpected cloud connection address')
        self.socket = websocket.create_connection(url, timeout=20, suppress_origin=True,
            header={**self.headers, 'PsyToken': result['PsyToken'], 'PsySessionID': result['SessionID']})
        self.counter = 0

    @staticmethod
    def unwrap(response):
        if response.get('Error'):
            kind = str(response['Error'].get('Type', 'CloudError'))
            raise CloudError('PsyNet rejected the request: ' + (kind if re.fullmatch(r'[\w.:-]{1,100}', kind) else 'CloudError'))
        if not isinstance(response.get('Result'), dict):
            raise CloudError('Cloud response did not contain a result')
        return response['Result']

    def call(self, service, params):
        if service not in ('Matches/GetMatchHistory v1',):
            raise CloudError('This client only supports read-only match history')
        self.counter += 1
        request_id = 'PsyNetMessage_X_' + str(self.counter)
        body = json.dumps(params, separators=(',', ':')).encode()
        message = f'PsyRequestID: {request_id}\r\nPsyService: {service}\r\nPsySig: {signature(body)}\r\n\r\n' + body.decode()
        self.socket.send(message)
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            raw = self.socket.recv()
            if isinstance(raw, bytes):
                raw = raw.decode()
            if not raw:
                raise CloudError('Cloud connection closed')
            if '\r\n\r\n' not in raw:
                continue
            headers, payload = raw.split('\r\n\r\n', 1)
            parsed = dict(line.split(': ', 1) for line in headers.split('\r\n') if ': ' in line)
            if parsed.get('PsyResponseID') == request_id:
                return self.unwrap(json.loads(payload))
        raise CloudError('Cloud history request timed out')

    def close(self):
        self.socket.close()


def number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        raise CloudError('Cloud response contains invalid statistics')
    return value


def normalize(entries, account_id):
    matches = []
    self_pid = 'Epic|' + account_id + '|0'
    for entry in entries:
        raw = entry['Match']
        players = raw['Players']
        own = next((p for p in players if p.get('PlayerID') == self_pid), None)
        if own is None:
            continue

        def player(p):
            team = p.get('LastTeam')
            if type(team) is not int or team not in (0, 1) or not isinstance(p.get('PlayerName'), str):
                raise CloudError('Cloud response contains an invalid player')
            return dict(name=p['PlayerName'], team=team, **{k.lower(): number(p[k]) for k in ['Score', 'Goals', 'Assists', 'Saves', 'Shots']})

        roster = [player(p) for p in players if p.get('LastTeam') in (0, 1)]
        mine = player(own)
        scores = [number(raw['Team0Score']), number(raw['Team1Score'])]
        team = mine['team']
        pid = raw['Playlist']
        result = 'Win' if scores[team] > scores[1 - team] else 'Loss' if scores[team] < scores[1 - team] else 'Draw'
        guid = raw['MatchGUID']
        if not isinstance(guid, str) or not re.fullmatch(r'[A-Fa-f0-9]{32}', guid):
            raise CloudError('Cloud response contains an invalid match ID')
        epoch = number(raw['RecordStartTimestamp'])
        if epoch <= 0 or not isinstance(raw.get('MapName'), str) or type(pid) is not int:
            raise CloudError('Cloud response contains invalid match metadata')
        matches.append(dict(
            id=guid.upper(), date=utc(epoch), arena=ARENAS.get(raw['MapName'], raw['MapName']),
            mode=PLAYLISTS.get(pid, 'Private match' if pid == 0 else f'Playlist {pid}'), playlist=pid,
            kind='Ranked' if pid in (10, 11, 13, 27, 28, 29, 30) else 'Private' if pid == 0 else 'Casual' if pid in (1, 2, 3, 4) else 'Other',
            result=result, scores=scores, team=team, own=mine, roster=roster, duration=None,
            source='Cloud match history', title=PLAYLISTS.get(pid, 'Cloud match'), goals=[],
        ))
    return matches


def sync(force=False):
    with LOCK:
        path = STATE / 'cloud.json'
        old = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
        if not force and time.time() - old.get('attempt_epoch', 0) < 60:
            return old
        state = {**old, 'attempt_epoch': time.time()}
        rpc = None
        try:
            token, account_id, display_name = access_token()
            self_pid = 'Epic|' + account_id + '|0'
            rpc = PsyNet(token, account_id, display_name)
            result = rpc.call('Matches/GetMatchHistory v1', {'PlayerID': self_pid})
            entries = result['Matches']
            if not isinstance(entries, list) or len(entries) > 1000:
                raise CloudError('Invalid cloud match history')
            latest = normalize(entries, account_id)
            prior_matches = old.get('matches', []) if old.get('account_id') == account_id else []
            archive = {m['id']: m for m in prior_matches}
            added = sum(m['id'] not in archive for m in latest)
            archive.update({m['id']: m for m in latest})
            matches = sorted(archive.values(), key=lambda m: m.get('date') or '', reverse=True)
            state.update(account_id=account_id, matches=matches, synced=utc(), status='connected', error=None,
                         history=dict(returned=len(latest), added=added, archived=len(matches),
                                      oldest=matches[-1]['date'] if matches else None,
                                      newest=matches[0]['date'] if matches else None))
        except Exception as exc:
            state.update(status='paused' if isinstance(exc, CloudPaused) else 'sign_in' if not (STATE / 'epic-login.bin').exists() else 'error',
                         error=str(exc) if isinstance(exc, CloudError) else 'Cloud sync failed; previous history retained')
        finally:
            if rpc:
                rpc.close()
        atomic_json(path, state)
        return state


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--login-file', type=Path)
    parser.add_argument('--login-url', action='store_true')
    args = parser.parse_args()
    if args.login_url:
        print(LOGIN_URL)
    else:
        if args.login_file:
            login_code(args.login_file.read_text(encoding='utf-8-sig'))
        result = sync(force=True)
        print(json.dumps({k: result.get(k) for k in ['status', 'error', 'synced']}))
        print('Cloud matches:', len(result.get('matches', [])))
