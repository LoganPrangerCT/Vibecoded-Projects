(function(root) {
  'use strict';
  const sum = (xs, get) => xs.reduce((n, x) => n + (Number(get(x)) || 0), 0);
  const ratio = (a, b) => b ? a / b : null;

  function aggregate(matches) {
    const n = matches.length, wins = matches.filter(m => m.result === 'Win').length;
    const losses = matches.filter(m => m.result === 'Loss').length;
    const own = k => sum(matches, m => m.own[k]);
    const teamGoals = sum(matches, m => m.scores[m.team]);
    return {
      n,
      wins,
      losses,
      draws: matches.filter(m => m.result === 'Draw').length,
      winrate: ratio(wins * 100, wins + losses),
      score: ratio(own('score'), n),
      goals: ratio(own('goals'), n),
      assists: ratio(own('assists'), n),
      saves: ratio(own('saves'), n),
      shots: ratio(own('shots'), n),
      shooting: ratio(own('goals') * 100, own('shots')),
      involvement: ratio((own('goals') + own('assists')) * 100, teamGoals),
      totalGoals: own('goals'),
      totalShots: own('shots'),
      totalSaves: own('saves'),
      teamGoals,
      differential: ratio(sum(matches, m => m.scores[m.team] - m.scores[1 - m.team]), n),
    };
  }

  function filter(matches, scope, days, now = Date.now(), range = {}) {
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    let from = -Infinity, to = Infinity;
    const parseDay = value => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return NaN;
      const d = new Date(value + 'T00:00:00');
      return d.getFullYear() === Number(value.slice(0, 4)) &&
        d.getMonth() + 1 === Number(value.slice(5, 7)) &&
        d.getDate() === Number(value.slice(8)) ? d.getTime() : NaN;
    };
    if (days === 'today') {
      from = midnight.getTime();
      to = now + 1;
    } else if (days === 'yesterday') {
      to = midnight.getTime();
      midnight.setDate(midnight.getDate() - 1);
      from = midnight.getTime();
    } else if (days === 'week') {
      midnight.setDate(midnight.getDate() - (midnight.getDay() + 6) % 7);
      from = midnight.getTime();
      to = now + 1;
    } else if (days === 'month') {
      midnight.setDate(1);
      from = midnight.getTime();
      to = now + 1;
    } else if (days === 'custom') {
      from = range.from ? parseDay(range.from) : -Infinity;
      if (range.to) {
        const end = new Date(parseDay(range.to));
        end.setDate(end.getDate() + 1);
        to = end.getTime();
      }
      if (Number.isNaN(from) || Number.isNaN(to) || from >= to) return [];
    } else if (days !== 'all') {
      if (!Number.isFinite(Number(days)) || Number(days) <= 0) return [];
      from = now - Number(days) * 86400000;
      to = now + 1;
    }
    return matches.filter(m =>
      (scope === 'all' || m.kind === scope) &&
      (days === 'all' || (m.date && Date.parse(m.date) >= from && Date.parse(m.date) < to))
    );
  }

  function validate(d) {
    if (!d || d.schema !== 1 || !d.profile || typeof d.profile.name !== 'string' || !Array.isArray(d.matches) || d.matches.length > 100000) {
      throw new Error('Choose a valid Rocket League dashboard snapshot (schema 1).');
    }
    for (const m of d.matches) {
      if (!m || typeof m.id !== 'string' || m.id.length > 200 || typeof m.arena !== 'string' || typeof m.mode !== 'string' || typeof m.kind !== 'string' || typeof m.source !== 'string' || (m.date !== null && !Number.isFinite(Date.parse(m.date))) || ![0, 1].includes(m.team) || !Array.isArray(m.scores) || m.scores.length !== 2 || !m.scores.every(v => Number.isFinite(v) && v >= 0) || !m.own || !Array.isArray(m.roster) || !Array.isArray(m.goals) || !['Win', 'Loss', 'Draw', 'Unknown'].includes(m.result)) {
        throw new Error('The snapshot contains an invalid match.');
      }
      for (const p of [m.own, ...m.roster]) {
        if (!p || typeof p.name !== 'string' || ![0, 1].includes(p.team) || !['score', 'goals', 'assists', 'saves', 'shots'].every(k => Number.isFinite(p[k]) && p[k] >= 0)) {
          throw new Error('The snapshot contains invalid player statistics.');
        }
      }
    }
    if (d.additional_profiles !== undefined) {
      if (!Array.isArray(d.additional_profiles) || d.additional_profiles.length > 20) {
        throw new Error('Invalid additional player profiles.');
      }
      for (const p of d.additional_profiles) {
        if (!p || p.additional_profiles !== undefined) throw new Error('Nested player profiles are not supported.');
        validate(p);
      }
    }
    if (d.activity !== undefined && (!Array.isArray(d.activity) || d.activity.length > 100000 || !d.activity.every(m => m && typeof m.id === 'string' && typeof m.arena === 'string' && Number.isFinite(Date.parse(m.date))))) {
      throw Error('Invalid activity history.');
    }
    if (d.reported_ranks !== undefined && (!Array.isArray(d.reported_ranks) || !d.reported_ranks.every(r => r && typeof r.playlist === 'number' && typeof r.rank === 'string' && Number.isFinite(Date.parse(r.date))))) {
      throw Error('Invalid reported ranks.');
    }
    return d;
  }

  function recentTeammates(bundle, scope = 'all', days = 'all', now = Date.now(), range = {}) {
    const selfName = bundle.profile?.name || '';
    const filteredIds = new Set(filter(bundle.matches, scope, days, now, range).map(m => m.id));
    const ordered = bundle.matches.slice().sort((a, b) => Date.parse(b.date || 0) - Date.parse(a.date || 0));
    const map = new Map();
    for (const m of ordered) {
      const seenInMatch = new Set();
      for (const p of m.roster || []) {
        if (!p.name || p.name === selfName || p.team !== m.team || seenInMatch.has(p.name)) continue;
        seenInMatch.add(p.name);
        let entry = map.get(p.name);
        if (!entry) {
          entry = {name: p.name, games: 0, wins: 0, losses: 0, draws: 0, lastDate: m.date || null, filteredGames: 0};
          map.set(p.name, entry);
        }
        entry.games++;
        if (m.result === 'Win') entry.wins++;
        else if (m.result === 'Loss') entry.losses++;
        else if (m.result === 'Draw') entry.draws++;
        if (filteredIds.has(m.id)) entry.filteredGames++;
        if (!entry.lastDate || (m.date && Date.parse(m.date) > Date.parse(entry.lastDate))) {
          entry.lastDate = m.date;
        }
      }
    }
    return [...map.values()]
      .map(t => ({...t, winrate: ratio(t.wins * 100, t.wins + t.losses)}))
      .sort((a, b) => Date.parse(b.lastDate || 0) - Date.parse(a.lastDate || 0) || b.games - a.games || a.name.localeCompare(b.name));
  }

  function sharedMatches(bundle, partnerName, scope = 'all', days = 'all', relation = 'all', now = Date.now(), range = {}) {
    const selfName = bundle.profile?.name || '';
    const target = partnerName || recentTeammates(bundle)[0]?.name || bundle.additional_profiles?.[0]?.profile?.name;
    if (!target) return [];
    return filter(bundle.matches, scope, days, now, range).flatMap(m => {
      const partner = m.roster.find(p => p.name === target && p.name !== selfName);
      if (!partner || (relation === 'together' && partner.team !== m.team) || (relation === 'against' && partner.team === m.team)) return [];
      const other = {...m, own: partner, team: partner.team, result: partner.team === m.team ? m.result : ({Win: 'Loss', Loss: 'Win'}[m.result] || m.result)};
      return [{a: m, b: other}];
    });
  }

  function comparison(pairs) {
    const distribution = xs => {
      const sorted = xs.slice().sort((a, b) => a - b);
      const q = p => {
        if (!sorted.length) return null;
        const i = (sorted.length - 1) * p, lo = Math.floor(i);
        return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
      };
      return {min: q(0), q1: q(.25), median: q(.5), q3: q(.75), max: q(1)};
    };
    const player = side => {
      const ms = pairs.map(p => p[side]), scores = ms.map(m => m.own.score), a = aggregate(ms);
      return {
        ...a,
        totalAssists: sum(ms, m => m.own.assists),
        distribution: distribution(scores),
        below300: scores.filter(s => s < 300).length,
        scoreLeads: pairs.filter(p => p[side].own.score > p[side === 'a' ? 'b' : 'a'].own.score).length,
        zeroGoals: ms.filter(m => m.own.goals === 0).length,
        best: ms.reduce((best, m) => !best || m.own.score > best.own.score ? m : best, null),
        winsStats: aggregate(ms.filter(m => m.result === 'Win')),
        lossesStats: aggregate(ms.filter(m => m.result === 'Loss')),
      };
    };
    const together = pairs.filter(p => p.a.team === p.b.team), against = pairs.filter(p => p.a.team !== p.b.team);
    const close = together.filter(p => Math.abs(p.a.scores[0] - p.a.scores[1]) === 1), duo = aggregate(together.map(p => p.a));
    let longest = 0, run = 0;
    for (const p of together.slice().reverse()) {
      run = p.a.result === 'Win' ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    return {
      n: pairs.length,
      a: player('a'),
      b: player('b'),
      duo,
      close: aggregate(close.map(p => p.a)),
      longest,
      together: together.length,
      against: against.length,
      ties: pairs.filter(p => p.a.own.score === p.b.own.score).length,
      headToHead: {a: against.filter(p => p.a.result === 'Win').length, b: against.filter(p => p.b.result === 'Win').length},
    };
  }

  function advancedComparison(pairs) {
    const games = pairs.filter(p => p.a.team === p.b.team), base = comparison(games);
    const group = ps => ({n: ps.length, games: ps.map(p => ({id: p.a.id, result: p.a.result})), a: aggregate(ps.map(p => p.a)), b: aggregate(ps.map(p => p.b))});
    const quiet = ['a', 'b'].map((side, i) => group(games.filter(p => p[i ? 'a' : 'b'].own.score < base[i ? 'a' : 'b'].distribution.median)));
    const threat = [2, 1, 0].map(n => group(games.filter(p => Number(p.a.own.goals > 0) + Number(p.b.own.goals > 0) === n)));
    const balance = [true, false].map(balanced => group(games.filter(p => {
      const total = p.a.own.score + p.b.own.score;
      if (!total) return false;
      const share = p.a.own.score / total;
      return (share >= .3 && share <= .7) === balanced;
    })));
    const dated = games.filter(p => Number.isFinite(Date.parse(p.a.date))).slice().sort((x, y) => Date.parse(x.a.date) - Date.parse(y.a.date));
    const sessions = [];
    for (const p of dated) {
      const last = sessions.at(-1)?.at(-1), gap = last ? Date.parse(p.a.date) - Date.parse(last.a.date) : Infinity;
      if (!last || gap > 3600000 || last.a.playlist !== p.a.playlist) sessions.push([]);
      sessions.at(-1).push(p);
    }
    const rebounds = sessions.flatMap(s => s.filter((p, i) => i > 0 && s[i - 1].a.result === 'Loss'));
    const warm = group(sessions.flatMap(s => s.slice(0, 2))), settled = group(sessions.flatMap(s => s.slice(2)));
    const mean = side => base[side].score;
    const covariance = sum(games, p => (p.a.own.score - mean('a')) * (p.b.own.score - mean('b')));
    const variance = side => sum(games, p => (p[side].own.score - mean(side)) ** 2);
    const correlation = games.length >= 3 ? ratio(covariance, Math.sqrt(variance('a') * variance('b'))) : null;
    const peak = ['a', 'b'].map(side => {
      const k = Math.ceil(games.length * .2), sorted = games.slice().sort((x, y) => y[side].own.goals - x[side].own.goals);
      return {k, share: ratio(sum(sorted.slice(0, k), p => p[side].own.goals) * 100, base[side].totalGoals)};
    });
    const pooled = ratio(base.a.totalGoals + base.b.totalGoals, base.a.totalShots + base.b.totalShots);
    const finishing = ['a', 'b'].map(side => ({
      expected: pooled == null ? null : ratio(base[side].totalShots * pooled, games.length),
      surplus: pooled == null ? null : ratio(base[side].totalGoals - base[side].totalShots * pooled, games.length),
    }));
    const close = [true, false].map(isClose => group(games.filter(p => (Math.abs(p.a.scores[0] - p.a.scores[1]) === 1) === isClose)));
    const cover = ['a', 'b'].map((side, i) => [false, true].map(scored => group(games.filter(p => (p[i ? 'a' : 'b'].own.goals > 0) === scored))));
    return {
      n: games.length,
      base,
      quiet,
      threat,
      balance,
      rebounds: group(rebounds),
      warm,
      settled,
      sessions: sessions.length,
      correlation,
      points: games.map(p => ({x: p.a.own.score, y: p.b.own.score, id: p.a.id})),
      peak,
      finishing,
      pooled,
      close,
      cover,
    };
  }

  const api = {aggregate, filter, validate, recentTeammates, sharedMatches, comparison, advancedComparison};
  if (typeof module !== 'undefined') module.exports = api;
  root.RocketStats = api;
})(typeof window !== 'undefined' ? window : globalThis);
