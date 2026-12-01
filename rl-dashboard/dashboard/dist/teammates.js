/* Same matches, two perspectives. Scoreboard comparisons, not inferred positioning. */
'use strict';
const teammateState = {metric: 'score', smooth: false, pairs: [], view: 'summary', partner: ''};
try {
  const savedPartner = localStorage.getItem('rl-studio-teammate');
  if (savedPartner) teammateState.partner = savedPartner;
} catch {}

const partnerColors = ['#70c8ff', '#ffb078'];

function rlIcon(name) {
  const paths = {
    overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    teammate: 'M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4',
    compare: 'M4 18V9m5 9V5m5 13v-7m5 7V2',
    matches: 'M8 5h12M8 12h12M8 19h12M3 5h.01M3 12h.01M3 19h.01',
    analytics: 'M4 20V4m0 16h17M7 15l4-5 4 3 6-8',
    maps: 'M3 5h18v14H3z M12 5v14 M3 9h4v6H3m18-6h-4v6h4',
    live: 'M3 12h4l3-8 4 16 3-8h4',
    goal: 'M4 5h16v15H4z M8 9h8v11M2 20h20',
    saves: 'm12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6z M8 12l3 3 5-6',
    shots: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5m-5 0 9-9m-5 0h5v5',
    wins: 'M7 3h10v6a5 5 0 0 1-10 0z M7 5H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4M12 14v6m-4 1h8',
    spark: 'm12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3z',
    arrow: 'M5 12h14m-5-5 5 5-5 5',
    refresh: 'M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-2l2 3M4 16l2 3a7 7 0 0 0 12-2',
    info: 'M12 11v6m0-10h.01 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  };
  return `<svg class="rl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.spark}"/></svg>`;
}

function monogram(name) {
  const clean = String(name || 'RL').trim();
  const parts = clean.split(/[\s_-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'RL';
}

function playerCrest(name) {
  const letters = esc(monogram(name));
  return `<svg class="player-crest" viewBox="0 0 80 80" aria-hidden="true"><path d="M40 3 72 16v30L40 76 8 46V16Z" fill="currentColor" fill-opacity=".07" stroke="currentColor" stroke-opacity=".38"/><path d="m19 15 21-8 21 8M19 53l21 19 21-19" fill="none" stroke="currentColor" stroke-opacity=".45"/><text x="40" y="49" text-anchor="middle" fill="currentColor" font-family="Barlow Condensed,sans-serif" font-weight="700" font-size="${letters.length > 1 ? 26 : 30}" letter-spacing="1">${letters}</text></svg>`;
}

function visualRing(value, label, color = '#70c8ff', sub = '') {
  const c = 2 * Math.PI * 46, clamp = Math.max(0, Math.min(100, value ?? 0));
  return `<div class="visual-ring" style="--ring:${color}"><svg viewBox="0 0 112 112" aria-hidden="true"><circle cx="56" cy="56" r="46" fill="none" stroke="#ffffff09" stroke-width="5"/><circle cx="56" cy="56" r="46" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${clamp / 100 * c} ${c}" transform="rotate(-90 56 56)"/></svg><b>${value == null ? '—' : num(value, 1) + '<small>%</small>'}</b></div><div class="visual-ring-label"><strong>${label}</strong><span>${sub}</span></div>`;
}

function activeTeammateList() {
  return RocketStats.recentTeammates(bundle, scope, days, Date.now(), dateRange);
}

function resolvePartner(list) {
  if (!list.length) {
    teammateState.partner = '';
    return '';
  }
  if (!teammateState.partner || !list.some(t => t.name === teammateState.partner)) {
    teammateState.partner = list[0].name;
  }
  try { localStorage.setItem('rl-studio-teammate', teammateState.partner); } catch {}
  return teammateState.partner;
}

function renderDuoHeading(list, partnerName) {
  const youName = bundle.profile?.name || 'You';
  const chips = list.slice(0, 8).map(t =>
    `<button type="button" class="teammate-chip${t.name === partnerName ? ' active' : ''}" data-partner="${esc(t.name)}" aria-pressed="${t.name === partnerName}"><span>${esc(t.name)}</span><small>${t.games}G${t.winrate != null ? ' · ' + Math.round(t.winrate) + '%' : ''}</small></button>`
  ).join('');
  const options = list.map(t =>
    `<option value="${esc(t.name)}">${esc(t.name)} · ${t.games} ${t.games === 1 ? 'game' : 'games'} (${t.wins}W–${t.losses}L${t.winrate != null ? ' · ' + Math.round(t.winrate) + '% WR' : ''})</option>`
  ).join('');
  $('#duoHeading').innerHTML = `
    <div class="duo-head-row">
      <div>
        <span class="eyebrow">TEAMMATE SYNERGY / PERFORMANCE STUDIO</span>
        <h1>How do I do with <span class="rv-partner">${esc(partnerName || 'a teammate')}</span><span class="title-dot">?</span></h1>
      </div>
      ${partnerName ? `<div class="rv-title-marks"><span class="rv-you">${playerCrest(youName)}</span><span class="rv-partner">${playerCrest(partnerName)}</span></div>` : ''}
    </div>
    ${list.length ? `
    <div class="teammate-bar">
      <label class="teammate-select-wrap">
        <span>Recent teammate</span>
        <select id="teammateSelect" aria-label="Choose a recent teammate">${options}</select>
      </label>
      <div class="teammate-chips" role="group" aria-label="Quick select recent teammates">${chips}</div>
    </div>` : ''}`;
  const sel = $('#teammateSelect');
  if (sel && partnerName) {
    sel.value = partnerName;
    sel.onchange = e => {
      teammateState.partner = e.target.value;
      try { localStorage.setItem('rl-studio-teammate', teammateState.partner); } catch {}
      renderTeammates();
    };
  }
  $('#duoHeading').onclick = e => {
    const chip = e.target.closest('[data-partner]');
    if (!chip) return;
    teammateState.partner = chip.dataset.partner;
    try { localStorage.setItem('rl-studio-teammate', teammateState.partner); } catch {}
    renderTeammates();
  };
}

const partnerLegend = (youName, partnerName) =>
  `<div class="rv-legend"><span class="rv-you">● ${esc(youName)}</span><span class="rv-partner">● ${esc(partnerName)}</span></div>`;

function rivalryHeading(kicker, title, extra = '') {
  return `<div class="rv-card-head"><div><span class="rv-kicker">${kicker}</span><h2>${title}</h2></div>${extra}</div>`;
}

function noTeammatesEmpty() {
  return '<div class="rv-empty"><span>NO TEAMMATES RECORDED YET</span><h2>Play a team match to unlock teammate insights.</h2><p>Once your cloud history, saved replays, or live capture includes 2v2, 3v3, or 4v4 matches, every teammate you have played with recently will appear here.</p></div>';
}

function rivalryEmpty(partnerName) {
  return `<div class="rv-empty"><span>NO SHARED SCOREBOARDS IN THIS FILTER</span><h2>No games with ${esc(partnerName)} in this selection.</h2><p>Try expanding the period or switching matchup filters.</p><button class="button" data-compare-archive>Show all games with ${esc(partnerName)}</button></div>`;
}

function renderTeammates() {
  const list = activeTeammateList();
  const partnerName = resolvePartner(list);
  renderDuoHeading(list, partnerName);

  const root = $('#rivalryReport');
  if (!list.length || !partnerName) {
    root.innerHTML = noTeammatesEmpty();
    return;
  }

  const youName = bundle.profile?.name || 'You';
  const names = [youName, partnerName];
  let pairs = RocketStats.sharedMatches(bundle, partnerName, scope, days, $('#relation').value, Date.now(), dateRange);
  const limit = Number($('#compareLimit').value);
  if (limit) pairs = pairs.slice(0, limit);
  teammateState.pairs = pairs;

  const logOpen = root.querySelector('.rv-game-log')?.open;
  root.onclick = e => {
    const view = e.target.closest('[data-rv-view]');
    if (view) { teammateState.view = view.dataset.rvView; renderTeammates(); return; }
    if (e.target.closest('[data-compare-archive]')) {
      scope = 'all'; days = 'all'; $('#relation').value = 'all'; $('#compareLimit').value = '0'; $('#period').value = 'all';
      $$('[data-scope]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scope === 'all')));
      renderView();
      return;
    }
    if (e.target.closest('[data-rolling]')) { teammateState.smooth = !teammateState.smooth; renderRivalryTrend(names); }
  };
  root.onchange = e => {
    if (e.target.id === 'rivalryMetric') { teammateState.metric = e.target.value; renderRivalryTrend(names); }
  };

  if (!pairs.length) {
    root.innerHTML = rivalryEmpty(partnerName);
    return;
  }

  const report = RocketStats.comparison(pairs), {a, b, duo} = report;

  const playerCard = (name, key, p) =>
    `<article class="rv-player rv-${key}"><div class="rv-player-top"><span class="rv-monogram">${playerCrest(name)}</span><span><small>${key === 'you' ? 'PLAYER 01 / YOU' : 'TEAMMATE'}</small><h2>${esc(name)}</h2></span></div><div class="rv-player-number">${num(p.score)}<span>AVG MATCH SCORE</span></div><div class="rv-player-mini"><div><b>${num(p.totalGoals)}</b><span>GOALS</span></div><div><b>${num(p.totalAssists)}</b><span>ASSISTS</span></div><div><b>${num(p.totalSaves)}</b><span>SAVES</span></div></div></article>`;

  const center = report.together
    ? `<small>DUO RECORD</small><strong>${duo.wins}<i>–</i>${duo.losses}</strong><span class="rv-win-pill">${pct(duo.winrate)} win rate</span><div class="rv-duo-mini"><span><b>${report.close.wins}–${report.close.losses}</b> one-goal games</span><span><b>${duo.differential > 0 ? '+' : ''}${num(duo.differential, 2)}</b> goals / game</span><span><b>${report.longest} wins</b> best streak</span></div>`
    : `<small>HEAD TO HEAD · WINS</small><strong>${report.headToHead.a}<i>:</i>${report.headToHead.b}</strong><span>${esc(youName)} / ${esc(partnerName)}</span><div class="rv-duo-mini"><span>${report.against} games as opponents</span></div>`;

  const scoringLeader = a.totalGoals >= b.totalGoals ? youName : partnerName;
  const goalHigh = Math.max(a.totalGoals, b.totalGoals), goalLow = Math.min(a.totalGoals, b.totalGoals);
  const scoringShare = goalHigh + goalLow ? goalHigh / (goalHigh + goalLow) * 100 : null;
  const shootingGap = a.shooting == null || b.shooting == null ? null : a.shooting - b.shooting;
  const closest = [
    ['goals', 'Goals', a.totalGoals, b.totalGoals],
    ['assists', 'Assists', a.totalAssists, b.totalAssists],
    ['saves', 'Saves', a.totalSaves, b.totalSaves],
  ].sort((x, y) => Math.abs(x[2] - x[3]) / Math.max(x[2] + x[3], 1) - Math.abs(y[2] - y[3]) / Math.max(y[2] + y[3], 1))[0];
  const insight = (label, headline, body, color) =>
    `<article class="rv-insight" style="--insight-color:${color}"><small>${label}</small><h3>${headline}</h3><p>${body}</p></article>`;

  const startDate = date(pairs.at(-1).a.date, {month: 'short', day: 'numeric', year: 'numeric'});
  const endDate = date(pairs[0].a.date, {month: 'short', day: 'numeric', year: 'numeric'});
  const dateLabel = startDate === endDate ? startDate : startDate + ' — ' + endDate;

  root.innerHTML = `<div class="rv-sample"><span><b>${pairs.length}</b> shared ${pairs.length === 1 ? 'game' : 'games'} · ${report.together} together${report.against ? ' · ' + report.against + ' against' : ''}</span><span>${dateLabel}</span></div>
    <div class="rv-view-switch" role="group" aria-label="Comparison view">${[['summary', 'Overview', 'overview'], ['lab', 'Duo lab / 10', 'analytics'], ['games', 'Match log / ' + pairs.length, 'matches']].map(([key, label, icon]) => `<button data-rv-view="${key}" aria-pressed="${teammateState.view === key}">${rlIcon(icon)}${label}</button>`).join('')}</div>
    <div class="rv-panel" data-rv-panel="summary" ${teammateState.view === 'summary' ? '' : 'hidden'}>
      <div class="rv-versus">${playerCard(youName, 'you', a)}<article class="rv-duo">${center}</article>${playerCard(partnerName, 'partner', b)}</div>
      <div class="rv-insights">${insight('SCORING EDGE', goalHigh === goalLow ? 'Goals are level' : esc(scoringLeader) + ' leads the attack', `${goalHigh}–${goalLow} goals · ${pct(scoringShare)} of your combined goals`, scoringLeader === youName ? partnerColors[0] : partnerColors[1])}${insight('FINISHING GAP', shootingGap == null ? 'No shots recorded' : Math.abs(shootingGap) < .05 ? 'Conversion is level' : esc(shootingGap > 0 ? youName : partnerName) + ' +' + num(Math.abs(shootingGap), 1) + ' pp', `${pct(a.shooting)} vs ${pct(b.shooting)} · pooled goals ÷ shots`, '#c1b5ff')}${insight('CLOSEST CATEGORY', `${closest[2]}–${closest[3]} ${closest[1].toLowerCase()}`, `${num(a[closest[0]], 2)} vs ${num(b[closest[0]], 2)} per game`, '#8be0ba')}</div>
      <div class="rv-main-grid">
        <article class="rv-card rv-trend-card">${rivalryHeading('MATCH TIMELINE', 'Form, side by side', `<div class="rv-chart-controls"><select id="rivalryMetric" aria-label="Comparison trend metric">${['score', 'goals', 'assists', 'saves', 'shots'].map(k => `<option value="${k}" ${teammateState.metric === k ? 'selected' : ''}>${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}</select><button data-rolling class="rv-toggle" aria-pressed="${teammateState.smooth}">3-game average</button></div>`)}<div class="rv-chart-meta">${partnerLegend(youName, partnerName)}<span>Oldest → newest · select a game for its scoreboard</span></div><div id="rivalryTrend"></div><div id="rivalryReadout" class="rv-readout"></div></article>
        <article class="rv-card">${rivalryHeading('SHARE OF THE WORK', 'Who contributes what')}<p class="rv-card-note">Of your combined output in these games.</p>${rivalryShares(a, b, names)}</article>
      </div>
      <div class="rv-even-grid"><article class="rv-card">${rivalryHeading('SAME GAMES. SAME SCALE.', 'Stat for stat')}${rivalryDuel(a, b, names)}</article><article class="rv-card">${rivalryHeading('VOLUME × CONVERSION', 'Making shots count')}${rivalryShooting(a, b, names)}</article></div>
      <div class="rv-even-grid"><article class="rv-card">${rivalryHeading('GAME-BY-GAME EDGE', 'Who outscored whom?', `<span class="rv-score-lead"><b class="rv-you">${a.scoreLeads}</b><i>–</i><b class="rv-partner">${b.scoreLeads}</b></span>`)}<p class="rv-card-note">Higher match score · ${report.ties} tied${pairs.length > 40 ? ' · newest 40 plotted' : ''}</p>${rivalryGap(pairs, names)}${partnerLegend(youName, partnerName)}</article><article class="rv-card">${rivalryHeading('FLOOR & CEILING', 'How repeatable is it?')}${rivalryDistribution(a, b, names)}<div class="rv-distribution-stats"><span>Below 300 points<b><i class="rv-you">${a.below300}/${pairs.length}</i><i class="rv-partner">${b.below300}/${pairs.length}</i></b></span><span>Goalless games<b><i class="rv-you">${a.zeroGoals}/${pairs.length}</i><i class="rv-partner">${b.zeroGoals}/${pairs.length}</i></b></span></div></article></div>
      <div class="rv-even-grid"><article class="rv-card">${rivalryHeading('WHEN THE RESULT CHANGES', 'Wins vs losses')}${rivalryOutcomes(a, b, report, names)}</article><article class="rv-card">${rivalryHeading('WORTH A SECOND LOOK', 'Games to review')}<div class="rv-review-grid">${rivalryReview(a.best, youName + '’s peak', a.best?.own.score + ' points', 'you')}${rivalryReview(b.best, partnerName + '’s peak', b.best?.own.score + ' points', 'partner')}${(() => { const p = pairs.slice().sort((x, y) => Math.abs(y.a.own.score - y.b.own.score) - Math.abs(x.a.own.score - x.b.own.score))[0]; return rivalryReview(p.a, 'Biggest scoring split', num(p.a.own.score) + ' : ' + num(p.b.own.score), 'neutral'); })()}</div></article></div>
    </div>
    <div class="rv-panel" data-rv-panel="lab" ${teammateState.view === 'lab' ? '' : 'hidden'}>${rivalryAdvanced(pairs, names)}</div>
    <div class="rv-panel" data-rv-panel="games" ${teammateState.view === 'games' ? '' : 'hidden'}>
      <details class="rv-card rv-game-log"><summary>All ${pairs.length} shared scoreboards <span>Open any game</span></summary><div class="table-scroll">${rivalryMatchTable(pairs, names)}</div></details>
    </div>
    <details class="rv-methods"><summary>How to read this comparison</summary><p>Every player statistic uses the same ${pairs.length} games. Ranks are current snapshots and ignore period filters. The duo record and one-goal record use teammate games only. Shooting pools goals and shots; credited goals can occasionally exceed recorded shots. Score leads compare match points, not overall skill. Saves do not measure positioning or defensive mistakes. The box shows the middle 50% of scores; the line is the median and whiskers are the full range. No boosts, demos, rotations, or passing connections are inferred from scoreboards.</p><p>Trend smoothing averages up to three games. Period filters use your local time. ${pairs.length < 10 ? 'Small sample: fewer than 10 shared games.' : ''}</p></details>`;

  root.onmouseover = root.onfocusin = e => {
    const hit = e.target.closest('[data-chart-index]');
    if (hit) rivalryReadout(Number(hit.dataset.chartIndex), names);
  };
  if (logOpen || teammateState.view === 'games') root.querySelector('.rv-game-log').open = true;
  root.querySelectorAll('.rv-card-note').forEach(p => {
    const info = document.createElement('details');
    info.className = 'chart-method';
    info.innerHTML = '<summary>' + rlIcon('info') + '<span>Details</span></summary>';
    p.replaceWith(info);
    info.append(p);
  });
  renderRivalryTrend(names);
}

function rivalryShares(a, b, names) {
  return [['Goals', a.totalGoals, b.totalGoals], ['Shots', a.totalShots, b.totalShots], ['Saves', a.totalSaves, b.totalSaves], ['Assists', a.totalAssists, b.totalAssists]].map(([label, x, y]) => {
    const share = x + y ? x / (x + y) * 100 : null;
    return `<div class="rv-share-row"><div><b>${label}</b><span><i class="rv-you">${num(x)}</i> / <i class="rv-partner">${num(y)}</i></span></div><div class="rv-share-bar" role="img" aria-label="${label}: ${esc(names[0])} ${num(x)}, ${esc(names[1])} ${num(y)}"><i style="width:${share ?? 0}%"></i><i style="width:${share == null ? 0 : 100 - share}%"></i></div><div class="rv-share-label"><span>${share == null ? '—' : num(share) + '%'}</span><span>${share == null ? '—' : num(100 - share) + '%'}</span></div></div>`;
  }).join('');
}

function rivalryDuel(a, b, names) {
  return [['Match score', 'score', 0], ['Goals / game', 'goals', 2], ['Assists / game', 'assists', 2], ['Saves / game', 'saves', 2], ['Shots / game', 'shots', 2]].map(([label, k, d]) => {
    const x = a[k], y = b[k], diff = x - y, share = x + y ? x / (x + y) * 100 : 50;
    return `<div class="rv-duel-row"><div class="rv-duel-label"><span>${label}</span><small class="${diff > 0 ? 'rv-you' : diff < 0 ? 'rv-partner' : ''}">${diff === 0 ? 'Even' : esc(diff > 0 ? names[0] : names[1]) + ' +' + num(Math.abs(diff), d)}</small></div><div class="rv-duel-values"><b class="rv-you">${num(x, d)}</b><div class="rv-duel-track"><i style="width:${share}%"></i><i style="width:${100 - share}%"></i></div><b class="rv-partner">${num(y, d)}</b></div></div>`;
  }).join('');
}

function rivalryShooting(a, b, names) {
  const gauge = (p, i) => {
    const percentage = p.shooting, clamped = Math.min(100, percentage || 0), circumference = 2 * Math.PI * 48;
    return `<div class="rv-finisher"><div class="rv-ring"><svg viewBox="0 0 120 120" role="img" aria-label="${esc(names[i])} shooting ${pct(percentage)}"><circle cx="60" cy="60" r="48" fill="none" stroke="#ffffff0c" stroke-width="7"/><circle cx="60" cy="60" r="48" fill="none" stroke="${partnerColors[i]}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${circumference * clamped / 100} ${circumference}" transform="rotate(-90 60 60)"/></svg><b>${pct(percentage)}</b></div><h3 style="color:${partnerColors[i]}">${esc(names[i])}</h3><p><b>${p.totalGoals}</b> goals from <b>${p.totalShots}</b> shots</p><span>${num(p.shots, 2)} shots / game</span></div>`;
  };
  return `<div class="rv-finishing">${gauge(a, 0)}${gauge(b, 1)}</div><div class="rv-finishing-foot"><span>Goal involvement</span><b class="rv-you">${pct(a.involvement)}</b><b class="rv-partner">${pct(b.involvement)}</b></div><p class="rv-card-note">Player goals + assists as a share of their team’s goals.</p>`;
}

function renderRivalryTrend(names) {
  const pairs = teammateState.pairs.slice(0, 40).reverse(), k = teammateState.metric;
  const w = Math.max(320, Math.round($('#rivalryTrend').getBoundingClientRect().width)), h = innerWidth <= 600 ? 230 : 270;
  const l = 46, r = 15, t = 20, b = 34, pw = w - l - r, ph = h - t - b;
  const raw = ['a', 'b'].map(side => pairs.map(p => p[side].own[k]));
  const values = raw.map(xs => xs.map((v, i) => teammateState.smooth ? xs.slice(Math.max(0, i - 2), i + 1).reduce((n, v) => n + v, 0) / Math.min(3, i + 1) : v));
  const high = Math.max(...values.flat(), 1), unit = high > 100 ? 100 : high > 10 ? 5 : 1, max = Math.ceil(high / (unit * 4)) * unit * 4;
  const x = i => l + (pairs.length === 1 ? pw / 2 : i * pw / (pairs.length - 1)), y = v => t + ph - v / max * ph;
  let svg = `<svg class="rv-trend-svg" viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(k)} by game, ${esc(names[0])} and ${esc(names[1])}"><defs>${partnerColors.map((color, i) => `<linearGradient id="rv-fill-${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".16"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient>`).join('')}</defs>`;
  for (let i = 0; i <= 4; i++) {
    const yy = y(max * i / 4);
    svg += `<line class="rv-grid-line" x1="${l}" x2="${w - r}" y1="${yy}" y2="${yy}"/><text x="${l - 12}" y="${yy + 4}" text-anchor="end">${num(max * i / 4)}</text>`;
  }
  values.forEach((xs, j) => {
    const points = xs.map((v, i) => `${x(i)},${y(v)}`).join(' ');
    svg += `<polygon points="${x(0)},${y(0)} ${points} ${x(xs.length - 1)},${y(0)}" fill="url(#rv-fill-${j})"/><polyline points="${points}" fill="none" stroke="${partnerColors[j]}" stroke-width="2.5" stroke-linejoin="round"/>`;
    xs.forEach((v, i) => svg += `<circle cx="${x(i)}" cy="${y(v)}" r="3.2" fill="${partnerColors[j]}" stroke="#121d2b" stroke-width="2"/>`);
  });
  pairs.forEach((p, i) => {
    const step = pw / Math.max(1, pairs.length - 1), xx = x(i), width = Math.min(step, 36);
    svg += `<g class="rv-game-target"><line class="rv-crosshair" x1="${xx}" x2="${xx}" y1="${t}" y2="${y(0)}"/><rect class="rv-match-hit" role="button" tabindex="0" data-chart-index="${i}" data-match="${esc(p.a.id)}" aria-label="${esc(date(p.a.date) + ' ' + time(p.a.date) + ', ' + names[0] + ' ' + raw[0][i] + ', ' + names[1] + ' ' + raw[1][i] + ' ' + k + '. Open scoreboard')}" x="${xx - width / 2}" y="${t}" width="${width}" height="${ph}" fill="transparent"/><circle cx="${xx}" cy="${h - 15}" r="2.5" fill="${p.a.result === 'Win' ? '#84d9b4' : p.a.result === 'Loss' ? '#ff8497' : '#94a4b9'}"/>${i === 0 || i === pairs.length - 1 || i % Math.ceil(pairs.length / 8) === 0 ? `<text x="${xx}" y="${h - 1}" text-anchor="middle">${i + 1}</text>` : ''}</g>`;
  });
  $('#rivalryTrend').innerHTML = svg + '</svg>';
  $('[data-rolling]').setAttribute('aria-pressed', String(teammateState.smooth));
  $('#rivalryMetric').value = k;
  rivalryReadout(pairs.length - 1, names);
}

function rivalryReadout(index, names) {
  const pairs = teammateState.pairs.slice(0, 40).reverse(), p = pairs[index];
  if (!p) return;
  const k = teammateState.metric;
  const value = side => {
    const xs = pairs.slice(teammateState.smooth ? Math.max(0, index - 2) : index, index + 1);
    return xs.reduce((n, p) => n + p[side].own[k], 0) / xs.length;
  };
  $('#rivalryReadout').innerHTML = `<span>GAME ${index + 1} <b>${date(p.a.date)} · ${time(p.a.date)}</b></span><span class="rv-you">${esc(names[0])} <b>${num(value('a'), teammateState.smooth ? 1 : 0)}</b></span><span class="rv-partner">${esc(names[1])} <b>${num(value('b'), teammateState.smooth ? 1 : 0)}</b></span><span class="rv-readout-result">${p.a.team === p.b.team ? 'Duo ' : ''}${esc(p.a.result)} · ${p.a.scores[p.a.team]}–${p.a.scores[1 - p.a.team]}${teammateState.smooth ? ' · rolling values' : ''}</span>`;
}

function rivalryGap(pairs, names) {
  const plotted = pairs.slice(0, 40).reverse(), w = innerWidth <= 600 ? 320 : 560, h = 180, l = 36, r = 12, t = 15, b = 23, pw = w - l - r, ph = h - t - b;
  const max = Math.max(...plotted.map(p => Math.abs(p.a.own.score - p.b.own.score)), 1), scale = Math.ceil(max / 100) * 100, cy = t + ph / 2;
  let svg = `<svg class="rv-gap-svg" viewBox="0 0 ${w} ${h}" role="group" aria-label="Match score difference, blue above zero for ${esc(names[0])}, orange below zero for ${esc(names[1])}"><line x1="${l}" x2="${w - r}" y1="${cy}" y2="${cy}" class="rv-grid-line"/><text x="${l - 6}" y="${t + 6}" text-anchor="end">+${scale}</text><text x="${l - 6}" y="${cy + 3}" text-anchor="end">0</text><text x="${l - 6}" y="${h - b}" text-anchor="end">−${scale}</text>`;
  plotted.forEach((p, i) => {
    const diff = p.a.own.score - p.b.own.score, step = pw / plotted.length, x = l + (i + .5) * step, bh = Math.abs(diff) / scale * ph / 2, bw = Math.min(22, step * .65);
    svg += `<rect data-match="${esc(p.a.id)}" role="button" tabindex="0" aria-label="${esc(date(p.a.date) + ' ' + time(p.a.date) + ' score gap ' + diff)}" x="${x - bw / 2}" y="${diff >= 0 ? cy - bh : cy}" width="${bw}" height="${Math.max(1, bh)}" rx="2" fill="${diff >= 0 ? partnerColors[0] : partnerColors[1]}"><title>${esc(date(p.a.date) + ' · ' + time(p.a.date))} · ${esc(diff >= 0 ? names[0] : names[1])} +${Math.abs(diff)} score</title></rect>`;
    if (i === 0 || i === plotted.length - 1 || i % Math.ceil(plotted.length / 7) === 0) svg += `<text x="${x}" y="${h - 6}" text-anchor="middle">${i + 1}</text>`;
  });
  return svg + '</svg>';
}

function rivalryDistribution(a, b, names) {
  const w = innerWidth <= 600 ? 320 : 560, h = 165, l = innerWidth <= 600 ? 74 : 96, r = 25, pw = w - l - r;
  const max = Math.ceil(Math.max(a.distribution.max, b.distribution.max, 1) / 100) * 100, x = v => l + v / max * pw;
  let svg = `<svg class="rv-box-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Score distribution: ${esc(names[0])} median ${num(a.distribution.median)}, ${esc(names[1])} median ${num(b.distribution.median)}">`;
  for (let i = 0; i <= 4; i++) svg += `<line class="rv-grid-line" x1="${x(max * i / 4)}" x2="${x(max * i / 4)}" y1="18" y2="130"/><text x="${x(max * i / 4)}" y="153" text-anchor="middle">${num(max * i / 4)}</text>`;
  [a, b].forEach((p, i) => {
    const d = p.distribution, y = 43 + i * 58, color = partnerColors[i], label = names[i].length > 12 ? names[i].slice(0, 11) + '…' : names[i];
    svg += `<text x="${l - 12}" y="${y + 4}" text-anchor="end" style="fill:${color}">${esc(label)}</text><line x1="${x(d.min)}" x2="${x(d.max)}" y1="${y}" y2="${y}" stroke="${color}"/><line x1="${x(d.min)}" x2="${x(d.min)}" y1="${y - 7}" y2="${y + 7}" stroke="${color}"/><line x1="${x(d.max)}" x2="${x(d.max)}" y1="${y - 7}" y2="${y + 7}" stroke="${color}"/><rect x="${x(d.q1)}" y="${y - 13}" width="${Math.max(2, x(d.q3) - x(d.q1))}" height="26" fill="${color}22" stroke="${color}" rx="3"/><line x1="${x(d.median)}" x2="${x(d.median)}" y1="${y - 13}" y2="${y + 13}" stroke="${color}" stroke-width="3"/>`;
  });
  return `<div class="rv-medians"><span>Median score <b class="rv-you">${num(a.distribution.median)}</b><b class="rv-partner">${num(b.distribution.median)}</b></span><small>Box = middle 50% · whiskers = range</small></div>` + svg + '</svg>';
}

function rivalryOutcomes(a, b, report, names) {
  const max = Math.max(a.winsStats.score || 0, b.winsStats.score || 0, a.lossesStats.score || 0, b.lossesStats.score || 0, 1);
  return '<p class="rv-card-note">Average match score by each player’s result.</p>' + [['Wins', 'winsStats'], ['Losses', 'lossesStats']].map(([label, key]) =>
    `<div class="rv-outcome"><h3>${label} <small>${a[key].n} ${esc(names[0])} · ${b[key].n} ${esc(names[1])}</small></h3>${[a, b].map((p, i) => `<div class="rv-outcome-row"><span>${esc(names[i])}</span><div><i style="width:${(p[key].score || 0) / max * 100}%;background:${partnerColors[i]}"></i></div><b style="color:${partnerColors[i]}">${num(p[key].score)}</b></div>`).join('')}</div>`
  ).join('') + (report.duo.losses ? `<p class="rv-outcome-takeaway"><b>${report.close.losses} of ${report.duo.losses}</b> duo losses were decided by one goal.</p>` : '');
}

function rivalryReview(match, title, value, color) {
  return match ? `<button class="rv-review rv-${color}" data-match="${esc(match.id)}"><span><small>${esc(title)}</small><b>${esc(value)}</b></span><span>${date(match.date)} · ${time(match.date)}<small>${esc(match.result)} · open scoreboard ↗</small></span></button>` : '';
}

function rivalryMatchTable(pairs, names) {
  const m0 = esc(monogram(names[0])[0] || 'Y'), m1 = esc(monogram(names[1])[0] || 'P');
  return `<table class="rv-score-table"><thead><tr><th>Game</th><th>Result</th><th class="rv-you">${esc(names[0])}</th><th class="rv-partner">${esc(names[1])}</th><th>Score edge</th></tr></thead><tbody>${pairs.map(p => {
    const diff = p.a.own.score - p.b.own.score;
    return `<tr><td><button data-match="${esc(p.a.id)}">${date(p.a.date)} · ${time(p.a.date)} ↗</button><small>${esc(p.a.arena.replace(/_P$/i, '').replaceAll('_', ' '))}</small></td><td><b class="${p.a.result === 'Win' ? 'positive' : 'negative'}">${esc(p.a.result)}</b><small>${p.a.scores[p.a.team]}–${p.a.scores[1 - p.a.team]}${p.a.team !== p.b.team ? ' · opponents' : ''}</small></td>${['a', 'b'].map((side, i) => `<td><b class="${i ? 'rv-partner' : 'rv-you'}">${num(p[side].own.score)}</b><small>${p[side].own.goals} G · ${p[side].own.assists} A · ${p[side].own.saves} SV</small></td>`).join('')}<td class="${diff >= 0 ? 'rv-you' : 'rv-partner'}">${diff === 0 ? 'Tied' : (diff > 0 ? m0 + ' +' : m1 + ' +') + num(Math.abs(diff))}</td></tr>`;
  }).join('')}</tbody></table>`;
}

function rivalryAdvanced(pairs, names) {
  const d = RocketStats.advancedComparison(pairs);
  if (!d.n) return '<section class="rv-advanced"><h2>Duo lab</h2><p>Select teammate games to unlock 10 deeper analytics.</p></section>';
  const card = (n, title, body, note) => `<article class="rv-card rv-lab-card" data-analytic="${n}"><header><span class="lab-symbol">${rlIcon(['', 'saves', 'goal', 'teammate', 'refresh', 'live', 'analytics', 'spark', 'shots', 'wins', 'saves'][n])}</span><h3>${title}</h3><small>${String(n).padStart(2, '0')}</small></header>${body}<p class="rv-card-note">${note}</p></article>`;
  const bars = (rows, unit = '', digits = 1) => {
    const max = unit === '%' ? 100 : Math.max(...rows.flatMap(r => r.values.map(v => Math.abs(v ?? 0))), 1);
    return `<div class="rv-lab-bars">${rows.map(r => `<div class="rv-lab-row"><div class="rv-lab-label"><span>${r.label}</span><small>${r.sample ?? ''}</small></div>${r.values.map((v, i) => `<div class="rv-lab-bar"><span>${esc(r.names?.[i] || names[i])}</span><div><i style="width:${Math.abs(v ?? 0) / max * 100}%;background:${r.colors?.[i] || partnerColors[i]}"></i></div><b style="color:${r.colors?.[i] || partnerColors[i]}">${num(v, digits)}${v == null ? '' : unit}</b></div>`).join('')}</div>`).join('')}</div>`;
  };
  const record = g => `${g.a.wins}W / ${g.a.losses}L · n=${g.n}`;
  const outcomes = groups => `<div class="lab-outcomes">${groups.map(([label, g]) => `<div><span>${label}</span><strong>${pct(g.a.winrate)}</strong><small>${record(g)}</small><div class="outcome-mosaic" role="group" aria-label="${esc(label)} game results">${g.games.slice(0, 64).map(m => `<button data-match="${esc(m.id)}" class="${m.result.toLowerCase()}" aria-label="${esc(m.result)}. Open scoreboard" title="${esc(m.result)}"></button>`).join('')}</div></div>`).join('')}</div>`;
  const slope = () => {
    const max = Math.max(d.warm.a.score ?? 0, d.warm.b.score ?? 0, d.settled.a.score ?? 0, d.settled.b.score ?? 0, 1) * 1.2, y = v => 155 - v / max * 120;
    return `<svg class="lab-slope" viewBox="0 0 380 190" role="img" aria-label="Average match points: first two games versus game three onward"><path d="M50 155h280M50 95h280M50 35h280" class="rv-grid-line"/>${['a', 'b'].map((side, i) => {
      const a = d.warm[side].score, b = d.settled[side].score;
      if (a == null || b == null) return '';
      return `<path d="M80 ${y(a)} 300 ${y(b)}" fill="none" stroke="${partnerColors[i]}" stroke-width="3"/><circle cx="80" cy="${y(a)}" r="5" fill="${partnerColors[i]}"/><circle cx="300" cy="${y(b)}" r="5" fill="${partnerColors[i]}"/><text x="65" y="${y(a) - 10}" text-anchor="end" fill="${partnerColors[i]}">${num(a)}</text><text x="310" y="${y(b) - 10}" fill="${partnerColors[i]}">${num(b)}</text>`;
    }).join('')}<text x="80" y="179" text-anchor="middle">First two / n=${d.warm.n}</text><text x="300" y="179" text-anchor="middle">Game 3+ / n=${d.settled.n}</text></svg>${partnerLegend(names[0], names[1])}`;
  };
  const scores = (label, g) => ({label, sample: `n=${g.n}`, values: [g.a.score, g.b.score]});
  const scatter = () => {
    const w = 360, h = 210, left = 42, bottom = 30, top = 14, right = 16;
    const maxX = Math.max(...d.points.map(p => p.x), 1), maxY = Math.max(...d.points.map(p => p.y), 1);
    const x = v => left + v / maxX * (w - left - right), y = v => h - bottom - v / maxY * (h - top - bottom);
    return `<div class="rv-lab-coefficient">${d.correlation == null ? 'Unavailable' : num(d.correlation, 2)}<small>Pearson r · ${d.n} games</small></div><svg class="rv-lab-scatter" viewBox="0 0 ${w} ${h}" role="group" aria-label="Score correlation. Horizontal axis ${esc(names[0])} match points; vertical axis ${esc(names[1])} match points.">${[0, .5, 1].map(f => `<line class="rv-grid-line" x1="${left}" x2="${w - right}" y1="${y(maxY * f)}" y2="${y(maxY * f)}"/><text x="${left - 6}" y="${y(maxY * f) + 4}" text-anchor="end">${num(maxY * f)}</text><text x="${x(maxX * f)}" y="${h - 11}" text-anchor="middle">${num(maxX * f)}</text>`).join('')}${d.points.map(p => `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="5" fill="#c1b5ff" fill-opacity=".7" data-match="${esc(p.id)}" role="button" tabindex="0" aria-label="${esc(names[0])} ${p.x}, ${esc(names[1])} ${p.y} points. Open scoreboard"><title>${esc(names[0])} ${p.x} · ${esc(names[1])} ${p.y}</title></circle>`).join('')}<text x="${w / 2}" y="${h - 2}" text-anchor="middle">${esc(names[0])} → · ${esc(names[1])} ↑</text></svg>`;
  };
  return `<section class="rv-advanced"><div class="rv-lab-heading"><div><small>BEYOND THE AVERAGES</small><h2>Duo lab with ${esc(names[1])}</h2></div><span>10 lenses · ${d.n} teammate games</span></div><p class="rv-card-note">Patterns in the selected scoreboards. Small samples describe these games; they do not establish cause.</p><div class="rv-even-grid rv-lab-grid">
    ${card(1, 'Quiet-game coverage', bars(d.quiet.map((g, i) => ({label: esc(names[i]) + ' when partner is quiet', sample: record(g), values: [g[i ? 'b' : 'a'].score], names: [names[i]], colors: [partnerColors[i]]}))), 'Quiet = partner below their own median score. Bars show the other player’s average points; each condition can contain different games.')}
    ${card(2, 'Two scoring threats', outcomes(d.threat.map((g, i) => [['Both score', 'One scores', 'Neither'][i], g])), 'Win rate by how many of you scored. A goal from another teammate can still decide a game.')}
    ${card(3, 'Balance pays?', outcomes(d.balance.map((g, i) => [i ? 'One above 70%' : '30–70% split', g])), 'Split uses your combined match points. Zero-point pairs are excluded. Balanced points do not prove balanced roles.')}
    ${card(4, 'After a loss', bars([scores('Next game after a loss', d.rebounds), scores('All selected games', {n: d.n, ...d.base})]), `Rebound record: ${record(d.rebounds)}. Only consecutive selected games within 60 minutes and the same playlist count.`)}
    ${card(5, 'Session rhythm', slope(), `${d.sessions} observed sessions. A new session starts after a gap above 60 minutes or a playlist change; filtered history can truncate sessions.`)}
    ${card(6, 'In sync?', scatter(), 'Positive r: scores rise together. Negative r: one often rises while the other falls. Needs 3 games and variation in both scores. Select a dot for its scoreboard.')}
    ${card(7, 'Peak dependence', `<div class="lab-peak-rings">${d.peak.map((p, i) => `<div>${visualRing(p.share, esc(names[i]), partnerColors[i], `Top ${p.k} / ${d.n} games`)}</div>`).join('')}</div>`, 'Games ranked separately by goals; rounded up to a whole game. Higher share means more scoring concentrated in a few performances.')}
    ${card(8, 'Volume / finishing', bars([{label: 'Goals / game at the shared conversion rate', values: d.finishing.map(p => p.expected)}, {label: 'Actual minus that shot-based baseline', values: d.finishing.map(p => p.surplus)}], '', 2), `Both use the same ${pct(d.pooled == null ? null : d.pooled * 100)} pooled conversion. Signed values show finishing surplus or deficit; bar length shows magnitude. This is arithmetic, not expected goals (xG).`)}
    ${card(9, 'Under pressure', bars(d.close.map((g, i) => scores(i ? 'All other margins' : 'Final margin exactly one goal', g))), 'Average match points by final margin. Includes wins and losses; the scoreboard cannot reveal who scored a clutch goal.')}
    ${card(10, 'The safety net', bars(['a', 'b'].map((side, i) => ({label: esc(names[i]) + ' saves / game', sample: `Partner goalless n=${d.cover[i][0].n} · scored n=${d.cover[i][1].n}`, values: d.cover[i].map(g => g[side].saves), names: ['Partner goalless', 'Partner scored']})), '', 2), 'Does save output change when the other player does not score? Saves describe recorded actions, not defensive quality.')}
  </div></section>`;
}

let teammateResizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(teammateResizeTimer);
  teammateResizeTimer = setTimeout(() => {
    if (tab === 'teammate' && teammateState.pairs.length) renderTeammates();
  }, 120);
});
