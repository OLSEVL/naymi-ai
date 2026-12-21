/**
 * Встроенный монитор вакансий (бывший JobWatcher) — same-origin /monitor.
 * Данные только из Naymi Watcher + pipeline; без :5173 и HTTP-мостов.
 */

/**
 * @param {{ embed?: boolean }} [opts]
 * @returns {string}
 */
export function pageMonitor({ embed = false } = {}) {
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Naymi Monitor</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700&family=Source+Sans+3:wght@400;600&display=swap" rel="stylesheet">
<style>
:root {
  --bg: #0f1419;
  --panel: #171d25;
  --line: #2a3441;
  --text: #e8eef5;
  --muted: #8b9bb0;
  --accent: #e8a23a;
  --ok: #3d9a6a;
  --danger: #d45454;
  --chip: #243041;
}
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; }
body {
  font-family: "Source Sans 3", system-ui, sans-serif;
  color: var(--text);
  background:
    radial-gradient(1000px 500px at 8% -10%, #1a2838 0%, transparent 55%),
    radial-gradient(800px 420px at 100% 0%, #2a1f12 0%, transparent 50%),
    var(--bg);
}
.wrap { max-width: 920px; margin: 0 auto; padding: ${embed ? '16px 16px 40px' : '24px 20px 56px'}; }
.top { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.brand { font-family: Outfit, sans-serif; font-weight: 700; font-size: ${embed ? '1.25rem' : '1.55rem'}; letter-spacing: -.02em; margin: 0; }
.brand span { color: var(--accent); }
.sub { color: var(--muted); font-size: .85rem; margin-top: 4px; }
.badge-unread {
  background: var(--accent); color: #1a1208; font: 600 .8rem Outfit, sans-serif;
  padding: .3rem .7rem; border-radius: 999px;
}
.statusbar {
  display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center;
  color: var(--muted); font-size: .88rem; margin-bottom: 12px;
}
.pulse {
  width: 9px; height: 9px; border-radius: 50%; background: var(--muted);
  display: inline-block; vertical-align: middle; margin-right: 6px;
}
.pulse.on { background: var(--ok); box-shadow: 0 0 0 0 rgb(61 154 106 / 45%); animation: pulse 2s infinite; }
.pulse.busy { background: var(--accent); }
@keyframes pulse {
  0% { box-shadow: 0 0 0 0 rgb(61 154 106 / 45%); }
  70% { box-shadow: 0 0 0 8px rgb(61 154 106 / 0%); }
  100% { box-shadow: 0 0 0 0 rgb(61 154 106 / 0%); }
}
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 10px 0 14px; }
.btn {
  appearance: none; border: 0; cursor: pointer;
  font: 600 .85rem Outfit, sans-serif;
  padding: .55rem .9rem; border-radius: 10px;
  background: var(--accent); color: #1a1208;
}
.btn.secondary { background: var(--chip); color: var(--text); border: 1px solid var(--line); }
.btn:disabled { opacity: .45; cursor: not-allowed; }
select, label.filter {
  font-size: .85rem; color: var(--muted);
}
select {
  background: var(--chip); color: var(--text); border: 1px solid var(--line);
  border-radius: 8px; padding: .4rem .55rem;
}
.err { color: var(--danger); font-size: .88rem; margin: 6px 0; }
.list { display: flex; flex-direction: column; gap: 10px; }
.card {
  background: color-mix(in srgb, var(--panel) 92%, transparent);
  border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px;
}
.card.new { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); }
.card-top { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 6px; }
.chip {
  display: inline-block; padding: 2px 8px; border-radius: 999px;
  background: var(--chip); font-size: .72rem; color: var(--muted);
}
.chip.new { background: color-mix(in srgb, var(--accent) 28%, var(--chip)); color: var(--accent); }
.time { margin-left: auto; color: var(--muted); font-size: .78rem; font-variant-numeric: tabular-nums; }
.card h3 { font-family: Outfit, sans-serif; font-size: 1.02rem; margin: 0 0 4px; font-weight: 600; }
.card h3 a { color: var(--text); text-decoration: none; }
.card h3 a:hover { color: var(--accent); }
.meta { color: var(--muted); font-size: .88rem; margin: 0 0 6px; }
.summary { color: var(--muted); font-size: .86rem; margin: 0; line-height: 1.4; }
.actions { margin-top: 8px; }
.linkish {
  appearance: none; background: none; border: 0; color: var(--accent);
  font: 600 .82rem Outfit, sans-serif; cursor: pointer; padding: 0;
}
.empty { color: var(--muted); padding: 28px 8px; text-align: center; }
${embed ? '.standalone-only { display: none; }' : ''}
</style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div>
        <h1 class="brand">Naymi <span>Monitor</span></h1>
        <div class="sub">Живая лента фидов · очередь pipeline обновляется тем же Watcher</div>
      </div>
      <div id="unreadBadge" hidden class="badge-unread"></div>
    </div>
    <div class="statusbar" id="statusBar">
      <span><span class="pulse" id="pulse"></span><span id="runLabel">—</span></span>
      <span id="lastLabel">—</span>
      <span id="tgLabel">—</span>
    </div>
    <div class="row">
      <button type="button" class="btn" id="btnStart" onclick="startWatch()">Старт</button>
      <button type="button" class="btn secondary" id="btnStop" onclick="stopWatch()">Стоп</button>
      <button type="button" class="btn secondary" id="btnTick" onclick="tickNow()">Проверить сейчас</button>
      <button type="button" class="btn secondary" onclick="markAll()">Прочитать все</button>
      <label class="filter">Источник
        <select id="srcFilter" onchange="render()"></select>
      </label>
      <label class="filter"><input type="checkbox" id="onlyNew" onchange="render()"/> только новые</label>
      <label class="filter"><input type="checkbox" id="soundOn"/> звук</label>
    </div>
    <div class="err" id="errBox" hidden></div>
    <div class="list" id="list"></div>
  </div>
<script>
const POLL_MS = 8000;
let state = { jobs: [], watcher: {}, unreadCount: 0 };
let prevUnread = 0;

async function api(path, opts) {
  const r = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.statusText || 'HTTP ' + r.status);
  return data;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[c]);
}

function since(iso) {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return esc(iso);
  const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (sec < 60) return sec + ' с';
  if (sec < 3600) return Math.floor(sec / 60) + ' мин';
  if (sec < 86400) return Math.floor(sec / 3600) + ' ч';
  return Math.floor(sec / 86400) + ' д';
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.frequency.value = 880; g.gain.value = 0.04;
    o.start(); o.stop(ctx.currentTime + 0.12);
  } catch (_) {}
}

function fillSources() {
  const sel = document.getElementById('srcFilter');
  const cur = sel.value || '';
  const sources = [...new Set(state.jobs.map(j => j.source).filter(Boolean))].sort();
  sel.innerHTML = '<option value="">все</option>' +
    sources.map(s => '<option value="' + esc(s) + '"' + (s === cur ? ' selected' : '') + '>' + esc(s) + '</option>').join('');
}

function render() {
  const onlyNew = document.getElementById('onlyNew').checked;
  const src = document.getElementById('srcFilter').value;
  const jobs = state.jobs.filter(j =>
    (!src || j.source === src) && (!onlyNew || j.unread)
  );
  const list = document.getElementById('list');
  if (!jobs.length) {
    list.innerHTML = '<div class="empty">Пока нет вакансий в ленте. Запустите Watcher или дождитесь цикла.</div>';
  } else {
    list.innerHTML = jobs.map(j => \`
      <article class="card\${j.unread ? ' new' : ''}" data-id="\${esc(j.id)}">
        <div class="card-top">
          <span class="chip">\${esc(j.source || '—')}</span>
          \${j.unread ? '<span class="chip new">новое</span>' : ''}
          <span class="time">\${since(j.scannedAt || j.postedAt)}</span>
        </div>
        <h3><a href="\${esc(j.url)}" target="_blank" rel="noreferrer">\${esc(j.title || j.url)}</a></h3>
        <p class="meta"><strong>\${esc(j.company || '—')}</strong></p>
        \${j.summary ? '<p class="summary">' + esc(j.summary) + '</p>' : ''}
        \${j.unread ? '<div class="actions"><button type="button" class="linkish" onclick="markOne(\\'' + encodeURIComponent(j.id) + '\\')">прочитано</button></div>' : ''}
      </article>\`).join('');
  }
  const badge = document.getElementById('unreadBadge');
  if (state.unreadCount > 0) {
    badge.hidden = false;
    badge.textContent = state.unreadCount + ' новых';
    document.title = '(' + state.unreadCount + ') Naymi Monitor';
  } else {
    badge.hidden = true;
    document.title = 'Naymi Monitor';
  }
}

function paintStatus() {
  const w = state.watcher || {};
  const pulse = document.getElementById('pulse');
  pulse.className = 'pulse' + (w.busy ? ' busy' : w.running ? ' on' : '');
  document.getElementById('runLabel').textContent = w.busy
    ? 'скан…'
    : w.running
      ? ('Watcher · каждые ' + (w.intervalMin || '?') + ' мин')
      : 'Watcher остановлен';
  document.getElementById('lastLabel').textContent = w.lastRunAt
    ? ('последний: ' + since(w.lastRunAt) + ' назад' + (w.lastAdded ? ' · +' + w.lastAdded : ''))
    : 'ещё не сканировал';
  document.getElementById('tgLabel').textContent = w.telegramConfigured
    ? 'Telegram OK'
    : 'Telegram не настроен';
  // Старт прячем при running — иначе оранжевая кнопка выглядит «активной»
  document.getElementById('btnStart').hidden = !!w.running;
  document.getElementById('btnStop').disabled = !w.running;
  document.getElementById('btnTick').disabled = !!w.busy;
  const err = document.getElementById('errBox');
  if (w.lastError) { err.hidden = false; err.textContent = w.lastError; }
  else { err.hidden = true; err.textContent = ''; }
}

async function refresh() {
  const data = await api('/api/monitor');
  if (document.getElementById('soundOn').checked && data.unreadCount > prevUnread) beep();
  prevUnread = data.unreadCount || 0;
  state = data;
  fillSources();
  paintStatus();
  render();
}

async function startWatch() {
  await api('/api/watcher/start', { method: 'POST', body: '{}' });
  await refresh();
}
async function stopWatch() {
  await api('/api/watcher/stop', { method: 'POST', body: '{}' });
  await refresh();
}
async function tickNow() {
  document.getElementById('btnTick').disabled = true;
  try {
    await api('/api/watcher/tick', { method: 'POST', body: '{}' });
  } finally {
    await refresh();
  }
}
async function markOne(encId) {
  const id = decodeURIComponent(encId);
  await api('/api/monitor/read', { method: 'POST', body: JSON.stringify({ ids: [id] }) });
  await refresh();
}
async function markAll() {
  await api('/api/monitor/read', { method: 'POST', body: JSON.stringify({ all: true }) });
  await refresh();
}

refresh().catch(e => {
  document.getElementById('errBox').hidden = false;
  document.getElementById('errBox').textContent = e.message;
});
setInterval(() => {
  if (document.hidden) return;
  refresh().catch(() => {});
}, POLL_MS);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh().catch(() => {});
});
</script>
</body>
</html>`;
}
