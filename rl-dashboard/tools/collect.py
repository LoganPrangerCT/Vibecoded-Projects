"""Produce an allowlisted dashboard snapshot from local files. Read-only game access."""
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from .replays import read_header

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dashboard' / 'dist'
STATE = ROOT / '.runtime'
PLAYLISTS = {1: 'Casual Duel', 2: 'Casual Doubles', 3: 'Casual Standard', 4: 'Chaos',
             10: 'Ranked Duel', 11: 'Ranked Doubles', 13: 'Ranked Standard', 22: 'Tournament',
             27: 'Hoops', 28: 'Rumble', 29: 'Dropshot', 30: 'Snow Day'}
ARENAS = {'Farm_GRS_P': 'Farmstead', 'NeoTokyo_Arcade_P': 'Neo Tokyo',
          'Woods_Night_P': 'Forbidden Temple', 'CHN_Stadium_P': 'Forbidden Temple',
          'Stadium_P': 'DFH Stadium', 'UtopiaStadium_Lux_P': 'Utopia Coliseum',
          'Park_Rainy_P': 'Beckwith Park', 'NeoTokyo_Standard_P': 'Neo Tokyo', 'cs_p': 'Champions Field'}
UI_FILES = ['index.html', 'app.js', 'stats.js', 'teammates.js', 'style.css']


def utc(epoch=None):
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat() if epoch else datetime.now(timezone.utc).isoformat()


def atomic_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False), encoding='utf-8')
    os.replace(tmp, path)


def load_config():
    path = STATE / 'config.json'
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_config(updates):
    cfg = {**load_config(), **updates}
    atomic_json(STATE / 'config.json', cfg)
    return cfg


def game_directory():
    candidates = [Path.home() / 'OneDrive/Documents/My Games/Rocket League/TAGame',
                  Path.home() / 'Documents/My Games/Rocket League/TAGame']
    return next((p for p in candidates if p.exists()), candidates[0])


def ui_version():
    return hashlib.sha256(b''.join((DIST / name).read_bytes() for name in UI_FILES if (DIST / name).exists())).hexdigest()[:12]


def replay_match(path, player_name=None):
    if not player_name:
        return None
    header = read_header(path)
    roster = [{k.lower(): p[k] for k in ['Name', 'Team', 'Score', 'Goals', 'Assists', 'Saves', 'Shots'] if k in p}
              for p in header.get('PlayerStats', [])]
    own = next((p for p in roster if str(p.get('name', '')).casefold() == player_name.casefold()), None)
    if not own:
        return None
    team = own.get('team', 0)
    scores = [header.get('Team0Score', 0), header.get('Team1Score', 0)]
    winner = header.get('WinningTeam')
    if winner is None and scores[0] != scores[1]:
        winner = 0 if scores[0] > scores[1] else 1
    kind = header.get('MatchType', 'Unknown')
    # Replay headers do not reliably identify ranked playlist. Never infer ranked from team size.
    teams = [sum(p.get('team') == t for p in roster) for t in [0, 1]]
    size = max(teams)
    return dict(id=header.get('MatchGUID', header.get('MatchGuid', header.get('Id', path.stem))),
                date=utc(header['MatchStartEpoch']) if header.get('MatchStartEpoch') else None,
                arena=ARENAS.get(header.get('MapName'), header.get('MapName', 'Unknown map')),
                mode=f'{size}v{size}', playlist=None, kind=kind,
                result='Win' if winner == team else 'Loss' if winner in (0, 1) else 'Unknown',
                scores=scores, team=team, duration=round(header.get('TotalSecondsPlayed', 0)),
                own=own, roster=roster, goals=[dict(name=g.get('PlayerName'), team=g.get('PlayerTeam'),
                replay_second=round(g.get('frame', 0) / header.get('RecordFPS', 30), 1)) for g in header.get('Goals', [])],
                source='Saved replay', title=header.get('ReplayName', path.stem), forfeit=header.get('bForfeit', False))


def empty_snapshot():
    return {
        'schema': 1,
        'generated': utc(),
        'ui_version': ui_version(),
        'profile': {'name': '', 'platform': 'Epic Games', 'key': 'player', 'configured': False},
        'matches': [],
        'activity': [],
        'cloud': {'status': 'sign_in', 'error': None, 'synced': None},
        'errors': [],
    }


def collect():
    from .activity import read_activity
    cfg = load_config()
    account_id = cfg.get('account_id', '').strip()
    player_name = cfg.get('display_name', '').strip()
    if not account_id:
        snapshot = empty_snapshot()
        atomic_json(STATE / 'data.json', snapshot)
        (STATE / 'data.js').write_text('window.ROCKET_DATA=' + json.dumps(snapshot, ensure_ascii=True).replace('<', '\\u003c') + ';', encoding='utf-8')
        return snapshot

    game = game_directory()
    errors = []
    runtime_data = STATE / 'data.json'
    previous = json.loads(runtime_data.read_text(encoding='utf-8')) if runtime_data.exists() else {}
    if previous.get('profile', {}).get('name') and player_name and previous['profile']['name'] != player_name:
        previous = {}
    snapshot = {
        'generated': utc(),
        'profile': {'name': player_name or 'Player', 'platform': 'Epic Games', 'key': 'player', 'configured': True},
    }

    matches = {m['id']: m for m in previous.get('matches', [])}
    live_file = STATE / 'matches.json'
    if live_file.exists():
        matches.update({m['id']: m for m in json.loads(live_file.read_text(encoding='utf-8'))})

    replays = {p for folder in ['DemosEpic', 'Demos'] for p in (game / folder).rglob('*.replay')}
    for replay in sorted(replays):
        try:
            match = replay_match(replay, player_name=player_name)
            if match:
                existing = matches.get(match['id'])
                if existing and existing.get('playlist') is not None:
                    match.update(kind=existing['kind'], playlist=existing['playlist'], mode=existing['mode'],
                                 mvp=existing.get('mvp', False))
                matches[match['id']] = match
        except Exception as exc:
            errors.append(f'Could not read replay {replay.name}: {type(exc).__name__}')

    cloud_file = STATE / 'cloud.json'
    cloud = json.loads(cloud_file.read_text(encoding='utf-8')) if cloud_file.exists() else {}
    if not cloud.get('account_id') or cloud.get('account_id') == account_id:
        for match in cloud.get('matches', []):
            existing = matches.get(match['id'])
            if existing:
                match = {**match, 'goals': existing.get('goals', []), 'duration': existing.get('duration')}
            matches[match['id']] = match

    snapshot['matches'] = sorted(matches.values(), key=lambda m: m.get('date') or '', reverse=True)
    snapshot['cloud'] = {k: cloud.get(k) for k in ['status', 'error', 'synced', 'history']}

    activity = {m['id']: m for m in previous.get('activity', [])}
    activity.update({m['id']: m for m in read_activity(game / 'Logs')})
    snapshot['activity'] = sorted(activity.values(), key=lambda m: m['date'], reverse=True)
    snapshot['errors'] = errors
    snapshot['schema'] = 1
    snapshot['ui_version'] = ui_version()

    atomic_json(STATE / 'data.json', snapshot)
    (STATE / 'data.js').write_text('window.ROCKET_DATA=' + json.dumps(snapshot, ensure_ascii=True).replace('<', '\\u003c') + ';', encoding='utf-8')
    return snapshot


if __name__ == '__main__':
    d = collect()
    print(f"Snapshot: {len(d['matches'])} matches. Warnings: {len(d['errors'])}")
