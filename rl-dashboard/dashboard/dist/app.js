/* All statistics are computed from the selected real matches. */
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const num = (v, digits = 0) => v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString(undefined, {minimumFractionDigits: digits, maximumFractionDigits: digits});
const pct = v => v == null ? '—' : num(v, 1) + '%';
const date = (s, options = {month: 'short', day: 'numeric'}) => s ? new Date(s).toLocaleDateString(undefined, options) : 'Date unavailable';
const time = s => s ? new Date(s).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}) : '';
const minutes = s => s == null ? 'Not recorded' : Math.floor(s / 60) + ':' + String(Math.round(s) % 60).padStart(2, '0');
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname) && location.protocol.startsWith('http');

let bundle = RocketStats.validate(window.ROCKET_DATA);
const profiles = () => [bundle, ...(bundle.additional_profiles || [])];
const playerKey = () => new URL(location.href).searchParams.get('player') || bundle.profile?.key || 'player';
let data = profiles().find(p => p.profile.key === playerKey()) || bundle;
let imported = false;
try {
  const saved = isLocal ? null : localStorage.getItem('rl-studio-snapshot');
  if (saved) {
    bundle = RocketStats.validate(JSON.parse(saved));
    data = profiles().find(p => p.profile.key === playerKey()) || bundle;
    imported = true;
  }
} catch { /* A blocked browser store does not prevent viewing the bundled data. */ }

let scope = 'all', days = 'all', tab = 'overview', metric = 'score';
const dateRange = {from: '', to: ''};
try {
  const saved = JSON.parse(localStorage.getItem('rl-studio-timeline') || 'null');
  if (saved && ['today', 'yesterday', 'week', 'month', '7', '30', '90', '365', 'all', 'custom'].includes(saved.days) && ['all', 'Ranked', 'Private'].includes(saved.scope)) {
    days = saved.days;
    scope = saved.scope;
    for (const key of ['from', 'to']) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(saved[key] || '')) dateRange[key] = saved[key];
    }
  }
} catch {}

function isConfigured() {
  return Boolean(bundle.profile?.configured || (bundle.profile?.name && bundle.profile.name.trim()));
}

function syncGate() {
  const ready = isConfigured();
  $('#onboarding').hidden = ready;
  $('.shell').hidden = !ready;
  if (!ready) {
    $('#onboardLocalOnly').hidden = !isLocal;
    $('#onboardOfflineNote').hidden = isLocal;
  }
  return ready;
}

function activateProfile(key) {
  data = profiles().find(p => p.profile.key === key) || bundle;
  imported = false;
  try { localStorage.removeItem('rl-studio-snapshot'); } catch {}
  const url = new URL(location.href);
  url.searchParams.set('player', data.profile.key || 'player');
  history.replaceState(null, '', url);
  $('#period').value = days;
  $$('[data-scope]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scope === scope)));
  $('#search').value = '';
  $('#result').value = '';
  renderHeader();
  renderView();
}

const titles = {
  overview: ['Overview', ''],
  teammate: ['With Teammate', ''],
  compare: ['Your progress', ''],
  matches: ['Matches', ''],
  analytics: ['Analytics', ''],
  maps: ['Maps', ''],
};

function selected() { return RocketStats.filter(data.matches, scope, days, Date.now(), dateRange); }
function activity() { return scope === 'all' ? RocketStats.filter(data.activity || [], 'all', days, Date.now(), dateRange) : []; }

function activityRows(limit) {
  const captured = new Set(data.matches.map(m => m.id.toUpperCase()));
  return activity()
    .filter(m => !captured.has(m.id.toUpperCase()))
    .slice(0, limit)
    .map(m => `<article class="activity-row"><span>${time(m.date)} · ${date(m.date)}<b>${esc(m.arena.replace(/_P$/i, '').replaceAll('_', ' '))}</b></span><span>Match joined<small>Final scoreboard unavailable</small></span></article>`)
    .join('');
}

function toast(message) {
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => $('#toast').hidden = true, 6500);
}

function download(name, body, type) {
  const url = URL.createObjectURL(new Blob([body], {type}));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function nav(next) {
  if (!isConfigured()) { syncGate(); return; }
  if (next === 'rivalry') next = 'teammate';
  if (next === 'arenas') next = 'maps';
  if (!titles[next]) next = 'overview';
  tab = next;
  $$('section[id]').forEach(s => { if (s.id !== 'onboarding') s.hidden = s.id !== tab; });
  $$('[data-tab]').forEach(b => {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  $('#breadcrumb').textContent = titles[next][0];
  $('#pageTitle').textContent = titles[next][0];
  $('#pageSubtitle').textContent = titles[next][1];
  $('#globalFilters').hidden = false;
  $('#hero').hidden = tab !== 'overview';
  history.replaceState(null, '', '#/' + tab);
  renderView();
  window.scrollTo(0, 0);
}

function renderHeader() {
  if (!syncGate()) return;
  renderCloud();
  const displayName = data.profile.name || 'Player';
  const list = profiles();
  $('#sidebarPlayer').textContent = displayName;
  $('#playerSelect').hidden = list.length <= 1;
  $('#playerSelect').innerHTML = list.map(p => `<option value="${esc(p.profile.key)}">${esc(p.profile.name)}</option>`).join('');
  $('#playerSelect').value = data.profile.key || 'player';
  $('#profileNote').hidden = true;
  $('#navCount').textContent = data.matches.length;

  $('#coverage').innerHTML = `<span><b>${num(data.matches.length)}</b> scoreboards</span>${data.matches[0]?.date ? `<span>Latest scoreboard <b>${date(data.matches[0].date, {year: 'numeric', month: 'short', day: 'numeric'})}</b></span>` : ''}`;

  const latest = data.matches[0]?.date, stale = !latest || Date.now() - Date.parse(latest) > 2 * 86400000;
  $('#freshness').hidden = !stale && !data.errors?.length;
  $('#freshness').innerHTML = `<span>${data.errors?.length ? esc(data.errors.join(' ')) : latest ? 'Latest full scoreboard: ' + date(latest) + '. Restart the launcher after closing Rocket League to re-sync cloud history.' : 'No scoreboards imported yet. Close Rocket League and restart the launcher to sync cloud history.'}</span>`;

  $('#hero').innerHTML = `<article class="hero hero-single"><div class="hero-main"><div class="avatar">${playerCrest(displayName)}<small>${esc(displayName.toUpperCase())}</small></div><div><h2>${esc(displayName)}</h2><div class="hero-meta">EPIC GAMES <span> / </span> PC <span> / </span> ${num(data.matches.length)} RECORDED MATCHES</div></div></div></article>`;

  $('#updated').textContent = `Imported ${date(data.generated, {year: 'numeric', month: 'short', day: 'numeric'})} · ${time(data.generated)} · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  $('#connection').innerHTML = `<i class="dot"></i>${imported ? 'Imported snapshot' : isLocal ? 'Local companion' : 'Saved snapshot'}`;
  $('.brand-mark').innerHTML = playerCrest(displayName);
  $('.account-icon').innerHTML = playerCrest(displayName);
}

function row(m) {
  const own = m.own;
  return `<button class="match-row ${m.result === 'Loss' ? 'loss' : m.result === 'Draw' ? 'draw' : ''}" data-match="${esc(m.id)}" aria-label="${esc(m.result + ' ' + m.arena + ' ' + date(m.date) + ' ' + own.goals + ' goals')}"><div class="result">${esc(m.result)}<small>${m.forfeit ? 'FORFEIT' : m.duration != null ? minutes(m.duration) : 'RECORDED'}</small></div><div class="arena">${esc(m.arena)}${m.mvp ? '<span class="mvp">★ MVP</span>' : ''}<small>${esc(m.kind)} · ${esc(m.mode)} · ${date(m.date)} ${time(m.date)}</small></div><div class="score">${num(m.scores[m.team])}<span class="muted"> : </span>${num(m.scores[1 - m.team])}</div><div class="match-stat">${num(own.score)}<small>SCORE</small></div><div class="match-stat">${num(own.goals)} / ${num(own.assists)}<small>GOALS / AST</small></div><div class="match-stat">${num(own.saves)}<small>SAVES</small></div><span class="arrow">↗</span></button>`;
}

function matchList(ms) {
  return ms.length ? ms.map(row).join('') : '<div class="card empty">No matches in this selection. Try All archived games or a different match scope.</div>';
}

function kpi(label, value, note, color) {
  const icon = label.includes('WIN') ? 'wins' : label.includes('GOAL') ? 'goal' : label.includes('SAVE') ? 'saves' : label.includes('SHOOT') ? 'shots' : 'analytics';
  return `<article class="kpi" style="--accent:${color}"><div class="kpi-label">${label}<span>${rlIcon(icon)}</span></div><strong>${value}</strong><p>${note}</p></article>`;
}

function overview(ms) {
  $('#metric').hidden = !ms.length;
  $('.performance h2').textContent = ms.length ? 'Match trend' : 'Match activity';
  $('.form-card').hidden = !ms.length;
  $('.overview-grid').classList.toggle('activity-only', !ms.length);
  const a = RocketStats.aggregate(ms);
  $('#kpis').innerHTML = kpi('WIN RATE', pct(a.winrate), `${a.wins} wins · ${a.losses} losses${a.draws ? ' · ' + a.draws + ' draws' : ''}`, 'var(--green)') +
    kpi('GOALS / GAME', num(a.goals, 2), `${num(a.totalGoals)} goals across ${a.n} matches`, 'var(--text)') +
    kpi('SAVES / GAME', num(a.saves, 2), `${num(a.totalSaves)} saves made`, 'var(--blue)') +
    kpi('SHOOTING', pct(a.shooting), `${num(a.totalGoals)} goals / ${num(a.totalShots)} shots`, 'var(--gold)');
  drawChart(ms);
  const recent = ms.slice(0, 10), r = RocketStats.aggregate(recent);
  let streak = 0;
  for (const m of ms) { if (m.result === ms[0].result) streak++; else break; }
  $('#form').innerHTML = ms.length
    ? `<div class="form-number">${r.wins}<span class="muted">–${r.losses}</span><small>LAST ${r.n} GAMES</small></div><div class="form-boxes">${recent.slice().reverse().map(m => `<button data-match="${esc(m.id)}" class="${m.result === 'Win' ? '' : 'loss'}" title="${esc(m.result + ' · ' + m.arena)}">${esc(m.result[0])}</button>`).join('')}</div><div class="form-detail"><span>Current recorded streak</span><b>${streak} ${esc(ms[0].result.toLowerCase())}${streak === 1 ? '' : 's'}</b></div><div class="form-detail"><span>Average match score</span><b>${num(r.score)}</b></div><p class="form-note">${ms.length} games in scope. Form reads oldest → newest. Only recorded games count.</p>`
    : '<div class="empty">No recorded games in this selection.</div>';
  $('#latest').innerHTML = matchList(ms.slice(0, 5));
  if (!ms.length && activity().length) {
    $('#kpis').innerHTML = kpi('MATCHES JOINED', activity().length, 'Detected in local logs', 'var(--blue)') +
      kpi('SCOREBOARDS', 0, 'Final scoreboards unavailable', 'var(--orange)');
    $('#latest').innerHTML = activityRows(5);
  }
}

function drawChart(ms) {
  const plotted = ms.slice(0, 40).reverse(), w = 720, h = 235, left = 39, right = 10, top = 20, bottom = 31, inner = w - left - right, ph = h - top - bottom;
  $('#chartScope').textContent = `${plotted.length} games · ${metric === 'score' ? 'Match score' : metric[0].toUpperCase() + metric.slice(1)}`;
  if (!plotted.length) {
    const joins = activity();
    $('#chartScope').textContent = joins.length ? 'Match joins from local logs · final scores unavailable' : 'No captured scoreboards in this period';
    if (joins.length) {
      const buckets = new Map();
      joins.slice().reverse().forEach(m => {
        const key = days === 'today' ? new Date(m.date).toLocaleTimeString(undefined, {hour: 'numeric'}) : date(m.date);
        buckets.set(key, (buckets.get(key) || 0) + 1);
      });
      $('#chart').innerHTML = pairedGraph('Match activity', [...buckets.keys()], [...buckets.values()], [], 0, '', ['Match joins', '']).replace(/<article[^>]*>|<\/article>|<h3>.*?<\/h3>/g, '');
    } else {
      $('#chart').innerHTML = '<div class="empty">No captured scoreboards in this filter.<br>Try All archived games or restart to sync cloud history.</div>';
    }
    return;
  }
  const values = plotted.map(m => Number(m.own[metric]) || 0), max = Math.max(...values, 1) * 1.16, step = inner / plotted.length, barWidth = Math.min(30, step * .62);
  let svg = `<svg viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(metric)} per recorded match, oldest to newest">`;
  for (let i = 0; i <= 4; i++) {
    const y = top + ph - i * ph / 4;
    svg += `<line class="axis-line" x1="${left}" x2="${w - right}" y1="${y}" y2="${y}"/><text x="${left - 9}" y="${y + 3}" text-anchor="end">${num(max * i / 4)}</text>`;
  }
  plotted.forEach((m, i) => {
    const x = left + step * (i + .5), bh = values[i] / max * ph;
    svg += `<rect class="bar" role="button" tabindex="0" aria-label="${esc(date(m.date) + ' ' + m.arena + ' ' + metric + ' ' + values[i])}" data-match="${esc(m.id)}" x="${x - barWidth / 2}" y="${top + ph - bh}" width="${barWidth}" height="${Math.max(bh, 2)}" rx="2" fill="${m.result === 'Win' ? '#6ce0b8' : '#ff7b89'}"><title>${esc(date(m.date) + ' · ' + m.arena + ' · ' + num(values[i]) + ' ' + metric)}</title></rect>`;
    if (i === 0 || i === plotted.length - 1 || (plotted.length <= 20 && i % 3 === 0)) svg += `<text x="${x}" y="${h - 9}" text-anchor="middle">${i + 1}</text>`;
  });
  const points = values.map((_, i) => {
    const v = values.slice(Math.max(0, i - 4), i + 1);
    return `${left + step * (i + .5)},${top + ph - v.reduce((s, n) => s + n, 0) / v.length / max * ph}`;
  }).join(' ');
  svg += `<polyline points="${points}" fill="none" stroke="#78bfff" stroke-width="2" stroke-linejoin="round" pointer-events="none"/></svg>`;
  $('#chart').innerHTML = svg;
}

function comparison(ms) {
  const n = Math.max(1, Math.min(100, Number($('#compareN').value) || 7)), setA = ms.slice(0, n), setB = ms.slice(n, n * 2);
  const a = RocketStats.aggregate(setA), b = RocketStats.aggregate(setB);
  const rows = [['Win rate', 'winrate', 1, '%'], ['Average score', 'score', 0, ''], ['Goals / game', 'goals', 2, ''], ['Assists / game', 'assists', 2, ''], ['Saves / game', 'saves', 2, ''], ['Shots / game', 'shots', 2, ''], ['Shooting', 'shooting', 1, '%'], ['Goal involvement', 'involvement', 1, '%'], ['Goal differential / game', 'differential', 2, '']];
  const dates = xs => xs.length ? `${date(xs.at(-1).date)} ${time(xs.at(-1).date)} → ${date(xs[0].date)} ${time(xs[0].date)}` : 'No games';
  const mini = m => `<button class="mini-match" data-match="${esc(m.id)}">${esc(m.result)} · ${esc(m.arena)} <span>${num(m.own.score)} score</span></button>`;
  $('#comparison').innerHTML = `<div class="progress-samples"><span><i class="sample-dot"></i>Recent ${a.n} <small>${dates(setA)}</small></span><span><i class="sample-dot previous"></i>Previous ${b.n} <small>${dates(setB)}</small></span>${a.n < n || b.n < n ? '<b>Partial sample</b>' : ''}</div><div class="progress-grid">${rows.map(([label, key, d, suffix]) => {
    const x = a[key], y = b[key], diff = x == null || y == null ? null : x - y, low = Math.min(0, x ?? 0, y ?? 0), high = Math.max(1, x ?? 0, y ?? 0), pos = v => 20 + (v - low) / (high - low) * 260;
    return `<article class="progress-stat"><span>${label}</span><div class="progress-values"><b>${num(x, d)}${x == null ? '' : suffix}</b><small class="${diff > 0 ? 'positive' : diff < 0 ? 'negative' : ''}">${diff == null ? 'Unavailable' : (diff > 0 ? '+' : '') + num(diff, d) + (suffix ? ' pp' : '')}</small></div><svg viewBox="0 0 300 44" role="img" aria-label="${esc(label)}: recent ${num(x, d)}, previous ${num(y, d)}"><path d="M20 22h260" stroke="#ffffff0b" stroke-width="3"/>${x != null && y != null ? `<path d="M${pos(y)} 22H${pos(x)}" stroke="#7ea0c0" stroke-width="3"/>` : ''}${y == null ? '' : `<circle cx="${pos(y)}" cy="22" r="5" fill="#ffb078"/>`}${x == null ? '' : `<circle cx="${pos(x)}" cy="22" r="6" fill="#70c8ff"/>`}</svg><small>Previous ${num(y, d)}${y == null ? '' : suffix}</small></article>`;
  }).join('')}</div><details class="chart-method"><summary>${rlIcon('matches')}Games in each set</summary><div class="compare-sets"><div><h3>Recent</h3>${setA.map(mini).join('')}</div><div><h3>Previous</h3>${setB.map(mini).join('')}</div></div></details>`;
}

function matches(ms) {
  const search = $('#search').value.toLowerCase(), result = $('#result').value, sort = $('#sort').value;
  const found = ms.filter(m => (!result || m.result === result) && (!search || [m.arena, m.kind, m.mode, m.title, ...m.roster.map(p => p.name)].join(' ').toLowerCase().includes(search)))
    .sort((a, b) => sort === 'date' ? String(b.date).localeCompare(String(a.date)) : b.own[sort] - a.own[sort]);
  $('#matchCount').textContent = `${found.length} of ${ms.length} matches · click a match for details`;
  $('#matchList').innerHTML = matchList(found);
  if (!result && !search && $('#sort').value === 'date') {
    const rows = activityRows();
    if (rows) $('#matchList').innerHTML = `<h3>Detected activity · scores unavailable</h3>${rows}<h3>Captured scoreboards</h3>` + matchList(found);
  }
}

function analytics(ms) {
  if (!ms.length) { $('#insights').innerHTML = '<div class="card empty">Select a scope with recorded games to explore your performance.</div>'; return; }
  const a = RocketStats.aggregate(ms), wins = ms.filter(m => m.result === 'Win'), losses = ms.filter(m => m.result === 'Loss');
  const aw = RocketStats.aggregate(wins), al = RocketStats.aggregate(losses);
  const close = ms.filter(m => Math.abs(m.scores[0] - m.scores[1]) === 1 && ['Win', 'Loss'].includes(m.result)), ca = RocketStats.aggregate(close);
  const clean = ms.filter(m => m.scores[1 - m.team] === 0).length;
  const complete = ms.filter(m => m.roster.length > 1), top = complete.filter(m => m.own.score >= Math.max(...m.roster.filter(p => p.team === m.team).map(p => p.score))).length;
  const outcome = `<div class="outcome-bars">${[['Wins', aw, ''], ['Losses', al, 'loss']].map(([l, v, cl]) => `<div class="${cl}"><span>${l} (${v.n})</span><div class="meter"><i style="width:${Math.min(100, (v.score || 0) / Math.max(aw.score || 1, al.score || 1) * 100)}%"></i></div><b>${num(v.score)}</b></div>`).join('')}</div>`;
  const ring = (title, value, color, sub, icon) => `<article class="card signal-card"><div class="signal-title">${rlIcon(icon)}<h3>${title}</h3></div><div class="signal-visual">${visualRing(value, title, color, sub)}</div></article>`;
  $('#insights').innerHTML = `<div class="insight-grid visual-insights">${ring('Goal involvement', a.involvement, '#70c8ff', num(a.totalGoals) + ' G + ' + num(ms.reduce((n, m) => n + m.own.assists, 0)) + ' A / ' + num(a.teamGoals) + ' team goals', 'goal')}${ring('One-goal games', ca.winrate, '#8be0ba', ca.wins + 'W / ' + ca.losses + 'L / n=' + close.length, 'wins')}${ring('Shot conversion', a.shooting, '#ffb078', a.totalGoals + ' goals / ' + a.totalShots + ' shots', 'shots')}<article class="card signal-card"><div class="signal-title">${rlIcon('analytics')}<h3>Result split</h3></div><strong class="signal-number">${num(a.score)}<small>AVG POINTS</small></strong>${outcome}</article><article class="card signal-card"><div class="signal-title">${rlIcon('saves')}<h3>Defensive output</h3></div><strong class="signal-number">${num(a.saves, 2)}<small>SAVES / GAME</small></strong><div class="signal-pair"><span><b>${num(a.totalSaves)}</b> total saves</span><span><b>${clean}</b> clean sheets</span></div></article>${ring('Top team score', complete.length ? top / complete.length * 100 : null, '#c1b5ff', top + ' / ' + complete.length + ' full scoreboards', 'spark')}</div><p class="sample-caption">${ms.length} selected games / scoreboard statistics</p>`;
}

function maps(ms) {
  const groups = Map.groupBy ? Map.groupBy(ms, m => m.arena) : ms.reduce((g, m) => (g.set(m.arena, [...(g.get(m.arena) || []), m]), g), new Map());
  $('#arenaGrid').innerHTML = groups.size
    ? [...groups].sort((a, b) => b[1].length - a[1].length).map(([name, g], i) => {
        const a = RocketStats.aggregate(g);
        return `<article class="card arena-card"><span class="eyebrow">MAP ${String(i + 1).padStart(2, '0')} / ${g.length} GAMES</span><div class="arena-pitch">${rlIcon('maps')}</div><h3 style="margin-top:12px">${esc(name.replace(/_P$/i, '').replaceAll('_', ' '))}</h3><div class="arena-number">${pct(a.winrate)}</div><p>${a.wins}W · ${a.losses}L${a.draws ? ' · ' + a.draws + 'D' : ''} · ${num(a.goals, 2)} goals / game</p><div class="meter"><i style="width:${a.winrate || 0}%"></i></div><p>${g.length < 5 ? 'Small sample · fewer than 5 games' : 'Recorded sample only'}</p></article>`;
      }).join('')
    : '<div class="card empty">No maps in this selection.</div>';
}

function renderView() {
  if (!isConfigured()) return;
  const ms = selected();
  renderTimeline(ms);
  $('#duoHeading').hidden = tab !== 'teammate';
  $('#duoFilters').hidden = tab !== 'teammate';
  $('#hero').hidden = tab !== 'overview';
  $('#coverage').hidden = tab !== 'overview';
  $('#freshness').hidden = ['teammate'].includes(tab) || (!data.errors?.length && data.matches[0]?.date && Date.now() - Date.parse(data.matches[0].date) < 2 * 86400000);
  $('#profileNote').hidden = true;
  $('#filterCount').textContent = activity().length + ' joins · ' + ms.length + ' scoreboards';
  if (tab === 'overview') overview(ms);
  if (tab === 'compare') comparison(ms);
  if (tab === 'teammate') renderTeammates();
  if (tab === 'matches') matches(ms);
  if (tab === 'analytics') analytics(ms);
  if (tab === 'maps') maps(ms);
}

async function reloadLocal() {
  const res = await fetch('data.json', {cache: 'no-store'});
  if (!res.ok) throw Error('Import unavailable');
  const next = RocketStats.validate(await res.json());
  if (next.ui_version && window.ROCKET_DATA.ui_version && next.ui_version !== window.ROCKET_DATA.ui_version) {
    location.reload();
    return;
  }
  const signature = d => JSON.stringify([d.profile, d.matches, d.activity, d.cloud, d.errors]);
  if (signature(next) === signature(bundle)) return;
  bundle = next;
  data = profiles().find(p => p.profile.key === playerKey()) || bundle;
  renderHeader();
  if (isConfigured()) renderView();
}

function pairedGraph(title, labels, av, bv, digits = 0, suffix = '', series = ['Player 1', 'Player 2']) {
  if (!labels.length) return `<article class="card"><h3>${esc(title)}</h3><div class="empty">No shared games in this selection.</div></article>`;
  const w = 580, h = 240, l = 42, r = 12, t = 22, b = 37, pw = w - l - r, ph = h - t - b;
  const max = Math.max(1, ...av.filter(Number.isFinite), ...bv.filter(Number.isFinite)) * 1.12, step = pw / labels.length;
  let svg = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}: ${esc(series[0])} in blue${series[1] ? ', ' + esc(series[1]) + ' in orange' : ''}"><title>${esc(title)}</title>`;
  for (let i = 0; i <= 4; i++) {
    const y = t + ph - i * ph / 4;
    svg += `<line class="axis-line" x1="${l}" x2="${w - r}" y1="${y}" y2="${y}"/><text x="${l - 8}" y="${y + 3}" text-anchor="end">${num(max * i / 4, digits)}</text>`;
  }
  labels.forEach((label, i) => {
    const x = l + step * (i + .5), bw = Math.min(32, step * .32);
    [av, bv].forEach((values, j) => {
      const v = values[i];
      if (v == null) return;
      const bh = v / max * ph;
      svg += `<rect x="${x + (j - 1) * bw}" y="${t + ph - bh}" width="${bw - 1}" height="${Math.max(1, bh)}" rx="2" fill="${j ? '#ffac65' : '#69b4ff'}"><title>${esc(label)} · ${esc(series[j])}: ${num(v, digits)}${suffix}</title></rect>`;
    });
    if (labels.length <= 12 || i % Math.ceil(labels.length / 8) === 0) svg += `<text x="${x}" y="${h - 12}" text-anchor="middle">${esc(label)}</text>`;
  });
  return `<article class="card graph"><h3>${esc(title)}</h3><div class="chart">${svg}</svg></div></article>`;
}

function details(id) {
  const m = data.matches.find(m => m.id === id);
  if (!m) return;
  const teamTable = t => `<div class="team-heading ${t === 1 ? 'orange' : ''}">${t === 0 ? 'BLUE' : 'ORANGE'} TEAM${m.team === t ? ' · YOUR SIDE' : ''}</div><div class="table-scroll"><table class="scoreboard"><thead><tr><th>PLAYER</th><th>SCORE</th><th>GOALS</th><th>ASSISTS</th><th>SAVES</th><th>SHOTS</th></tr></thead><tbody>${m.roster.filter(p => p.team === t).sort((a, b) => b.score - a.score).map(p => `<tr class="${p.name === data.profile.name ? 'you' : ''}"><td>${esc(p.name)}${p.name === data.profile.name ? ' <small>(you)</small>' : ''}</td>${['score', 'goals', 'assists', 'saves', 'shots'].map(k => `<td>${num(p[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  $('#dialogContent').innerHTML = `<div class="eyebrow">${esc(m.kind)} / ${esc(m.mode)} / ${esc(m.result)}</div><div class="detail-top"><div><h2 id="dialogTitle">${esc(m.arena)}</h2><p class="detail-meta">${date(m.date, {year: 'numeric', month: 'short', day: 'numeric'})} · ${time(m.date)}${m.date_precision === 'minute' ? ' (minute precision)' : ''}<br>${esc(m.source)}${m.forfeit ? ' · Forfeit' : ''}</p></div><div class="detail-score">${num(m.scores[m.team])} : ${num(m.scores[1 - m.team])}</div></div><div class="detail-kpis">${['score', 'goals', 'assists', 'saves', 'shots'].map(k => `<div><b>${num(m.own[k])}</b><small>${k.toUpperCase()}</small></div>`).join('')}</div>${m.roster.length > 1 ? teamTable(0) + teamTable(1) : '<article class="note card"><b>Your statistics are available.</b><p>Other players’ scoreboards and team colors were not present in this match source.</p></article>'}${m.goals.length ? `<h3>Goal sequence</h3><p class="detail-meta">Scoring order from ${m.source.includes('replay') ? 'the saved replay' : 'the live feed'}.</p><div class="timeline">${m.goals.map((g, i) => `<span class="${g.team === 1 ? 'orange' : ''}">${i + 1}. ${esc(g.name)}${g.speed_kph != null ? ' · ' + num(g.speed_kph) + ' km/h' : ''}</span>`).join('')}</div>` : ''}<p class="detail-meta">Match length: ${minutes(m.duration)} · MMR change: unavailable<br>Match ID: ${esc(m.id)}</p>`;
  $('#matchDialog').showModal();
}

function renderCloud() {
  const c = bundle.cloud || {};
  $('#cloudBanner').innerHTML = c.status === 'connected'
    ? `<span class="sync-chip"><i class="dot"></i>Imported ${date(c.synced)} ${time(c.synced)}</span>`
    : `<span>${esc(c.error || 'Restart the launcher to connect Epic for recent match history.')}</span>`;
}

async function submitAuthCode(rawCode, statusEl, submitBtn) {
  if (!isLocal) {
    toast('Run start.cmd (or python -m tools.launch) to connect your Epic account.');
    return false;
  }
  submitBtn.disabled = true;
  if (statusEl) {
    statusEl.textContent = 'Connecting Epic account and importing cloud history…';
    statusEl.className = 'auth-status';
  }
  try {
    const response = await fetch('/api/cloud/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({code: rawCode}),
    });
    const payload = await response.json();
    if (!response.ok) throw Error(payload.error || 'Epic sign-in failed. Get a fresh authorization code and try again.');
    const next = RocketStats.validate(payload);
    bundle = next;
    data = profiles().find(p => p.profile.key === playerKey()) || bundle;
    imported = false;
    try { localStorage.removeItem('rl-studio-teammate'); } catch {}
    teammateState.partner = '';
    if (statusEl) statusEl.textContent = next.cloud?.status === 'connected' ? 'Connected! Loading your stats…' : (next.cloud?.error || 'Account connected.');
    refineChrome();
    renderHeader();
    nav('overview');
    return true;
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = err.message;
      statusEl.className = 'auth-status error';
    }
    return false;
  } finally {
    submitBtn.disabled = false;
  }
}

function setupOnboarding() {
  const form = $('#onboardForm');
  if (form) {
    form.onsubmit = async e => {
      e.preventDefault();
      const input = $('#onboardCode');
      const code = input.value;
      const ok = await submitAuthCode(code, $('#onboardResult'), form.querySelector('button[type="submit"]'));
      if (ok) input.value = '';
    };
  }
  const importInput = $('#onboardImportFile');
  if (importInput) {
    importInput.addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        if (file.size > 30 * 1024 * 1024) throw Error('Snapshot must be under 30 MB.');
        const next = RocketStats.validate(JSON.parse(await file.text()));
        if (!next.profile?.name) throw Error('This snapshot does not contain a configured player profile.');
        next.profile.configured = true;
        try { localStorage.setItem('rl-studio-snapshot', JSON.stringify(next)); } catch {}
        bundle = next;
        data = profiles().find(p => p.profile.key === playerKey()) || bundle;
        imported = true;
        refineChrome();
        renderHeader();
        nav('overview');
        toast('Imported ' + data.matches.length + ' recorded matches.');
      } catch (err) {
        $('#onboardImportResult').textContent = err.message || 'Unable to import this snapshot.';
      } finally {
        e.target.value = '';
      }
    });
  }
}

async function pollLive() {
  if (!isLocal) return;
  try {
    const res = await fetch('/api/status', {cache: 'no-store'});
    if (!res.ok) return;
    const state = await res.json();
    if (state.revision && state.revision !== window.lastRevision) {
      window.lastRevision = state.revision;
      await reloadLocal();
    }
    $('#connection').innerHTML = `<i class="dot"></i>${state.connected ? 'Game connected' : 'Local companion ready'}`;
  } catch {}
}

$('#playerSelect').addEventListener('change', e => activateProfile(e.target.value));
$('#period').value = days;
$$('[data-scope]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scope === scope)));
$('#rangefrom').value = dateRange.from;
$('#rangeto').value = dateRange.to;

document.addEventListener('click', e => {
  const match = e.target.closest('[data-match]');
  if (match) { details(match.dataset.match); return; }
  const target = e.target.closest('[data-tab],[data-go]');
  if (target) { nav(target.dataset.tab || target.dataset.go); return; }
  const b = e.target.closest('[data-scope]');
  if (b) {
    scope = b.dataset.scope;
    $$('[data-scope]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    renderView();
  }
});

document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('svg [data-match]')) {
    e.preventDefault();
    details(e.target.dataset.match);
  }
});

$('#period').addEventListener('change', e => { days = e.target.value; renderView(); });
for (const key of ['from', 'to']) {
  $('#range' + key).addEventListener('change', e => {
    dateRange[key] = e.target.value;
    days = 'custom';
    $('#period').value = days;
    renderView();
  });
}
$('#metric').addEventListener('change', e => { metric = e.target.value; drawChart(selected()); });
$('#relation').addEventListener('change', () => renderTeammates());
$('#compareLimit').addEventListener('change', () => renderTeammates());
$('#compareN').addEventListener('input', () => comparison(selected()));
for (const id of ['search', 'result', 'sort']) {
  $('#' + id).addEventListener(id === 'search' ? 'input' : 'change', () => matches(selected()));
}
$('#reset').onclick = () => { $('#search').value = ''; $('#result').value = ''; $('#sort').value = 'date'; matches(selected()); };
$('#closeDialog').onclick = () => $('#matchDialog').close();
$('#matchDialog').addEventListener('click', e => {
  if (e.target === $('#matchDialog')) {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
  }
});

$('#export').onclick = () => {
  const fields = ['date', 'map', 'kind', 'mode', 'result', 'own_goals', 'opponent_goals', 'score', 'goals', 'assists', 'saves', 'shots', 'source'];
  const csv = v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  download('rocket-league-matches.csv', [fields.join(','), ...selected().map(m => [m.date, m.arena, m.kind, m.mode, m.result, m.scores[m.team], m.scores[1 - m.team], ...['score', 'goals', 'assists', 'saves', 'shots'].map(k => m.own[k]), m.source].map(csv).join(','))].join('\r\n'), 'text/csv;charset=utf-8');
  toast('Exported ' + selected().length + ' matches from the current scope.');
};

$('#refresh').onclick = async () => {
  const b = $('#refresh');
  b.disabled = true;
  try {
    const res = await fetch(isLocal ? '/api/refresh' : 'data.json', {cache: 'no-store'});
    if (!res.ok) throw Error('Could not read snapshot');
    const next = RocketStats.validate(await res.json());
    if (isLocal) { location.reload(); return; }
    bundle = next;
    data = profiles().find(p => p.profile.key === playerKey()) || bundle;
    imported = false;
    try { localStorage.removeItem('rl-studio-snapshot'); } catch {}
    renderHeader();
    renderView();
    toast('Reloaded the snapshot.');
  } catch {
    toast('Could not refresh. Your current snapshot is still available.');
  } finally {
    b.disabled = false;
  }
};

window.addEventListener('hashchange', () => nav(location.hash.replace(/^#\/?/, '')));

if (isLocal) {
  pollLive();
  setInterval(pollLive, 3000);
}

if (location.protocol === 'file:') {
  $('#refresh').onclick = () => { location.href = 'http://127.0.0.1:8770/'; };
  $('#refresh').title = 'Open start.cmd to start the live dashboard';
}

function refineChrome() {
  document.querySelectorAll('nav [data-tab]').forEach(b => b.querySelector('span').innerHTML = rlIcon(b.dataset.tab));
  const displayName = data.profile?.name || 'RL';
  document.querySelector('.brand-mark').innerHTML = playerCrest(displayName);
  document.querySelector('.brand small').textContent = 'PERFORMANCE STUDIO';
  document.querySelector('.nav-label').textContent = 'WORKSPACE';
  document.querySelector('.account-icon').innerHTML = playerCrest(displayName);
  document.querySelector('#refresh').innerHTML = rlIcon('refresh') + '<span>Refresh</span>';
  document.querySelectorAll('.page-heading .eyebrow').forEach(e => e.textContent = 'ROCKET LEAGUE / PERFORMANCE STUDIO');
}

function localDay(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function renderTimeline(ms) {
  try { localStorage.setItem('rl-studio-timeline', JSON.stringify({scope, days, ...dateRange})); } catch {}
  $('#datePanel').hidden = days !== 'custom';
  $('#timelineSummary').hidden = false;
  const known = data.matches.filter(m => m.date).slice().sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const first = known[0]?.date, last = known.at(-1)?.date;
  const chosen = ms.filter(m => m.date).slice().sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  $('#timelineSummary').innerHTML = `<span><b>${ms.length}</b> in period / ${data.matches.length} archived</span><span>${chosen.length ? date(chosen[0].date, {month: 'short', day: 'numeric', year: 'numeric'}) + ' &rarr; ' + date(chosen.at(-1).date, {month: 'short', day: 'numeric', year: 'numeric'}) : 'No scoreboards in this range'}</span>`;
  $('#rangeError').textContent = days === 'custom' && dateRange.from && dateRange.to && dateRange.from > dateRange.to ? 'Start must be before the end date.' : '';
  if (days !== 'custom' || !known.length) return;
  const bins = new Map(), monthly = Date.parse(last) - Date.parse(first) > 90 * 86400000;
  const begin = new Date(first), end = new Date(last);
  begin.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  if (monthly) begin.setDate(1);
  for (const cursor = new Date(begin); cursor <= end; monthly ? cursor.setMonth(cursor.getMonth() + 1) : cursor.setDate(cursor.getDate() + 1)) {
    bins.set(localDay(cursor).slice(0, monthly ? 7 : 10), {n: 0, from: localDay(cursor)});
  }
  for (const m of known) {
    const key = localDay(new Date(m.date)).slice(0, monthly ? 7 : 10);
    bins.get(key).n++;
  }
  const values = [...bins.values()], max = Math.max(...values.map(b => b.n), 1), w = 800, h = 70, step = w / values.length;
  $('#archiveTimeline').innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="group" aria-label="Archived games by ${monthly ? 'month' : 'day'}. Select a bar to filter dates.">${values.map((b, i) => {
    const next = new Date(b.from + 'T00:00:00');
    if (monthly) { next.setMonth(next.getMonth() + 1); next.setDate(0); }
    const through = monthly ? localDay(next) : b.from, bar = Math.max(2, b.n / max * 48);
    const active = (!dateRange.from || through >= dateRange.from) && (!dateRange.to || b.from <= dateRange.to);
    return `<rect x="${i * step + 2}" y="${50 - bar}" width="${Math.max(1, step - 4)}" height="${bar}" rx="2" fill="${active ? '#70c8ff' : '#304459'}" data-date-from="${b.from}" data-date-to="${through}" role="button" tabindex="0" aria-label="${b.from} through ${through}: ${b.n} games"><title>${b.from}: ${b.n} games</title></rect>`;
  }).join('')}<text x="0" y="67">${esc(date(first, {month: 'short', year: 'numeric'}))}</text><text x="${w}" y="67" text-anchor="end">${esc(date(last, {month: 'short', year: 'numeric'}))}</text></svg>`;
}

$('#clearDates').onclick = () => { dateRange.from = ''; dateRange.to = ''; $('#rangefrom').value = ''; $('#rangeto').value = ''; renderView(); };

function chooseArchiveDate(e) {
  const bar = e.target.closest('[data-date-from]');
  if (!bar) return;
  dateRange.from = bar.dataset.dateFrom;
  dateRange.to = bar.dataset.dateTo;
  $('#rangefrom').value = dateRange.from;
  $('#rangeto').value = dateRange.to;
  days = 'custom';
  $('#period').value = days;
  renderView();
}
$('#archiveTimeline').addEventListener('click', chooseArchiveDate);
$('#archiveTimeline').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chooseArchiveDate(e); } });

setupOnboarding();
if (syncGate()) {
  refineChrome();
  renderHeader();
  nav(location.hash.replace(/^#\/?/, '') || 'overview');
}
