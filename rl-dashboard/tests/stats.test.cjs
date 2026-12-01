const assert = require('node:assert/strict');
const fs = require('node:fs');
const {aggregate, filter, validate, recentTeammates, sharedMatches, comparison, advancedComparison} = require('../dashboard/dist/stats.js');

const template = validate(JSON.parse(fs.readFileSync('dashboard/dist/data.json', 'utf8')));
assert.equal(template.profile.configured, false);
assert.equal(template.profile.name, '');
assert.equal(template.matches.length, 0);

const makeMatch = (id, date, result, scores, ownStats, partnerStats, {kind = 'Ranked', mode = '2v2', playlist = 11, arena = 'DFH Stadium', opponentTeam = false} = {}) => {
  const own = {name: 'PlayerOne', team: 0, ...ownStats};
  const roster = [own];
  if (partnerStats) {
    roster.push({team: opponentTeam ? 1 : 0, ...partnerStats});
  }
  return {
    id, date, arena, mode, playlist, kind, result, scores, team: 0, own, roster, goals: [], duration: 300, source: 'Cloud match history', title: mode,
  };
};

const bundle = validate({
  schema: 1,
  generated: '2026-11-15T20:00:00Z',
  profile: {name: 'PlayerOne', platform: 'Epic Games', key: 'player', configured: true},
  matches: [
    makeMatch('m1', '2026-11-15T18:00:00.000Z', 'Win', [4, 2], {score: 500, goals: 2, assists: 1, saves: 2, shots: 5}, {name: 'Alex', score: 420, goals: 2, assists: 2, saves: 1, shots: 4}),
    makeMatch('m2', '2026-11-14T18:00:00.000Z', 'Loss', [2, 3], {score: 300, goals: 1, assists: 1, saves: 1, shots: 3}, {name: 'Sam', score: 260, goals: 1, assists: 0, saves: 2, shots: 3}),
    makeMatch('m3', '2026-11-10T18:00:00.000Z', 'Win', [3, 1], {score: 400, goals: 2, assists: 0, saves: 1, shots: 4}, {name: 'Sam', score: 350, goals: 1, assists: 1, saves: 1, shots: 2}),
    makeMatch('m4', '2026-11-08T18:00:00.000Z', 'Win', [3, 2], {score: 450, goals: 2, assists: 0, saves: 2, shots: 4}, {name: 'Rival', score: 310, goals: 2, assists: 0, saves: 1, shots: 3}, {opponentTeam: true}),
    makeMatch('m5', '2026-11-01T18:00:00.000Z', 'Loss', [1, 4], {score: 210, goals: 1, assists: 0, saves: 0, shots: 2}, null, {kind: 'Private', mode: '1v1', playlist: 0}),
  ],
});

const mates = recentTeammates(bundle);
assert.deepEqual(mates.map(m => m.name), ['Alex', 'Sam']);
assert.equal(mates[0].games, 1);
assert.equal(mates[0].winrate, 100);
assert.equal(mates[1].games, 2);
assert.equal(mates[1].winrate, 50);

const alexShared = sharedMatches(bundle, 'Alex');
assert.equal(alexShared.length, 1);
assert.equal(alexShared[0].b.own.name, 'Alex');

const samShared = sharedMatches(bundle, 'Sam');
assert.equal(samShared.length, 2);

const a = aggregate(filter(bundle.matches, 'Ranked', 'all'));
assert.equal(a.n, 4);
assert.equal(a.wins, 3);
assert.equal(a.totalGoals, 7);
assert.equal(a.totalShots, 16);
assert.equal(a.totalSaves, 6);
assert.equal(a.winrate, 75);
assert.equal(aggregate([]).shooting, null);
assert.equal(aggregate([]).winrate, null);
assert.equal(filter(bundle.matches, 'Private', 'all').length, 1);
assert.equal(filter(bundle.matches, 'Ranked', '7', Date.parse('2028-01-01')).length, 0);

const bad = structuredClone(bundle);
bad.matches[0].own.shots = -1;
assert.throws(() => validate(bad), /invalid player/);
assert.throws(() => validate({schema: 999}), /snapshot/);

const now = new Date(2026, 10, 15, 21).getTime();
const todayGame = {...bundle.matches[0], date: new Date(2026, 10, 15, 9).toISOString()};
const yesterday = {...todayGame, date: new Date(2026, 10, 14, 23).toISOString()};
assert.deepEqual(filter([todayGame, yesterday], 'all', 'today', now), [todayGame]);

const pair = (as, bs, ag, bg, result, scores, opponents = false) => {
  const aSide = {...todayGame, result, scores, team: 0, own: {name: 'PlayerOne', team: 0, score: as, goals: ag, assists: 0, saves: 1, shots: 4}};
  const bSide = {...aSide, team: opponents ? 1 : 0, result: opponents ? ({Win: 'Loss', Loss: 'Win'}[result]) : result, own: {name: 'Alex', team: opponents ? 1 : 0, score: bs, goals: bg, assists: 1, saves: 0, shots: 2}};
  return {a: aSide, b: bSide};
};
const fixture = [pair(100, 200, 1, 0, 'Win', [4, 3]), pair(300, 300, 0, 0, 'Loss', [1, 4]), pair(500, 100, 2, 1, 'Win', [3, 2], true)];
const before = JSON.stringify(fixture), report = comparison(fixture);
assert.deepEqual(report.a.distribution, {min: 100, q1: 200, median: 300, q3: 400, max: 500});
assert.equal(report.a.scoreLeads, 1);
assert.equal(report.b.scoreLeads, 1);
assert.equal(report.ties, 1);
assert.equal(report.duo.n, 2);
assert.equal(report.duo.wins, 1);
assert.equal(report.duo.losses, 1);
assert.equal(report.close.n, 1);
assert.equal(report.close.wins, 1);
assert.equal(report.a.winsStats.score, 300);
assert.equal(report.b.winsStats.score, 200);
assert.deepEqual(report.headToHead, {a: 1, b: 0});
assert.equal(report.a.zeroGoals, 1);
assert.equal(report.b.zeroGoals, 2);
assert.equal(report.a.below300, 1);
assert.equal(report.b.below300, 2);
assert.equal(JSON.stringify(fixture), before);
assert.equal(comparison([]).a.distribution.median, null);
assert.equal(comparison([]).duo.winrate, null);
assert.deepEqual(comparison([fixture[0]]).a.distribution, {min: 100, q1: 100, median: 100, q3: 100, max: 100});

const advanced = advancedComparison(fixture);
assert.equal(advanced.n, 2);
assert.deepEqual(advanced.threat.map(g => g.n), [0, 1, 1]);
assert.deepEqual(advanced.balance.map(g => g.n), [2, 0]);
assert.equal(advanced.quiet[0].n, 1);
assert.equal(advanced.quiet[0].a.score, 100);
assert.equal(advanced.peak[0].share, 100);
assert.equal(advanced.correlation, null);
assert.equal(advancedComparison([]).finishing[0].expected, null);
assert.equal(advancedComparison([fixture[2]]).n, 0);

const timed = [100, 200, 300, 400].map((v, i) => {
  const p = pair(v, v * 2, i % 2, 1, i === 0 ? 'Loss' : 'Win', [3, 2]);
  p.a.date = p.b.date = new Date(Date.UTC(2026, 10, 15, 12) + i * 600000).toISOString();
  p.a.playlist = p.b.playlist = 11;
  return p;
});
const original = JSON.stringify(timed), lab = advancedComparison(timed.slice().reverse());
assert.equal(lab.sessions, 1);
assert.equal(lab.rebounds.n, 1);
assert.equal(lab.rebounds.a.score, 200);
assert.equal(lab.warm.a.score, 150);
assert.equal(lab.settled.a.score, 350);
assert.equal(lab.correlation, 1);
assert(Math.abs(lab.finishing[0].surplus + lab.finishing[1].surplus) < 1e-12);
assert.equal(lab.cover[0][0].a.saves, null);
assert.equal(lab.cover[0][1].a.saves, 1);
assert.equal(JSON.stringify(timed), original);

const dated = (month, day, hour = 12) => ({...todayGame, date: new Date(2026, month - 1, day, hour).toISOString()});
const calendar = [dated(11, 15), dated(11, 14), dated(11, 9), dated(11, 8), dated(11, 1), dated(10, 31)];
assert.equal(filter(calendar, 'all', 'today', now).length, 1);
assert.equal(filter(calendar, 'all', 'yesterday', now).length, 1);
assert.equal(filter(calendar, 'all', 'week', now).length, 3);
assert.equal(filter(calendar, 'all', 'month', now).length, 5);
assert.equal(filter(calendar, 'all', 'custom', now, {from: '2026-11-14', to: '2026-11-15'}).length, 2);
assert.equal(filter(calendar, 'all', 'custom', now, {to: '2026-11-14'}).length, 5);
assert.equal(filter(calendar, 'all', 'custom', now, {from: '2026-11-15', to: '2026-11-14'}).length, 0);
assert.equal(filter(calendar, 'all', 'custom', now, {from: '2026-02-31'}).length, 0);

console.log('All generalized stats, teammate discovery, and timeline checks passed.');
