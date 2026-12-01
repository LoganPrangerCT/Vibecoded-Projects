import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tools import cloud
import tools.collect as collector

TEST_ACCOUNT = '0123456789abcdef0123456789abcdef'
TEST_PLAYER = 'SkyStriker'


def history():
    return [{'ReplayUrl': 'https://private.example/replay?token=private', 'Match': {
        'MatchGUID': 'A' * 32, 'RecordStartTimestamp': 1794791400, 'MapName': 'Stadium_P', 'Playlist': 11,
        'Team0Score': 4, 'Team1Score': 2, 'Players': [
            dict(PlayerID='Epic|' + TEST_ACCOUNT + '|0', PlayerName=TEST_PLAYER, LastTeam=0, Score=500, Goals=3, Assists=1, Saves=2, Shots=5, Skills=None),
            dict(PlayerID='Epic|teammate-id-1|0', PlayerName='BoostBuddy', LastTeam=0, Score=300, Goals=1, Assists=2, Saves=1, Shots=3, Skills=None),
            dict(PlayerID='Epic|opponent-id-1|0', PlayerName='RivalOne', LastTeam=1, Score=250, Goals=2, Assists=0, Saves=1, Shots=4, Skills=None)]}}]


class CloudTests(unittest.TestCase):
    def test_running_game_blocks_cloud_before_any_auth_or_network(self):
        result = type('Result', (), {'returncode': 0, 'stdout': '"RocketLeague.exe","1234","Console","1","1,000 K"\n'})()
        with patch('subprocess.run', return_value=result), patch.object(cloud, 'request') as network:
            with self.assertRaises(cloud.CloudPaused):
                cloud.access_token()
            with self.assertRaises(cloud.CloudPaused):
                cloud.login_code('a' * 32)
            with self.assertRaises(cloud.CloudPaused):
                cloud.PsyNet('test-token', TEST_ACCOUNT, TEST_PLAYER)
            network.assert_not_called()

    def test_auth_includes_build_key_only_in_http_bootstrap(self):
        with patch.object(cloud, 'require_game_closed'), \
             patch.object(cloud, 'game_build', return_value=('261031.63733.533021', 'PrimeUpdate60_1')), \
             patch.object(cloud, 'build_secret', return_value='a' * 64), \
             patch.object(cloud, 'request', return_value={'Result': {'PerConURLv2': 'wss://ws.rlpp.psynet.gg/ws/gc2', 'PsyToken': 'test-token', 'SessionID': 'test-session'}}) as request, \
             patch('websocket.create_connection') as socket:
            rpc = cloud.PsyNet('test-epic-token', TEST_ACCOUNT, TEST_PLAYER)
            self.assertEqual(request.call_args.args[2]['PsyBuildSecret'], 'a' * 64)
            self.assertEqual(request.call_args.args[1]['FeatureSet'], 'PrimeUpdate60_1')
            self.assertEqual(request.call_args.args[1]['PlayerName'], TEST_PLAYER)
            self.assertNotIn('PsyBuildSecret', socket.call_args.kwargs['header'])
            rpc.close()

    def test_matching_public_build_key_is_cached_without_network(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(cloud, 'STATE', Path(tmp)), patch('urllib.request.urlopen') as network:
            (Path(tmp) / 'psynet-build.json').write_text(json.dumps({'version': '261031.63733.533021', 'secret': 'b' * 64}))
            self.assertEqual(cloud.build_secret('261031.63733.533021'), 'b' * 64)
            network.assert_not_called()

    def test_build_metadata_comes_from_one_complete_log(self):
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp)
            logs = game / 'Logs'
            logs.mkdir()
            (logs / 'Launch-backup.log').write_text('Log: GPsyonixBuildID 261031.63733.533021\nFeatureSet=PrimeUpdate60_1\n')
            (logs / 'Launch.log').write_text('Log: GPsyonixBuildID 260727.84176.523543\n')
            with patch.object(cloud, 'game_directory', return_value=game):
                self.assertEqual(cloud.game_build(), ('261031.63733.533021', 'PrimeUpdate60_1'))
                self.assertEqual(cloud.build_id(cloud.game_build()[0]), '-242096153')
                (logs / 'Launch-backup.log').write_text('FeatureSet=PrimeUpdate59_1\n')
                with self.assertRaises(cloud.CloudError):
                    cloud.game_build()

    def test_policy_error_explains_recovery_without_submitting_continuation(self):
        payload = json.dumps({'errorCode': 'errors.com.epicgames.oauth.corrective_action_required', 'metadata': {'correctiveAction': 'PRIVACY_POLICY_ACCEPTANCE', 'continuation': 'private-continuation'}})
        with patch.object(cloud, 'require_game_closed'), patch.object(cloud, 'request') as request:
            with self.assertRaisesRegex(cloud.CloudError, 'Epic Games Store') as error:
                cloud.login_code(payload)
            self.assertNotIn('private-continuation', str(error.exception))
            request.assert_not_called()

    def test_login_code_discovers_account_and_reset_session_clears(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(cloud, 'STATE', Path(tmp)), \
             patch.object(collector, 'STATE', Path(tmp)), \
             patch.object(cloud, 'require_game_closed'):
            responses = [
                {'account_id': TEST_ACCOUNT, 'displayName': TEST_PLAYER, 'access_token': 'egs-tok'},
                {'code': 'ex-code'},
                {'account_id': TEST_ACCOUNT, 'access_token': 'eos-acc', 'refresh_token': 'eos-ref', 'expires_at': '2099-01-01T00:00:00Z'},
            ]
            with patch.object(cloud, 'request', side_effect=responses):
                info = cloud.login_code('a' * 32)
            self.assertEqual(info, {'account_id': TEST_ACCOUNT, 'display_name': TEST_PLAYER})
            self.assertEqual(collector.load_config()['display_name'], TEST_PLAYER)
            token, acc, name = cloud.access_token()
            self.assertEqual((token, acc, name), ('eos-acc', TEST_ACCOUNT, TEST_PLAYER))
            cloud.reset_session()
            self.assertEqual(collector.load_config(), {})
            self.assertFalse((Path(tmp) / 'epic-login.bin').exists())

    def test_history_preserves_scoreboards_and_excludes_credentials(self):
        result = cloud.normalize(history(), TEST_ACCOUNT)
        self.assertEqual(result[0]['own']['goals'], 3)
        self.assertEqual(result[0]['result'], 'Win')
        self.assertEqual(result[0]['roster'][1]['name'], 'BoostBuddy')
        for secret in [TEST_ACCOUNT, 'PlayerID', 'ReplayUrl', 'private.example', 'token=']:
            self.assertNotIn(secret, json.dumps(result))
        stranger = history()
        stranger[0]['Match']['Players'].pop(0)
        self.assertEqual(cloud.normalize(stranger, TEST_ACCOUNT), [])
        invalid = history()
        invalid[0]['Match']['Players'][0]['Goals'] = -1
        with self.assertRaises(cloud.CloudError):
            cloud.normalize(invalid, TEST_ACCOUNT)
        invalid = history()
        invalid[0]['Match']['RecordStartTimestamp'] = 0
        with self.assertRaises(cloud.CloudError):
            cloud.normalize(invalid, TEST_ACCOUNT)

    def test_windows_login_is_encrypted_and_roundtrips(self):
        raw = b'private test refresh token'
        encrypted = cloud.protect(raw)
        self.assertEqual(cloud.protect(encrypted, decrypt=True), raw)

    def test_socket_sends_history_and_reads_matching_response(self):
        class Socket:
            def send(self, message):
                self.message = message

            def recv(self):
                return 'PsyResponseID: PsyNetMessage_X_1\r\n\r\n' + json.dumps({'Result': {'Matches': history()}})

        rpc = cloud.PsyNet.__new__(cloud.PsyNet)
        rpc.counter = 0
        rpc.socket = Socket()
        result = rpc.call('Matches/GetMatchHistory v1', {'PlayerID': 'Epic|' + TEST_ACCOUNT + '|0'})
        self.assertEqual(len(result['Matches']), 1)
        self.assertIn('PsyService: Matches/GetMatchHistory v1', rpc.socket.message)
        self.assertIn('PsySig: ', rpc.socket.message)
        with self.assertRaises(cloud.CloudError):
            rpc.call('Skills/GetPlayersSkills v1', {})

    def test_sync_retains_last_success_on_failure_and_throttles(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(cloud, 'STATE', Path(tmp)):
            old = {'account_id': TEST_ACCOUNT, 'matches': cloud.normalize(history(), TEST_ACCOUNT), 'synced': '2026-11-15T20:00:00+00:00', 'attempt_epoch': 0}
            (Path(tmp) / 'cloud.json').write_text(json.dumps(old))
            with patch.object(cloud, 'access_token', side_effect=cloud.CloudError('Sign in required')) as auth:
                result = cloud.sync(force=True)
                self.assertEqual(result['matches'], old['matches'])
                self.assertEqual(result['synced'], old['synced'])
                self.assertEqual(result['status'], 'sign_in')
                cloud.sync()
                auth.assert_called_once()

    def test_rolling_import_archives_same_account_and_resets_for_other_account(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(cloud, 'STATE', Path(tmp)):
            old = cloud.normalize(history(), TEST_ACCOUNT)[0]
            old['id'] = 'B' * 32
            (Path(tmp) / 'cloud.json').write_text(json.dumps({'account_id': TEST_ACCOUNT, 'matches': [old]}))
            entries = history()

            class RPC:
                def __init__(self, token, account_id, player_name):
                    pass

                def call(self, service, params):
                    return {'Matches': entries}

                def close(self):
                    pass

            with patch.object(cloud, 'access_token', return_value=('test', TEST_ACCOUNT, TEST_PLAYER)), patch.object(cloud, 'PsyNet', RPC):
                first = cloud.sync(force=True)
                self.assertEqual(len(first['matches']), 2)
                self.assertEqual(first['history']['returned'], 1)
                self.assertEqual(first['history']['added'], 1)
                entries[0]['Match']['Players'][0]['Score'] = 620
                second = cloud.sync(force=True)
                self.assertEqual(second['history']['added'], 0)
                self.assertEqual(len(second['matches']), 2)
                self.assertEqual(next(m for m in second['matches'] if m['id'] == 'A' * 32)['own']['score'], 620)
                self.assertNotIn('ReplayUrl', json.dumps(first))

    def test_cloud_import_is_merged_and_excludes_player_ids(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / 'config.json').write_text(json.dumps({'account_id': TEST_ACCOUNT, 'display_name': TEST_PLAYER}))
            match = cloud.normalize(history(), TEST_ACCOUNT)[0]
            (folder / 'cloud.json').write_text(json.dumps(dict(
                account_id=TEST_ACCOUNT, matches=[match], status='connected', synced='2026-11-15T22:00:00+00:00',
            )))
            with patch.object(collector, 'STATE', folder), patch.object(collector, 'game_directory', return_value=folder / 'game'):
                result = collector.collect()
                self.assertTrue(result['profile']['configured'])
                self.assertEqual(result['profile']['name'], TEST_PLAYER)
                self.assertEqual(result['cloud']['status'], 'connected')
                self.assertTrue(any(m['id'] == 'A' * 32 for m in result['matches']))
                self.assertNotIn('ranks', result)
                self.assertNotIn('career', result)
                self.assertNotIn(TEST_ACCOUNT, json.dumps(result))
                self.assertEqual(collector.collect()['matches'], result['matches'])


if __name__ == '__main__':
    unittest.main()
