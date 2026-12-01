import copy
import json
import struct
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path
from unittest.mock import patch

import server
import tools.cloud as cloud
import tools.collect as collector
from tools.activity import read_activity
from tools.collect import collect, utc
from tools.replays import Reader, read_header

TEST_ACCOUNT = 'abcdef0123456789abcdef0123456789'
TEST_PLAYER = 'AerialAce'


class DataTests(unittest.TestCase):
    def test_unconfigured_collect_returns_empty_onboarding_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(collector, 'STATE', Path(tmp)):
            data = collect()
            self.assertFalse(data['profile']['configured'])
            self.assertEqual(data['profile']['name'], '')
            self.assertEqual(data['matches'], [])
            self.assertNotIn('ranks', data)
            self.assertNotIn('career', data)

    def test_replay_header_unicode_and_truncation(self):
        text = '雪だるま'
        raw = (text + '\0').encode('utf-16-le')
        self.assertEqual(Reader(struct.pack('<i', -len(raw) // 2) + raw).string(), text)
        with self.assertRaises(ValueError):
            Reader(struct.pack('<i', 200000)).string()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'bad.replay'
            path.write_bytes(struct.pack('<II', 100, 0) + b'bad')
            with self.assertRaises(ValueError):
                read_header(path)

    def test_recorder_final_winner_dedup_and_replay_exclusion(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(server, 'STATE', Path(tmp)), \
             patch.object(server, 'load_config', return_value={'account_id': TEST_ACCOUNT, 'display_name': TEST_PLAYER}):
            r = server.Recorder()
            own = dict(Name=TEST_PLAYER, PrimaryId='Epic|' + TEST_ACCOUNT + '|0', TeamNum=1, Score=300, Goals=2, Assists=1, Saves=1, Shots=4)
            state = dict(MatchGuid='test-match', Players=[own], Game=dict(Teams=[dict(TeamNum=0, Score=1), dict(TeamNum=1, Score=2)], PlaylistId=11, Arena='Stadium_P', bReplay=False, bHasWinner=False))
            r.handle(dict(Event='MatchCreated', Data=dict(MatchGuid='test-match')))
            r.handle(dict(Event='UpdateState', Data=state))
            self.assertFalse(r.matches)
            r.handle(dict(Event='MatchEnded', Data=dict(MatchGuid='test-match', WinnerTeamNum=1)))
            self.assertEqual(r.matches['test-match']['result'], 'Win')
            self.assertEqual(r.matches['test-match']['kind'], 'Ranked')
            r.handle(dict(Event='MatchEnded', Data=dict(MatchGuid='test-match', WinnerTeamNum=1)))
            self.assertEqual(len(r.matches), 1)

    def test_capture_override_survives_disabled_default(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / 'DefaultStatsAPI.ini').write_text('[TAGame.MatchStatsExporter_TA]\nPort=49123\nWebPort=49124\nPacketSendRate=0\n')
            self.assertIsNone(server.enable_capture(folder))
            target = folder / 'TAStatsAPI.ini'
            self.assertIn('PacketSendRate=2', target.read_text())
            before = target.stat().st_mtime_ns
            server.enable_capture(folder)
            self.assertEqual(target.stat().st_mtime_ns, before)
            self.assertIn('PacketSendRate=0', (folder / 'DefaultStatsAPI.ini').read_text())

    def test_history_replay_does_not_become_a_new_live_match(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(server, 'STATE', Path(tmp)), \
             patch.object(server, 'load_config', return_value={'account_id': TEST_ACCOUNT, 'display_name': TEST_PLAYER}):
            recorder = server.Recorder()
            own = dict(Name=TEST_PLAYER, PrimaryId='Epic|' + TEST_ACCOUNT + '|0', TeamNum=0, Score=200, Goals=1, Assists=0, Saves=0, Shots=1)
            state = dict(MatchGuid='old-game', Players=[own], Game=dict(Teams=[dict(TeamNum=0, Name='Blue', Score=1), dict(TeamNum=1, Name='Orange', Score=0)], PlaylistId=11, bReplay=False, bHasWinner=True, Winner='Blue'))
            recorder.handle(dict(Event='ReplayCreated', Data={'MatchGuid': 'old-game'}))
            recorder.handle(dict(Event='UpdateState', Data=state))
            recorder.handle(dict(Event='MatchEnded', Data={'MatchGuid': 'old-game', 'WinnerTeamNum': 0}))
            self.assertFalse(recorder.matches)
            recorder.handle(dict(Event='MatchCreated', Data={'MatchGuid': 'new-game'}))
            state['MatchGuid'] = 'new-game'
            recorder.handle(dict(Event='UpdateState', Data=state))
            self.assertEqual(recorder.matches['new-game']['result'], 'Win')
            own['Score'] = 300
            recorder.handle(dict(Event='UpdateState', Data=state))
            self.assertEqual(json.loads((Path(tmp) / 'matches.json').read_text())[0]['own']['score'], 300)
            other = copy.deepcopy(state)
            other['MatchGuid'] = 'replay'
            other['Game']['bReplay'] = True
            recorder.handle(dict(Event='UpdateState', Data=other))
            recorder.handle(dict(Event='MatchEnded', Data=dict(MatchGuid='replay', WinnerTeamNum=0)))
            self.assertEqual(len(recorder.matches), 1)
            stranger = copy.deepcopy(state)
            stranger['MatchGuid'] = 'spectator'
            stranger['Players'][0]['PrimaryId'] = 'Epic|someone-else|0'
            recorder.handle(dict(Event='UpdateState', Data=stranger))
            recorder.handle(dict(Event='MatchEnded', Data=dict(MatchGuid='spectator', WinnerTeamNum=0)))
            self.assertEqual(len(recorder.matches), 1)

    def test_activity_is_allowlisted_deduplicated_and_not_a_scoreboard(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'Launch.log'
            raw = 'Log: Log file open, 15/11/2026 19:04:12\nLog: secret=do-not-export\n[0203.00] Log: LoadMap: 127.0.0.1:9000/Stadium_P?Name=private\n[0205.31] ScriptLog: MatchGUID: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n'
            p.write_text(raw)
            (Path(tmp) / 'Launch-backup.log').write_text(raw)
            rows = read_activity(Path(tmp))
            self.assertEqual(len(rows), 1)
            self.assertEqual(set(rows[0]), {'id', 'date', 'arena', 'source'})
            self.assertNotIn('secret', json.dumps(rows))
            self.assertNotIn('127.0.0.1', json.dumps(rows))
            self.assertNotIn('own', rows[0])

    def test_today_capture_reaches_refresh_and_session_reset_returns_to_onboarding(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / 'config.json').write_text(json.dumps({'account_id': TEST_ACCOUNT, 'display_name': TEST_PLAYER}))
            with patch.object(server, 'STATE', folder), \
                 patch.object(cloud, 'STATE', folder), \
                 patch.object(collector, 'STATE', folder), \
                 patch.object(collector, 'game_directory', return_value=folder / 'game'), \
                 patch.object(server, 'sync_cloud', return_value={}) as cloud_sync, \
                 patch.object(server, 'build') as build:
                recorder = server.Recorder()
                players = [dict(Name=name, PrimaryId='Epic|' + account + '|0', TeamNum=0, Score=300, Goals=2, Assists=0, Saves=1, Shots=3)
                           for name, account in [(TEST_PLAYER, TEST_ACCOUNT), ('DuoMate', 'other')]]
                state = dict(MatchGuid='today-capture', Players=players, Game=dict(PlaylistId=11, Arena='Stadium_P', bReplay=False, bHasWinner=True, Winner='Blue', Teams=[dict(Name='Blue', TeamNum=0, Score=4), dict(Name='Orange', TeamNum=1, Score=1)]))
                recorder.handle(dict(Event='MatchCreated', Data={'MatchGuid': 'today-capture'}))
                recorder.handle(dict(Event='UpdateState', Data=state))
                http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
                worker = threading.Thread(target=http.serve_forever, daemon=True)
                worker.start()
                try:
                    base = f'http://127.0.0.1:{http.server_port}'
                    with urllib.request.urlopen(base + '/api/refresh') as response:
                        data = json.load(response)
                        self.assertIn('no-store', response.headers.get('Cache-Control'))
                    self.assertEqual(data['matches'][0]['id'], 'today-capture')
                    self.assertTrue(data['matches'][0]['date'].startswith(utc()[:10]))
                    self.assertEqual(json.loads((folder / 'data.json').read_text())['matches'], data['matches'])
                    build.assert_called()
                    cloud_sync.assert_not_called()

                    reset_req = urllib.request.Request(base + '/api/session/reset', data=b'{}', headers={'Content-Type': 'application/json', 'Origin': base})
                    with urllib.request.urlopen(reset_req) as response:
                        reset_data = json.load(response)
                    self.assertFalse(reset_data['profile']['configured'])
                    self.assertEqual(reset_data['matches'], [])

                    bad_req = urllib.request.Request(base + '/api/cloud/login', data=b'{"code":"test"}', headers={'Content-Type': 'application/json', 'Origin': 'https://untrusted.example'})
                    with self.assertRaises(urllib.error.HTTPError) as error:
                        urllib.request.urlopen(bad_req)
                    self.assertEqual(error.exception.code, 403)
                finally:
                    http.shutdown()
                    http.server_close()
                    worker.join()


if __name__ == '__main__':
    unittest.main()
