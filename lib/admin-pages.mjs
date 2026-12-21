/**
 * Admin UI pages: home (operations) + /settings (all configuration).
 */

const CSS = `
:root {
  --bg: #0f1419;
  --panel: #171d25;
  --line: #2a3441;
  --text: #e8eef5;
  --muted: #8b9bb0;
  --accent: #e8a23a;
  --accent2: #3d9a6a;
  --danger: #d45454;
  --chip: #243041;
}
* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh;
  font-family: "Source Sans 3", system-ui, sans-serif;
  color: var(--text);
  background:
    radial-gradient(1200px 600px at 10% -10%, #1a2838 0%, transparent 55%),
    radial-gradient(900px 500px at 100% 0%, #2a1f12 0%, transparent 50%),
    var(--bg);
}
h1,h2,h3 { font-family: Outfit, sans-serif; font-weight: 700; margin: 0 0 .5rem; }
/* На всю ширину окна — логи/очередь читаются удобнее на широком мониторе */
.wrap {
  max-width: none;
  margin: 0;
  padding: 20px 28px 60px;
  width: 100%;
  box-sizing: border-box;
}
/*
 * Правая колонка (Watcher / Скан) уже — очередь шире.
 * 300px потолок: больше места под 11 колонок таблицы.
 */
.grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(200px, 300px);
  gap: 14px;
}
.col-main { min-width: 0; }
@media (max-width: 1100px) {
  .grid { grid-template-columns: 1fr; }
}
/* Очередь: вертикальный + горизонтальный скролл, колонки не давятся друг другом */
.table-wrap {
  max-height: min(75vh, 920px);
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 10px;
}
/* Фиксированная раскладка + min-width: узким колонкам хватает места, лишнее — scroll */
.table-wrap table.queue-table {
  table-layout: fixed;
  width: 100%;
  min-width: 1320px; /* +CV/PDF шире под полный набор кнопок */
  border-collapse: collapse;
}
.queue-table col.col-chk { width: 32px; }
#pendingBody td.chk-cell {
  text-align: center;
  white-space: nowrap;
  vertical-align: middle;
}
/* Скан / Опубл. / Источник — уже колонки (воздух между ними убираем ниже) */
.queue-table col.col-scan { width: 76px; }
.queue-table col.col-posted { width: 38px; }
.queue-table col.col-src { width: 58px; }
.queue-table col.col-place { width: 11%; }
.queue-table col.col-co { width: 12%; }
/* Узкая колонка с иконкой «описание вакансии» между Компания и Роль */
.queue-table col.col-desc { width: 36px; }
/* Отметка «просмотрено» — глаз рядом с описанием */
.queue-table col.col-viewed { width: 36px; }
.queue-table col.col-role { width: 19%; }
.queue-table col.col-url { width: 56px; }
.queue-table col.col-tok { width: 56px; }
.queue-table col.col-cost { width: 52px; }
/* CV/PDF: шире — полный набор CV + Ответить + PDF/HTML/✕ (~225px контента) */
.queue-table col.col-cv { width: 220px; }
#pendingBody td.desc-cell {
  text-align: center;
  white-space: nowrap;
  overflow: visible;
}
/* Кнопка-иконка: открыть модалку с кратким описанием */
button.vac-desc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: var(--muted);
  cursor: pointer;
  line-height: 1;
}
button.vac-desc-btn:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.28);
  background: rgba(255, 255, 255, 0.08);
}
button.vac-desc-btn svg {
  width: 14px;
  height: 14px;
  display: block;
}
#pendingBody td.viewed-cell {
  text-align: center;
  white-space: nowrap;
  overflow: visible;
  vertical-align: middle;
}
/* Кнопка-глаз: вкл/выкл «уже смотрел» */
button.vac-viewed-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: var(--muted);
  cursor: pointer;
  line-height: 1;
  opacity: 0.55;
}
button.vac-viewed-btn:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.28);
  background: rgba(255, 255, 255, 0.08);
  opacity: 1;
}
/* Ярко-зелёный глаз — вакансия уже просмотрена */
button.vac-viewed-btn.on {
  color: #22c55e;
  opacity: 1;
  background: color-mix(in srgb, #22c55e 22%, transparent);
  border-color: color-mix(in srgb, #22c55e 55%, transparent);
}
button.vac-viewed-btn svg {
  width: 14px;
  height: 14px;
  display: block;
}
/* Строка уже просмотренной вакансии — чуть приглушена */
#pendingBody tr.row-viewed td.co,
#pendingBody tr.row-viewed td.role,
#pendingBody tr.row-viewed td.place,
#pendingBody tr.row-viewed td.src {
  opacity: 0.62;
}
/* Модалка описания вакансии — больше места под полный сниппет */
#vacDescModal .vac-desc-panel {
  max-width: 640px;
  margin: 8vh auto 0;
}
#vacDescModal .vac-desc-body {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.5;
  font-size: 0.92rem;
  max-height: 65vh;
  overflow: auto;
}
td.date {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  font-size: .78rem;
}
td.src { white-space: nowrap; overflow: hidden; }
/* Компания / роль / локация — ellipsis, полный текст в title */
#pendingBody td.co,
#pendingBody td.role,
#pendingBody td.place {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#pendingBody td.place {
  font-size: .78rem;
  color: var(--muted);
}
#pendingBody td.url-cell {
  white-space: nowrap;
  overflow: hidden;
}
/* Клик по «пустому» месту строки = toggle галочки */
/* Фикс. высота строки — нужна для виртуального скролла («Показать → все»).
   Должна совпадать с PENDING_ROW_H в JS, иначе скролл «прыгает».
   Шрифты/кнопки — как в общей таблице, без уменьшения. */
#pendingBody tr.pending-row {
  height: 32px;
  max-height: 32px;
  cursor: pointer;
}
#pendingBody tr.pending-row > td {
  height: 32px;
  max-height: 32px;
  padding-top: 0;
  padding-bottom: 0;
  overflow: hidden;
  vertical-align: middle;
}
#pendingBody tr.pending-row:hover {
  background: rgba(255, 255, 255, 0.04);
}
/* Spacer-строки виртуального списка (высота = невидимые ряды) */
#pendingBody tr.virt-pad > td {
  padding: 0 !important;
  border: none !important;
  line-height: 0;
  font-size: 0;
}
.table-wrap th.cv-head,
#pendingBody td.cv-cell {
  white-space: nowrap;
  overflow: hidden;
  /* Почти без боковых отступов — чтобы кнопки не обрезались */
  padding-left: 1px;
  padding-right: 1px;
}
.watch-on { color: var(--accent2); font-weight: 700; }
.top { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 24px; flex-wrap: wrap; }
.brand { font-size: 1.7rem; letter-spacing: -.02em; }
.brand span { color: var(--accent); }
.sub { color: var(--muted); font-size: .95rem; }
.nav a {
  display: inline-block; padding: .55rem 1rem; border-radius: 10px; text-decoration: none;
  font: 600 .9rem Outfit, sans-serif; margin-left: 6px;
  background: var(--chip); color: var(--text); border: 1px solid var(--line);
}
.nav a.active { background: var(--accent); color: #1a1208; border-color: transparent; }
.card {
  background: color-mix(in srgb, var(--panel) 92%, transparent);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 18px;
  backdrop-filter: blur(8px);
  margin-bottom: 16px;
}
.card h2 { font-size: 1.1rem; }
.muted { color: var(--muted); font-size: .88rem; }
.row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 12px 0; }
.source-filter-row { margin-top: 0; margin-bottom: 10px; }
.source-chips { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; max-width: min(100%, 920px); }
.source-chips label { font-size: .82rem; cursor: pointer; white-space: nowrap; user-select: none; }
.source-chips input { margin-right: 4px; vertical-align: middle; }
.btn {
  appearance: none; border: 0; cursor: pointer;
  font: 600 .9rem Outfit, sans-serif;
  padding: .65rem 1rem; border-radius: 10px;
  background: var(--accent); color: #1a1208;
}
.btn:hover { filter: brightness(1.05); }
.btn.secondary { background: var(--chip); color: var(--text); border: 1px solid var(--line); }
.btn.danger { background: var(--danger); color: #fff; }
.btn:disabled { opacity: .45; cursor: not-allowed; }
.btn.tiny {
  /* Ещё плотнее padding — больше места под компанию/роль слева */
  padding: .16rem .3rem; font-size: .66rem; border-radius: 5px;
  white-space: nowrap;
  flex: 0 0 auto;
}
td.cv-cell { white-space: nowrap; vertical-align: middle; }
/* Одна строка; gap 1px — только межкнопочные отступы уже */
.cv-actions {
  display: inline-flex;
  flex-wrap: nowrap;
  flex-direction: row;
  gap: 1px;
  align-items: center;
  white-space: nowrap;
  max-width: none;
}
/* В колонке CV/PDF кнопки чуть уже по горизонтали */
#pendingBody td.cv-cell .btn.tiny {
  padding: .12rem .22rem;
}
.cv-actions a.pdf-link {
  font-size: .66rem; font-weight: 700; max-width: 52px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  display: inline-flex; align-items: center; gap: 1px;
  padding: .12rem .18rem; border-radius: 5px;
  background: color-mix(in srgb, var(--accent) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
  color: var(--text); text-decoration: none; vertical-align: middle;
  flex: 0 0 auto;
}
.cv-actions a.pdf-link:hover { filter: brightness(1.08); }
.cv-actions a.html-link {
  font-size: .66rem; font-weight: 700;
  padding: .12rem .18rem; border-radius: 5px;
  background: color-mix(in srgb, var(--accent2) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent2) 40%, transparent);
  color: var(--text); text-decoration: none;
  flex: 0 0 auto;
  white-space: nowrap;
}
.cv-actions a.html-link:hover { filter: brightness(1.08); }
.btn.tiny.danger {
  background: transparent; color: var(--danger);
  border: 1px solid color-mix(in srgb, var(--danger) 55%, transparent);
  padding: .1rem .18rem;
}
.btn.tiny.danger:hover { background: color-mix(in srgb, var(--danger) 18%, transparent); }
/* «Ответить» = CV + автоотклик DOU / Jobico / Djinni / Work.ua (рядом с CV) */
.btn.tiny.apply {
  background: color-mix(in srgb, var(--accent2) 28%, transparent);
  color: var(--text);
  border: 1px solid color-mix(in srgb, var(--accent2) 50%, transparent);
}
.btn.tiny.apply:hover { filter: brightness(1.08); }
.cv-apply-badge {
  font-size: .6rem; font-weight: 700;
  padding: .1rem .26rem; border-radius: 4px;
  background: color-mix(in srgb, #3d9a5f 22%, transparent);
  border: 1px solid color-mix(in srgb, #3d9a5f 45%, transparent);
  color: var(--text);
  flex: 0 0 auto;
  white-space: nowrap;
}
/* Колонка статуса отправки резюме (✓ / ✗ / —) */
.queue-table col.col-apply { width: 40px; }
#pendingBody td.apply-cell {
  text-align: center;
  white-space: nowrap;
  overflow: visible;
}
span.apply-status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid transparent;
  line-height: 1;
}
span.apply-status svg {
  width: 14px;
  height: 14px;
  display: block;
}
span.apply-status.ok {
  color: #3d9a5f;
  background: color-mix(in srgb, #3d9a5f 16%, transparent);
  border-color: color-mix(in srgb, #3d9a5f 40%, transparent);
}
span.apply-status.fail {
  color: var(--danger, #d4534b);
  background: color-mix(in srgb, var(--danger, #d4534b) 14%, transparent);
  border-color: color-mix(in srgb, var(--danger, #d4534b) 40%, transparent);
}
span.apply-status.warn {
  color: #c9a227;
  background: color-mix(in srgb, #c9a227 14%, transparent);
  border-color: color-mix(in srgb, #c9a227 40%, transparent);
}
span.apply-status.none {
  color: var(--muted);
  opacity: 0.55;
}
/* Колонка выбора шаблона CV: три radio AI / PHP / DevOps */
/* 5 radio: AI / PHP / Ops / Py / Sup */
.queue-table col.col-tpl { width: 118px; }
#pendingBody td.tpl-cell {
  white-space: nowrap;
  overflow: visible;
  vertical-align: middle;
}
.tpl-radios {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  justify-content: center;
}
.tpl-radios label {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  margin: 0;
  cursor: pointer;
  font-size: 0.58rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--muted);
  line-height: 1;
  user-select: none;
}
.tpl-radios label:has(input:checked) {
  color: var(--text);
}
.tpl-radios input[type="radio"] {
  appearance: none;
  -webkit-appearance: none;
  width: 12px;
  height: 12px;
  margin: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.28);
  background: transparent;
  cursor: pointer;
  display: grid;
  place-content: center;
}
.tpl-radios input[type="radio"]::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  transform: scale(0);
  background: var(--accent2, #e8a317);
  transition: transform 0.08s ease-in;
}
.tpl-radios input[type="radio"]:checked {
  border-color: var(--accent2, #e8a317);
}
.tpl-radios input[type="radio"]:checked::before {
  transform: scale(1);
}
.cv-hint { font-size: .7rem; color: var(--muted); margin-top: 2px; }
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
@media (max-width: 960px) { .stats { grid-template-columns: 1fr 1fr; } }
.stat {
  background: var(--panel); border: 1px solid var(--line);
  border-radius: 12px; padding: 14px;
}
.stat b { display: block; font-family: Outfit; font-size: 1.4rem; }
.stat span { color: var(--muted); font-size: .8rem; }
/* Баланс OpenRouter — крупная цифра в первой плитке */
.stat.balance b { font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.stat.balance .bal-sub { display: block; margin-top: 4px; font-size: .72rem; color: var(--muted); }
td.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.pdf-table-wrap { max-height: 320px; overflow: auto; border: 1px solid var(--line); border-radius: 10px; }
table { width: 100%; border-collapse: collapse; font-size: .88rem; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
/* Очередь вакансий: уже горизонтальные отступы колонок (чекбокс / скан / опубл. / источник / …) */
.table-wrap table { font-size: .84rem; }
.table-wrap th,
.table-wrap td {
  padding: 5px 4px;
}
.table-wrap th:first-child,
.table-wrap td:first-child {
  padding-left: 6px;
  padding-right: 2px;
  width: 1%;
}
/* После общих padding: Скан / Опубл. / Источник — почти без горизонтальных отступов */
.table-wrap .queue-table th:nth-child(-n+3),
.table-wrap .queue-table td:nth-child(-n+3) {
  padding-left: 1px;
  padding-right: 1px;
}
.table-wrap .queue-table th:first-child,
.table-wrap .queue-table td:first-child {
  padding-left: 4px;
  padding-right: 1px;
  width: auto;
}
.table-wrap td.date { font-size: .78rem; }
.table-wrap .chip {
  padding: 1px 4px;
  font-size: .72rem;
}
/* Токены / Цена в очереди — компактно, как в нижнем блоке PDF */
.table-wrap td.num {
  font-size: .78rem;
  padding-left: 3px;
  padding-right: 3px;
  width: 1%;
}
th { position: sticky; top: 0; background: #1c2430; color: var(--muted); font-weight: 600; }
tr:hover td { background: #1a222d; }
a { color: var(--accent); }
.chip {
  display: inline-block; padding: 2px 8px; border-radius: 999px;
  background: var(--chip); font-size: .75rem; color: var(--muted);
}
.ok { color: var(--accent2); }
.err { color: var(--danger); }
.log {
  background: #0b1016; border: 1px solid var(--line); border-radius: 10px;
  padding: 10px; font-family: ui-monospace, Consolas, monospace;
  font-size: .78rem; white-space: pre-wrap; max-height: 220px; overflow: auto;
  color: #c5d0dc;
}
/* Окно «размышлений» — крупное по умолчанию, тянется за угол */
.log.think {
  height: min(72vh, 780px);
  max-height: none;
  min-height: 280px;
  resize: vertical;
  border-color: #3a4a2e;
  background: linear-gradient(180deg, #0e1410 0%, #0b1016 40%);
  color: #d5e0c8;
  line-height: 1.45;
  font-size: .82rem;
}
.log.think.expanded {
  height: min(88vh, 1100px);
  position: relative;
  z-index: 5;
}
.log-head {
  display: flex; justify-content: space-between; align-items: center;
  gap: 8px; margin: 0 0 6px; flex-wrap: wrap;
}
.log-head h3 { margin: 0; font-size: .95rem; }
.log-head .muted { font-size: .75rem; }
.log-head .btn.tiny { margin-left: auto; }
.checks label { display: inline-flex; gap: 6px; align-items: center; margin-right: 12px; font-size: .9rem; }
input[type="text"], input[type="password"], input[type="number"], textarea, select {
  width: 100%; background: #0f1520; border: 1px solid var(--line);
  color: var(--text); border-radius: 8px; padding: 8px 10px; font: inherit;
}
.field { margin: 8px 0; }
.field label { display: block; font-size: .8rem; color: var(--muted); margin-bottom: 4px; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.tab {
  appearance: none; border: 1px solid var(--line); background: var(--chip);
  color: var(--muted); border-radius: 8px; padding: 6px 10px; cursor: pointer;
  font: 600 .8rem Outfit, sans-serif;
}
.tab.active { color: var(--text); border-color: var(--accent); background: #2a2418; }
.editor {
  width: 100%; min-height: 280px; background: #0b1016; border: 1px solid var(--line);
  color: var(--text); border-radius: 10px; padding: 10px; font-family: ui-monospace, Consolas, monospace;
  font-size: .78rem; line-height: 1.45; resize: vertical;
}
.mode-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
@media (max-width: 720px) { .mode-grid { grid-template-columns: 1fr; } }
.report-view {
  background: #0b1016; border: 1px solid var(--line); border-radius: 10px;
  padding: 12px; max-height: 360px; overflow: auto; white-space: pre-wrap;
  font-family: ui-monospace, Consolas, monospace; font-size: .78rem; color: #c5d0dc;
}
.file-list button.linkish {
  appearance: none; background: none; border: 0; color: var(--accent);
  cursor: pointer; font: inherit; padding: 0; text-align: left;
}
.file-list div { margin: 4px 0; }
.file-list .file-row {
  display: flex; align-items: center; gap: 8px; justify-content: space-between;
}
.file-list .file-row > :first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.settings-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 960px) { .settings-grid { grid-template-columns: 1fr; } }
`;

function nav(active, embed) {
  if (embed) {
    // Inside portal iframe — keep only settings; portal bar owns Recruiter/Monitor tabs.
    return `
    <div class="nav row" style="margin:0">
      <a href="/settings" target="_blank" class="${active === 'settings' ? 'active' : ''}">Настройки ↗</a>
    </div>`;
  }
  return `
    <div class="nav row" style="margin:0">
      <a href="/" class="">Портал</a>
      <a href="/recruiter" class="${active === 'home' ? 'active' : ''}">Рекрутер</a>
      <a href="/#monitor" class="">Монитор</a>
      <a href="/settings" class="${active === 'settings' ? 'active' : ''}">Настройки</a>
    </div>`;
}

function shell({ title, active, body, script, embed = false }) {
  const embedCss = embed
    ? `.top { margin-bottom: 12px; } .brand { font-size: 1.25rem; } body { background: var(--bg); }`
    : '';
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700&family=Source+Sans+3:wght@400;600&display=swap" rel="stylesheet">
<style>${CSS}${embedCss}</style>
</head>
<body class="${embed ? 'embed' : ''}">
<div class="wrap">
  <div class="top">
    <div>
      <div class="brand">Naymi <span>${embed ? 'Recruiter' : 'Admin'}</span></div>
      <div class="sub">${active === 'settings' ? 'Все параметры · cookies · модель · фиды · документы' : 'Очередь · скан · анализ · отклик'}</div>
    </div>
    ${nav(active, embed)}
  </div>
  ${body}
</div>
<script>
async function api(path, opts) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
  return data;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
${script}
</script>
</body>
</html>`;
}

/** Main operations dashboard. Pass embed=true when loaded inside the portal iframe. */
export function pageHome({ embed = false } = {}) {
  const body = `
  <div class="stats" id="stats"></div>
  <div class="grid">
    <div class="col-main">
      <div class="card">
        <h2>Очередь pipeline</h2>
        <p class="muted">Вакансии из <code>data/pipeline.md</code>. Новые пишет встроенный <a href="/monitor" target="_blank">Monitor / Watcher</a>; список обновляется сам. Кнопка <b>CV</b> — резюме под JD. Промпты <b>AI</b> / <b>PHP</b> / <b>DevOps</b> / <b>Python</b> / <b>Support</b> — в <a href="/settings">Настройки</a>.</p>
        <div class="row">
          <label class="muted" style="margin:0">Промпт (LLM)
            <select id="cvPromptPick" style="width:auto;display:inline-block;margin-left:6px" title="Какой system-промпт отправить в OpenRouter">
              <option value="auto">auto (по JD)</option>
              <option value="ai">AI Backend</option>
              <option value="php">PHP Backend</option>
              <option value="devops">DevOps</option>
              <option value="python">Python</option>
              <option value="support">Support</option>
            </select>
          </label>
          <label class="muted" style="margin:0">HTML-шаблон
            <select id="cvTemplatePick" style="width:auto;display:inline-block;margin-left:6px">
              <option value="auto">auto (по промпту / JD)</option>
              <option value="ai">AI Backend HTML</option>
              <option value="php">PHP Backend HTML</option>
              <option value="devops">DevOps HTML</option>
              <option value="python">Python HTML</option>
              <option value="support">Support HTML</option>
            </select>
          </label>
          <label class="muted" style="margin:0" title="Сколько вакансий держать в памяти. Таблица виртуализирована — на экране только видимые строки.">Показать
            <select id="pendingLimitPick" style="width:auto;display:inline-block;margin-left:6px" onchange="setPendingLimit(this.value)">
              <option value="50">50</option>
              <option value="100">100</option>
              <option value="200" selected>200</option>
              <option value="300">300</option>
              <option value="500">500</option>
              <option value="1000">1000</option>
              <option value="2000">2000</option>
              <option value="0">все</option>
            </select>
          </label>
          <button class="btn" id="btnApplySelected" type="button" onclick="applySelected()" title="CV + отклик: DOU, Jobico, Djinni, Work.ua, Robota, Happy Monday">Ответить выбранным</button>
          <button class="btn secondary" onclick="removeSelected()">Удалить выбранные</button>
          <button class="btn danger" onclick="clearAllPending()">Очистить очередь</button>
        </div>
        <div class="row place-filter-row">
          <label class="muted" style="margin:0" title="Поиск по локации: город, страна, remote / дистанційно">
            Локация
            <input type="text" id="placeFilterText" placeholder="Київ, Україна, remote…" autocomplete="off"
              style="width:220px;display:inline-block;margin-left:6px" oninput="onPlaceFilterInput()"/>
          </label>
          <label class="muted" style="margin:0" title="Локации, которые есть в очереди">
            Из списка
            <select id="placeFilterPick" style="width:auto;max-width:240px;display:inline-block;margin-left:6px"
              onchange="onPlaceFilterPick()">
              <option value="">Все локации</option>
            </select>
          </label>
          <button class="btn secondary" type="button" onclick="resetPlaceFilter()" title="Сбросить только фильтр локации">Сбросить локацию</button>
        </div>
        <div class="row source-filter-row">
          <span class="muted" title="Снять галочку — скрыть вакансии с этого источника в таблице">Источники</span>
          <div id="sourceFilterBox" class="source-chips muted">—</div>
          <button class="btn secondary" type="button" onclick="resetSourceFilter()" title="Показать все источники">Все источники</button>
          <button class="btn secondary" type="button" onclick="resetQueueFilters()" title="Сбросить фильтры локации и источников">Сбросить фильтры</button>
          <span class="muted" id="queueFilterInfo" style="margin-left:auto"></span>
        </div>
        <div class="table-wrap" id="pendingTableWrap">
          <table class="queue-table">
            <!-- Ширины колонок: см. CSS col.col-* — чтобы Скан/CV/Источник не сжимались -->
            <colgroup>
              <col class="col-scan"/>
              <col class="col-posted"/>
              <col class="col-src"/>
              <col class="col-place"/>
              <col class="col-co"/>
              <col class="col-chk"/>
              <col class="col-desc"/>
              <col class="col-viewed"/>
              <col class="col-role"/>
              <col class="col-url"/>
              <col class="col-tok"/>
              <col class="col-cost"/>
              <col class="col-apply"/>
              <col class="col-tpl"/>
              <col class="col-cv"/>
            </colgroup>
            <thead><tr>
              <th title="Дата/время скана">Скан</th>
              <th title="Дата публикации">Опубл.</th>
              <th>Источник</th>
              <th title="Город, страна или дистанционно">Локация</th>
              <th>Компания</th>
              <th title="Отметить вакансию для «Ответить выбранным»">
                <input type="checkbox" id="chkAll" onchange="toggleAll(this.checked)"/>
              </th>
              <th title="Краткое описание вакансии">Опис.</th>
              <th title="Отметить, что вакансию уже смотрели (клик = вкл/выкл)">Смотр.</th>
              <th>Роль</th><th>URL</th>
              <th title="totalTokens из OpenRouter (как в таблице PDF внизу)">Токены</th>
              <th title="costUsd из OpenRouter (как в таблице PDF внизу)">Цена</th>
              <th title="Удалось ли отправить резюме (кнопка «Ответить»)">Откл.</th>
              <th title="Шаблон ответа на эту вакансию: AI / PHP / DevOps (пусто = auto сверху)">Шаблон</th>
              <th class="cv-head">CV / PDF</th>
            </tr></thead>
            <tbody id="pendingBody"></tbody>
          </table>
        </div>
        <p class="muted" id="pendingCapHint" style="margin-top:8px"></p>
        <div id="cvTailorBox" style="display:none;margin-top:10px">
          <div class="log-head">
            <h3>Лог CV · размышления модели</h3>
            <span class="muted" id="cvTailorMeta">—</span>
            <button type="button" class="btn tiny secondary" onclick="toggleThinkLog('cvTailorLog',this)">⛶ шире</button>
          </div>
          <div class="log think" id="cvTailorLog">—</div>
        </div>
      </div>

      <!-- Cursor Agent / Трекер / Отчёты убраны: очередь + CV→PDF + Watcher/скан. -->
    </div>

    <div>
      <div class="card">
        <h2>Watcher + Telegram</h2>
        <p class="muted">Интервал и токены — в <a href="/settings">Настройки</a>.</p>
        <div class="row">
          <button class="btn" id="btnWatchStart" onclick="watchStart()">▶ Старт</button>
          <button class="btn secondary" id="btnWatchStop" onclick="watchStop()">⏹ Стоп</button>
          <button class="btn secondary" onclick="telegramTest()">Тест TG</button>
        </div>
        <div id="watchStatus" class="muted">—</div>
        <p class="muted" style="margin:8px 0 4px">Лог Watcher (ошибки источников · ✗):</p>
        <div class="log" id="watchLog" style="max-height:280px">—</div>
        <div id="watchErrors" class="muted" style="margin-top:8px;font-size:.82rem"></div>
      </div>

      <div class="card">
        <h2>Скан UA</h2>
        <p class="muted" id="scanAuthHint">Категории и cookies — в <a href="/settings">Настройки</a>.</p>
        <p class="muted" style="margin:8px 0 4px">Источники (из настроек → <code>ua-feeds.yml</code>):</p>
        <div id="scanSourcesHint" class="muted" style="margin-bottom:10px;font-size:.85rem">—</div>
        <div class="row">
          <button class="btn" id="btnUa" onclick="scanUa()">Сканировать UA</button>
        </div>
        <p class="muted" style="margin:8px 0 4px">Лог скана (живой HTTP · время · доска). Полный dump — «Расширенный лог» в Настройках:</p>
        <div class="log" id="scanLog" style="max-height:420px">Готово.</div>
      </div>

      <div class="card">
        <h2>Профиль</h2>
        <div id="profileBox" class="muted">…</div>
        <p class="muted" style="margin-top:8px"><a href="/settings">Редактировать cv / profile →</a></p>
      </div>
    </div>
  </div>

  <!-- Внизу: все сгенерированные PDF + токены/цена OpenRouter за генерацию -->
  <div class="card" id="pdfCostCard">
    <h2>Сгенерированные PDF</h2>
    <p class="muted">Цена и токены — из ответа OpenRouter при кнопке <b>CV</b>. HTML — тот же файл, из которого Playwright делает PDF. Старые без учёта покажут «—».</p>
    <div class="pdf-table-wrap">
      <table>
        <thead><tr>
          <th>Дата</th><th>PDF</th><th>Компания / роль</th><th>Модель</th>
          <th>Токены</th><th>Цена</th><th></th>
        </tr></thead>
        <tbody id="pdfCostBody"><tr><td colspan="7" class="muted">Загрузка…</td></tr></tbody>
      </table>
    </div>
    <p class="muted" id="pdfCostSum" style="margin-top:8px"></p>
  </div>

  <!-- Модалка: полный лог OpenRouter (request/response) -->
  <div id="orLogModal" style="display:none;position:fixed;inset:0;z-index:40;background:rgba(0,0,0,.55);padding:24px;overflow:auto">
    <div class="card" style="max-width:960px;margin:0 auto;max-height:90vh;display:flex;flex-direction:column">
      <div class="row" style="justify-content:space-between;margin-top:0">
        <h2 style="margin:0">Лог OpenRouter</h2>
        <button type="button" class="btn secondary" onclick="closeOrLog()">Закрыть</button>
      </div>
      <p class="muted" id="orLogMeta" style="margin:8px 0">—</p>
      <pre class="log think" id="orLogBody" style="flex:1;margin:0;min-height:40vh">—</pre>
    </div>
  </div>

  <!-- Модалка: краткое описание вакансии (колонка между Компания и Роль) -->
  <div id="vacDescModal" style="display:none;position:fixed;inset:0;z-index:45;background:rgba(0,0,0,.55);padding:24px;overflow:auto" onclick="if(event.target===this)closeVacancyDesc()">
    <div class="card vac-desc-panel">
      <div class="row" style="justify-content:space-between;margin-top:0;gap:12px;align-items:flex-start">
        <div style="min-width:0">
          <h2 id="vacDescTitle" style="margin:0;font-size:1.05rem;line-height:1.35">—</h2>
          <p class="muted" id="vacDescMeta" style="margin:6px 0 0">—</p>
        </div>
        <button type="button" class="btn secondary" onclick="closeVacancyDesc()">Закрыть</button>
      </div>
      <p class="vac-desc-body" id="vacDescBody" style="margin-top:14px">—</p>
      <p style="margin:14px 0 0">
        <a id="vacDescLink" href="#" target="_blank" rel="noreferrer">Открыть вакансию</a>
      </p>
    </div>
  </div>`;

  const script = `
function hostFromUrl(u) {
  try { return new URL(u).hostname.replace(/^www\\./,''); } catch { return ''; }
}
/** localStorage: url → 'ai'|'php'|'devops'|'python'|'support' (ручной шаблон строки). */
const ROW_TPL_LS_KEY = 'naymi-row-tpl-v1';
const ROW_TPL_IDS = new Set(['ai', 'php', 'devops', 'python', 'support']);
function loadRowTplMap() {
  try {
    const j = JSON.parse(localStorage.getItem(ROW_TPL_LS_KEY) || '{}');
    return j && typeof j === 'object' ? j : {};
  } catch {
    return {};
  }
}
function saveRowTplChoice(url, value) {
  if (!url) return;
  const m = loadRowTplMap();
  const v = String(value || '').toLowerCase();
  if (!v || v === 'auto') delete m[url];
  else m[url] = v;
  try {
    localStorage.setItem(ROW_TPL_LS_KEY, JSON.stringify(m));
  } catch {
    /* quota */
  }
}
function getSavedRowTpl(url) {
  const v = String(loadRowTplMap()[url] || '').toLowerCase();
  return ROW_TPL_IDS.has(v) ? v : '';
}
/** Смена radio в колонке «Шаблон» — пишем выбор в localStorage. */
function onRowTplChange(input) {
  const url = input?.getAttribute('data-url') || '';
  if (!url || !input.checked) return;
  saveRowTplChoice(url, input.value);
}
/**
 * Повторный клик по уже выбранному radio снимает выбор → снова auto (глобальные селекты).
 */
function onRowTplClick(input) {
  if (!input) return;
  if (input.dataset.wasChecked === '1') {
    input.checked = false;
    input.dataset.wasChecked = '';
    saveRowTplChoice(input.getAttribute('data-url') || '', '');
    return;
  }
  // Сбросить флаг у соседей группы, отметить текущий после change
  const name = input.name;
  document.querySelectorAll('input[name="' + name + '"]').forEach((el) => {
    el.dataset.wasChecked = '';
  });
  setTimeout(() => {
    if (input.checked) input.dataset.wasChecked = '1';
  }, 0);
}
/** HTML radio AI/PHP/Ops/Py/Sup для строки вакансии. */
function rowTplRadiosHtml(url, idx) {
  const saved = getSavedRowTpl(url);
  const name = 'rowtpl-' + idx;
  const u = esc(url);
  const mk = (val, letter, title) => {
    const checked = saved === val ? ' checked' : '';
    const was = saved === val ? ' data-was-checked="1"' : '';
    return '<label title="' + esc(title) + '">' +
      '<input type="radio" class="rowTpl" name="' + name + '" value="' + val + '"' +
      ' data-url="' + u + '"' + checked + was +
      ' onclick="event.stopPropagation(); onRowTplClick(this)"' +
      ' onchange="onRowTplChange(this)"/>' +
      letter + '</label>';
  };
  return '<div class="tpl-radios" role="radiogroup" aria-label="Шаблон CV" onclick="event.stopPropagation()">' +
    mk('ai', 'AI', 'AI Backend') +
    mk('php', 'PHP', 'PHP Backend') +
    mk('devops', 'Ops', 'DevOps') +
    mk('python', 'Py', 'Python Developer') +
    mk('support', 'Sup', 'Technical Support') +
    '</div>';
}
/**
 * Шаблон/промпт для действия: radio строки → иначе глобальные селекты сверху.
 * @returns {{ template: string, prompt: string }}
 */
function resolveTplFromRow(el) {
  const tr = el && el.closest ? el.closest('tr') : null;
  const checked = tr && tr.querySelector('.tpl-radios input.rowTpl:checked');
  if (checked && checked.value) {
    return { template: checked.value, prompt: checked.value };
  }
  return {
    template: document.getElementById('cvTemplatePick')?.value || 'auto',
    prompt: document.getElementById('cvPromptPick')?.value || 'auto',
  };
}
/**
 * Иконка статуса отправки резюме для колонки «Откл.».
 * ok: sent/already · fail: error/cf/login · warn: external · none: ещё не пробовали
 */
function applyStatusIconHtml(cv) {
  const st = String((cv && cv.applyStatus) || '').toLowerCase();
  const portal = (cv && cv.applyPortal) || '';
  const at = (cv && cv.appliedAt) || '';
  const detail = (cv && cv.applyDetail) || '';
  const tipParts = [];
  if (st) tipParts.push(st);
  if (portal) tipParts.push(portal);
  if (at) tipParts.push(at);
  if (detail) tipParts.push(detail);
  const tip = tipParts.join(' · ') || 'Отклик ещё не отправляли';
  const svgOk = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
  const svgFail = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
  const svgWarn = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4"></path><circle cx="12" cy="17" r="0.75" fill="currentColor" stroke="none"></circle><path d="M10.3 4.3L2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z"></path></svg>';
  const svgNone = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8"></circle></svg>';
  if (st === 'sent' || st === 'already') {
    return '<span class="apply-status ok" title="' + esc(tip) + '" aria-label="Резюме отправлено">' + svgOk + '</span>';
  }
  if (st === 'external') {
    return '<span class="apply-status warn" title="' + esc(tip) + '" aria-label="Внешний отклик">' + svgWarn + '</span>';
  }
  if (st === 'error' || st === 'cf' || st === 'login' || st) {
    // Любой известный неуспешный статус (cf / login / error / …)
    return '<span class="apply-status fail" title="' + esc(tip || st) + '" aria-label="Отклик не удался">' + svgFail + '</span>';
  }
  return '<span class="apply-status none" title="' + esc(tip) + '" aria-label="Отклик не отправляли">' + svgNone + '</span>';
}
/** Локальное [HH:MM:SS] для строк, которые UI дописывает сам (не через API-лог). */
function stampCvUiLine(line) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const ts = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  return String(line ?? '')
    .split('\\n')
    .map((l) => (String(l).trim() === '' ? l : '[' + ts + '] ' + l))
    .join('\\n');
}
/** Раскрыть / вернуть окно размышлений (класс .expanded) */
function toggleThinkLog(id, btn) {
  const el = document.getElementById(id);
  if (!el) return;
  const on = el.classList.toggle('expanded');
  if (btn) btn.textContent = on ? '⛶ обычный' : '⛶ шире';
}
/** DOU-вакансия: кнопка «Ответить» (CV + автоотклик) для jobs.dou.ua. */
function isDouVacancy(it) {
  const src = String(it?.source || '').toLowerCase();
  if (src === 'dou') return true;
  try {
    const u = new URL(String(it?.url || ''));
    return /(^|\\.)jobs\\.dou\\.ua$/i.test(u.hostname) && /\\/vacancies\\//i.test(u.pathname);
  } catch { return false; }
}
/** Jobico-вакансия: кнопка «Ответить» для jobico.io/jobs/… */
function isJobicoVacancy(it) {
  const src = String(it?.source || '').toLowerCase();
  if (src === 'jobico') return true;
  try {
    const u = new URL(String(it?.url || ''));
    return /(^|\\.)jobico\\.io$/i.test(u.hostname) && /\\/jobs\\//i.test(u.pathname);
  } catch { return false; }
}
/** Djinni-вакансия: кнопка «Ответить» для djinni.co/jobs/… */
function isDjinniVacancy(it) {
  const src = String(it?.source || '').toLowerCase();
  if (src === 'djinni') return true;
  try {
    const u = new URL(String(it?.url || ''));
    return /(^|\\.)djinni\\.co$/i.test(u.hostname) && /\\/jobs\\/\\d+/i.test(u.pathname);
  } catch { return false; }
}
/** Work.ua-вакансия: кнопка «Ответить» для work.ua/jobs/{id}/ */
function isWorkUaVacancy(it) {
  const src = String(it?.source || '').toLowerCase();
  if (src === 'workua' || src === 'work.ua' || src === 'work') return true;
  try {
    const u = new URL(String(it?.url || ''));
    return /(^|\\.)work\\.ua$/i.test(u.hostname) && /\\/jobs\\/\\d+/i.test(u.pathname);
  } catch { return false; }
}
/** Robota.ua-вакансия: robota.ua|rabota.ua …/vacancy{id} */
function isRobotaUaVacancy(it) {
  const src = String(it?.source || '').toLowerCase();
  if (src === 'robotaua' || src === 'robota' || src === 'robota.ua' || src === 'rabota') return true;
  try {
    const u = new URL(String(it?.url || ''));
    return /(^|\\.)(robota|rabota)\\.ua$/i.test(u.hostname) && /\\/vacancy\\d+/i.test(u.pathname);
  } catch { return false; }
}
/** Happy Monday: happymonday.ua/jobs/{id} (часто внешний ATS → apply вернёт external) */
function isHappyMondayVacancy(it) {
  const src = String(it?.source || '').toLowerCase();
  if (src === 'happymonday' || src === 'happy monday' || src === 'happymon') return true;
  try {
    const u = new URL(String(it?.url || ''));
    return /(^|\\.)happymonday\\.ua$/i.test(u.hostname) && /\\/jobs\\/\\d+/i.test(u.pathname);
  } catch { return false; }
}
/** Портал, для которого есть автоотклик «Ответить». */
function applyPortalLabel(it) {
  if (isDouVacancy(it)) return 'DOU';
  if (isJobicoVacancy(it)) return 'Jobico';
  if (isDjinniVacancy(it)) return 'Djinni';
  if (isWorkUaVacancy(it)) return 'Work.ua';
  if (isRobotaUaVacancy(it)) return 'Robota.ua';
  if (isHappyMondayVacancy(it)) return 'Happy Monday';
  return '';
}
/**
 * Короткая подпись места: город, страна или «Дистанційно».
 * Длинные списки DOU (Київ, Харків, …, віддалено) сжимаются до первого города.
 * У старых строк без location удалённые доски всё равно помечаются как дистанционно.
 */
function placeLabel(it) {
  const raw = String((it && it.location) || '').replace(/\\s+/g, ' ').trim();
  const src = String((it && it.source) || '');
  const title = String((it && it.title) || '');
  const remoteRe = /remote|віддален|удаленн|дистанц|anywhere|worldwide|\\bwfh\\b|work from home|за кордоном/i;
  const countryRe = /^(ukraine|україна|украина|poland|polska|germany|deutschland|usa|uk|europe|європа|европа|worldwide|global)$/i;
  const remoteBoard = /^(WeWorkRemotely|RemoteCo|Wellfound)$/i.test(src);
  const reloc = !raw && title.match(/relocation to ([A-Za-z][A-Za-z \\-]{2,40})/i);
  if (reloc) return reloc[1].replace(/\\s+(required|only)$/i, '').trim();
  const isRemote = remoteBoard || remoteRe.test(raw) || remoteRe.test(title);
  const bits = raw.split(/[,;·]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  const cities = bits.filter(function (s) { return !remoteRe.test(s) && !countryRe.test(s); });
  const country = bits.find(function (s) { return countryRe.test(s); }) || '';
  if (isRemote && !cities.length) return 'Дистанційно';
  if (cities.length === 1 && isRemote) return cities[0] + ' · дистанційно';
  if (cities.length > 1 && isRemote) return cities[0] + ' +' + (cities.length - 1) + ' · дистанційно';
  if (cities.length === 1) return country ? (cities[0] + ', ' + country) : cities[0];
  if (cities.length > 1) return cities[0] + ' +' + (cities.length - 1);
  if (country) return country;
  if (raw) return raw.length > 42 ? raw.slice(0, 40) + '…' : raw;
  return '—';
}
/* Фильтры очереди: геолокация + источники (чекбоксы «показывать / скрыть»). */
let _pendingItems = [];
let _placeText = '';
let _placePick = '';
let _placeOptsSig = null;
let _placeTimer = null;
/** Ключи источников, снятые с галочки (скрыты из таблицы). Пусто = показываем всё. */
let _sourceDisabled = new Set();
let _sourceOptsSig = null;
const SOURCE_FILTER_ORDER = ['DOU','Djinni','Jobico','RobotaUa','WorkUa','HappyMonday','LinkedIn','JustJoin','NoFluff','Jooble','WeWorkRemotely','RemoteCo','Wellfound'];
const SOURCE_SHORT_LABELS = {
  RobotaUa: 'Robota', WorkUa: 'Work', HappyMonday: 'HappyMon', JustJoin: 'JustJoin', NoFluff: 'NoFluff',
  WeWorkRemotely: 'WWR', RemoteCo: 'Remote.co', Wellfound: 'Wellfound',
};
function itemSourceKey(it) {
  const src = String((it && it.source) || '').trim();
  if (src) return src;
  if (isDouVacancy(it)) return 'DOU';
  if (isJobicoVacancy(it)) return 'Jobico';
  return hostFromUrl(it && it.url) || '—';
}
function sourceShortLabel(key) {
  return SOURCE_SHORT_LABELS[key] || key;
}
function placeFilterActive() {
  return !!(_placeText.trim() || _placePick.trim());
}
function sourceFilterActive() {
  return _sourceDisabled.size > 0;
}
function queueFilterActive() {
  return placeFilterActive() || sourceFilterActive();
}
function placeSearchHaystack(it) {
  return (String((it && it.location) || '') + ' ' + placeLabel(it)).toLowerCase();
}
function matchesPlaceFilter(it) {
  const q = _placeText.trim().toLowerCase();
  const pick = _placePick.trim().toLowerCase();
  const hay = placeSearchHaystack(it);
  if (q && hay.indexOf(q) === -1) return false;
  if (pick && hay.indexOf(pick) === -1) return false;
  return true;
}
function matchesSourceFilter(it) {
  const key = itemSourceKey(it);
  return !_sourceDisabled.has(key);
}
/** Токены локации для выпадающего списка: город / страна / «Дистанційно». */
function placeOptionTokens(it) {
  const out = [];
  const remoteRe = /remote|віддален|удаленн|дистанц|anywhere|worldwide|\bwfh\b|work from home|за кордоном/i;
  const raw = String((it && it.location) || '').trim();
  if (raw) {
    raw.split(/[,;·]+/).forEach(function (s) {
      s = s.trim();
      // Синонимы remote (Remote / віддалено / за кордоном) — одним пунктом «Дистанційно».
      if (s && !remoteRe.test(s)) out.push(s);
    });
  }
  if (remoteRe.test(String((it && it.location) || '')) || /дистанц/i.test(placeLabel(it))) {
    if (out.indexOf('Дистанційно') === -1) out.push('Дистанційно');
  }
  if (!out.length) {
    const label = placeLabel(it);
    if (label && label !== '—') out.push(label);
  }
  return out;
}
function placeFilterOptions(items) {
  const map = new Map();
  (items || []).forEach(function (it) {
    placeOptionTokens(it).forEach(function (tok) {
      const key = tok.toLowerCase();
      const cur = map.get(key);
      if (cur) cur.count += 1;
      else map.set(key, { value: tok, count: 1 });
    });
  });
  return [...map.values()].sort(function (a, b) {
    return b.count - a.count || a.value.localeCompare(b.value, 'ru');
  });
}
function renderPlaceFilterOptions(items) {
  const sel = document.getElementById('placeFilterPick');
  if (!sel) return;
  const opts = placeFilterOptions(items);
  const sig = opts.map(function (o) { return o.value + ':' + o.count; }).join('|');
  if (sig === _placeOptsSig) return;
  _placeOptsSig = sig;
  const keep = _placePick;
  sel.innerHTML = '<option value="">Все локации</option>' + opts.map(function (o) {
    return '<option value="' + esc(o.value) + '">' + esc(o.value) + ' (' + o.count + ')</option>';
  }).join('');
  if (keep && !opts.some(function (o) { return o.value === keep; })) {
    const extra = document.createElement('option');
    extra.value = keep;
    extra.textContent = keep;
    sel.appendChild(extra);
  }
  sel.value = keep || '';
}
function updateQueueFilterInfo(total, shown) {
  const el = document.getElementById('queueFilterInfo');
  if (!el) return;
  if (!queueFilterActive()) {
    el.textContent = '';
    return;
  }
  const parts = [];
  if (placeFilterActive()) parts.push('локация');
  if (sourceFilterActive()) parts.push('источники');
  el.textContent = 'Найдено ' + shown + ' из ' + total + ' · фильтр: ' + parts.join(', ');
}
function sourceFilterOptions(items) {
  const map = new Map();
  (items || []).forEach(function (it) {
    const key = itemSourceKey(it);
    const cur = map.get(key);
    if (cur) cur.count += 1;
    else map.set(key, { key: key, count: 1 });
  });
  const orderIdx = function (k) {
    const i = SOURCE_FILTER_ORDER.indexOf(k);
    return i === -1 ? 999 : i;
  };
  return [...map.values()].sort(function (a, b) {
    return orderIdx(a.key) - orderIdx(b.key) || b.count - a.count || a.key.localeCompare(b.key, 'ru');
  });
}
function renderSourceFilterOptions(items) {
  const box = document.getElementById('sourceFilterBox');
  if (!box) return;
  const opts = sourceFilterOptions(items);
  const sig = opts.map(function (o) { return o.key + ':' + o.count; }).join('|');
  if (sig === _sourceOptsSig && box.querySelector('input[type=checkbox]')) return;
  _sourceOptsSig = sig;
  if (!opts.length) {
    box.innerHTML = '<span class="muted">нет вакансий</span>';
    return;
  }
  box.innerHTML = opts.map(function (o) {
    const on = !_sourceDisabled.has(o.key);
    const name = sourceShortLabel(o.key);
    return '<label title="' + esc(o.key) + '">' +
      '<input type="checkbox" data-src="' + esc(o.key) + '"' + (on ? ' checked' : '') +
      ' onchange="onSourceFilterChange()"/>' +
      esc(name) + ' (' + o.count + ')</label>';
  }).join('');
}
function saveSourceFilterState() {
  try {
    localStorage.setItem('naymiSourceDisabled', JSON.stringify([..._sourceDisabled]));
  } catch { /* private mode */ }
}
function onSourceFilterChange() {
  const box = document.getElementById('sourceFilterBox');
  _sourceDisabled = new Set();
  if (box) {
    box.querySelectorAll('input[type=checkbox][data-src]').forEach(function (cb) {
      if (!cb.checked) _sourceDisabled.add(cb.getAttribute('data-src') || '');
    });
  }
  _sourceDisabled.delete('');
  saveSourceFilterState();
  _queueSig = '';
  // Только локальный перерисов — без /api/status (иначе клик по чекбоксу ~2с лага)
  renderPending(_pendingItems);
}
function resetSourceFilter() {
  _sourceDisabled = new Set();
  saveSourceFilterState();
  const box = document.getElementById('sourceFilterBox');
  if (box) {
    box.querySelectorAll('input[type=checkbox][data-src]').forEach(function (cb) { cb.checked = true; });
  }
  _queueSig = '';
  renderPending(_pendingItems);
}
function restoreSourceFilter() {
  try {
    const raw = localStorage.getItem('naymiSourceDisabled');
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) _sourceDisabled = new Set(arr.filter(Boolean));
    }
  } catch { /* corrupt / private mode */ }
}
function resetQueueFilters() {
  resetPlaceFilter();
  resetSourceFilter();
}
function applyPlaceFilterState() {
  _placeText = document.getElementById('placeFilterText')?.value || '';
  _placePick = document.getElementById('placeFilterPick')?.value || '';
  try {
    localStorage.setItem('naymiPlaceFilterText', _placeText);
    localStorage.setItem('naymiPlaceFilterPick', _placePick);
  } catch { /* private mode */ }
  _queueSig = '';
  renderPending(_pendingItems);
}
function onPlaceFilterInput() {
  if (_placeTimer) clearTimeout(_placeTimer);
  // Дебаунс только локальной фильтрации — сеть не трогаем
  _placeTimer = setTimeout(function () {
    applyPlaceFilterState();
  }, 250);
}
function onPlaceFilterPick() {
  applyPlaceFilterState();
}
function resetPlaceFilter() {
  const t = document.getElementById('placeFilterText');
  const p = document.getElementById('placeFilterPick');
  if (t) t.value = '';
  if (p) p.value = '';
  applyPlaceFilterState();
}
function restorePlaceFilter() {
  try {
    _placeText = localStorage.getItem('naymiPlaceFilterText') || '';
    _placePick = localStorage.getItem('naymiPlaceFilterPick') || '';
  } catch { /* private mode */ }
  const t = document.getElementById('placeFilterText');
  if (t) t.value = _placeText;
}
/** Отфильтрованный список для таблицы + выбор галочек вне DOM (виртуальный скролл). */
let _pendingViewItems = [];
let _rowChkSelected = new Set();
const PENDING_ROW_H = 32; /* синхрон с CSS #pendingBody tr.pending-row */
const PENDING_VIRT_BUFFER = 12;
let _pendingVirtRange = { start: -1, end: -1 };
let _pendingScrollBound = false;
let _pendingRaf = 0;

/** HTML одной строки очереди (idx — индекс в _pendingViewItems). */
function pendingRowHtml(it, idx) {
  const cv = it.cv || null;
  const pdf = cv && cv.pdf ? cv.pdf : '';
  const htmlName = (cv && cv.html) ? cv.html : '';
  const htmlBit = htmlName && cv && cv.htmlOk
    ? \`<a class="html-link" href="/api/output/\${encodeURIComponent(htmlName)}"
         target="_blank" rel="noreferrer" title="Открыть HTML-шаблон">HTML</a>
       <a class="html-link" href="/api/output/\${encodeURIComponent(htmlName)}?download=1"
         download="\${esc(htmlName)}" title="Скачать HTML">⬇HTML</a>\`
    : '';
  const pdfBit = pdf
    ? \`<a class="pdf-link" href="/api/output/\${encodeURIComponent(pdf)}?download=1"
         download="\${esc(pdf)}" target="_blank" rel="noreferrer"
         title="\${esc(pdf)}">⬇ PDF</a>
       \${htmlBit}
       <button type="button" class="btn tiny danger" title="Удалить PDF и ссылку"
         data-url="\${esc(it.url)}" data-pdf="\${esc(pdf)}"
         onclick="deleteCvPdf(this)">✕</button>\`
    : (cv && cv.missingFile
      ? \`<span class="muted" title="файл пропал">нет файла</span>
         <button type="button" class="btn tiny danger" title="Убрать битую ссылку"
           data-url="\${esc(it.url)}" onclick="deleteCvPdf(this)">✕</button>\`
      : '');
  const applyStatusBit = applyStatusIconHtml(cv);
  const portalApply = applyPortalLabel(it);
  const applyBit = portalApply
    ? \`<button type="button" class="btn tiny apply"
          title="Сгенерировать CV и отправить отклик на \${portalApply}"
          data-url="\${esc(it.url)}"
          data-title="\${esc(it.title || '')}"
          data-company="\${esc(it.company || '')}"
          data-portal="\${portalApply}"
          onclick="applyFromBtn(this)">Ответить</button>\`
    : '';
  const tokHint = (cv && (cv.promptTokens != null || cv.completionTokens != null))
    ? ('in ' + fmtTokens(cv.promptTokens) + ' / out ' + fmtTokens(cv.completionTokens))
    : '';
  const tokCell = fmtTokens(cv && cv.totalTokens);
  const costCell = fmtUsd(cv && cv.costUsd);
  const alreadyApplied = !!(cv && (cv.applyStatus === 'sent' || cv.applyStatus === 'already'));
  const hasSummary = !!(it.hasSummary || (it.summary && String(it.summary).trim()));
  const descTitle = hasSummary ? 'Краткое описание' : 'Описание пока не сохранено (появится после скана)';
  const tplRadios = rowTplRadiosHtml(it.url, idx);
  const viewedAt = String(it.viewedAt || '').trim();
  const isViewed = !!viewedAt;
  const viewedTitle = isViewed
    ? ('Просмотрено · ' + viewedAt + ' · клик — снять')
    : 'Отметить как просмотренную';
  const viewedSvg = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
  const enc = encodeURIComponent(it.url);
  const checked = _rowChkSelected.has(enc) ? ' checked' : '';
  return \`
    <tr data-idx="\${idx}" class="pending-row\${isViewed ? ' row-viewed' : ''}" data-viewed="\${isViewed ? '1' : ''}">
      <td class="date" title="\${esc(it.scannedAt || '')}">\${esc(shortScanAt(it.scannedAt))}</td>
      <td class="date muted" title="\${esc(it.postedAt || '')}">\${esc(shortPostedAt(it.postedAt))}</td>
      <td class="src"><span class="chip">\${esc(it.source || hostFromUrl(it.url))}</span></td>
      <td class="place" title="\${esc(it.location || placeLabel(it))}">\${esc(placeLabel(it))}</td>
      <td class="co" title="\${esc(it.company || '')}">\${esc(it.company || '—')}</td>
      <td class="chk-cell"><input type="checkbox" class="rowChk" value="\${enc}"\${checked}
        data-title="\${esc(it.title || '')}"
        data-company="\${esc(it.company || '')}"
        data-portal="\${esc(portalApply)}"
        data-applied="\${alreadyApplied ? '1' : ''}"
        onchange="onRowChkChange(this)"
        title="\${portalApply ? ('Отметить для отклика · ' + portalApply) : 'Отметить (автоотклик: DOU…Robota)'}"/></td>
      <td class="desc-cell">
        <button type="button" class="vac-desc-btn" title="\${esc(descTitle)}"
          aria-label="Краткое описание вакансии"
          data-url="\${esc(it.url)}"
          data-title="\${esc(it.title || '')}"
          data-company="\${esc(it.company || '')}"
          data-source="\${esc(it.source || hostFromUrl(it.url))}"
          data-has-summary="\${hasSummary ? '1' : '0'}"
          onclick="event.stopPropagation(); openVacancyDesc(this)">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9"></circle>
            <line x1="12" y1="10" x2="12" y2="16"></line>
            <circle cx="12" cy="7" r="0.75" fill="currentColor" stroke="none"></circle>
          </svg>
        </button>
      </td>
      <td class="viewed-cell">
        <button type="button" class="vac-viewed-btn\${isViewed ? ' on' : ''}"
          title="\${esc(viewedTitle)}"
          aria-label="\${isViewed ? 'Снять отметку просмотрено' : 'Отметить просмотрено'}"
          aria-pressed="\${isViewed ? 'true' : 'false'}"
          data-url="\${esc(it.url)}"
          data-viewed="\${isViewed ? '1' : '0'}"
          onclick="event.stopPropagation(); toggleVacancyViewed(this)">
          \${viewedSvg}
        </button>
      </td>
      <td class="role" title="\${esc(it.title || '')}">\${esc(it.title || '—')}</td>
      <td class="url-cell"><a href="\${esc(it.url)}" target="_blank" rel="noreferrer">открыть</a></td>
      <td class="num" title="\${esc(tokHint)}">\${tokCell}</td>
      <td class="num">\${costCell}</td>
      <td class="apply-cell">\${applyStatusBit}</td>
      <td class="tpl-cell">\${tplRadios}</td>
      <td class="cv-cell">
        <div class="cv-actions">
          <button type="button" class="btn tiny"
            data-url="\${esc(it.url)}"
            data-title="\${esc(it.title || '')}"
            data-company="\${esc(it.company || '')}"
            onclick="tailorCvFromBtn(this)">CV</button>
          \${applyBit}
          \${pdfBit}
        </div>
      </td>
    </tr>\`;
}

function ensurePendingScrollBound() {
  if (_pendingScrollBound) return;
  const wrap = document.getElementById('pendingTableWrap');
  if (!wrap) return;
  wrap.addEventListener('scroll', onPendingVirtScroll, { passive: true });
  _pendingScrollBound = true;
}

function onPendingVirtScroll() {
  if (_pendingRaf) return;
  _pendingRaf = requestAnimationFrame(() => {
    _pendingRaf = 0;
    paintVirtualPending(false);
  });
}

/**
 * Виртуальный tbody: в DOM только видимые строки + spacer сверху/снизу.
 * При «все» (2000+) страница остаётся кликабельной.
 */
function paintVirtualPending(force) {
  const tb = document.getElementById('pendingBody');
  const wrap = document.getElementById('pendingTableWrap');
  if (!tb) return;
  const items = _pendingViewItems;
  const n = items.length;
  if (!n) {
    tb.innerHTML = '<tr><td colspan="15" class="muted">' +
      (queueFilterActive() ? 'Нет вакансий под текущие фильтры' : 'Очередь пуста') + '</td></tr>';
    _pendingVirtRange = { start: -1, end: -1 };
    syncChkAll();
    return;
  }
  ensurePendingScrollBound();
  const scrollTop = wrap ? wrap.scrollTop : 0;
  const viewH = wrap ? wrap.clientHeight : 600;
  let start = Math.max(0, Math.floor(scrollTop / PENDING_ROW_H) - PENDING_VIRT_BUFFER);
  let end = Math.min(n, Math.ceil((scrollTop + viewH) / PENDING_ROW_H) + PENDING_VIRT_BUFFER);
  // Маленький список — рисуем целиком без spacer
  if (n <= 80) { start = 0; end = n; }
  if (!force && start === _pendingVirtRange.start && end === _pendingVirtRange.end) return;
  _pendingVirtRange = { start, end };
  const topH = start * PENDING_ROW_H;
  const botH = Math.max(0, (n - end) * PENDING_ROW_H);
  const pad = (h) => h > 0
    ? '<tr class="virt-pad" aria-hidden="true"><td colspan="15" style="height:' + h + 'px"></td></tr>'
    : '';
  let html = pad(topH);
  for (let i = start; i < end; i++) html += pendingRowHtml(items[i], i);
  html += pad(botH);
  tb.innerHTML = html;
  syncChkAll();
}

function renderPending(allItems) {
  const items = (allItems || []).filter(matchesPlaceFilter).filter(matchesSourceFilter);
  // Сохраняем галочки: из DOM (видимые) ∪ уже известный Set
  document.querySelectorAll('#pendingBody .rowChk:checked').forEach((el) => {
    if (el.value) _rowChkSelected.add(el.value);
  });
  // Убрать выбор URL, которых больше нет в отфильтрованном списке
  const alive = new Set(items.map((it) => encodeURIComponent(it.url)));
  for (const k of [..._rowChkSelected]) {
    if (!alive.has(k)) _rowChkSelected.delete(k);
  }
  _pendingViewItems = items;
  _pendingVirtRange = { start: -1, end: -1 };
  paintVirtualPending(true);
  updateQueueFilterInfo((allItems || []).length, items.length);
}

function onRowChkChange(el) {
  if (!el) return;
  const v = el.value;
  if (el.checked) _rowChkSelected.add(v);
  else _rowChkSelected.delete(v);
  syncChkAll();
}
async function deleteCvPdf(btn) {
  const url = btn.getAttribute('data-url') || '';
  const pdf = btn.getAttribute('data-pdf') || '';
  if (!url) return;
  if (!confirm('Удалить PDF' + (pdf ? ' «' + pdf + '»' : '') + ' и ссылку у этой вакансии?')) return;
  btn.disabled = true;
  try {
    const r = await api('/api/cv/delete', { method: 'POST', body: JSON.stringify({ url }) });
    await refreshAll();
    if (r.deleted && r.deleted.length) {
      /* ok */
    }
  } catch (e) {
    alert(e.message);
    btn.disabled = false;
  }
}
async function tailorCvFromBtn(btn) {
  const url = btn.getAttribute('data-url') || '';
  const title = btn.getAttribute('data-title') || '';
  const company = btn.getAttribute('data-company') || '';
  // Radio в колонке «Шаблон» перекрывает глобальные селекты сверху
  const picked = resolveTplFromRow(btn);
  const template = picked.template;
  const prompt = picked.prompt;
  if (!url) return alert('Нет URL вакансии');
  if (!confirm('Сгенерировать CV/PDF?\\nПромпт: ' + prompt + '\\nHTML: ' + template + '\\n' + (title || url) + '\\n\\nТреки: AI | PHP | DevOps | Python | Support. После готовности — «⬇ PDF» / HTML.')) return;
  btn.disabled = true;
  const box = document.getElementById('cvTailorBox');
  const log = document.getElementById('cvTailorLog');
  const meta = document.getElementById('cvTailorMeta');
  box.style.display = 'block';
  log.textContent = stampCvUiLine('Запуск…');
  if (meta) meta.textContent = 'running';
  try {
    const job = await api('/api/cv/tailor', {
      method: 'POST',
      body: JSON.stringify({ url, title, company, template, prompt }),
    });
    // Поллинг, пока PDF не готов — затем refreshAll покажет ссылку рядом с CV
    const poll = async () => {
      const st = await api('/api/cv/tailor/' + encodeURIComponent(job.id));
      log.textContent = st.log || st.status;
      if (meta) meta.textContent = st.status + (st.result?.pdf ? ' · ' + st.result.pdf : '');
      if (st.status === 'running') {
        setTimeout(poll, 1200);
        return;
      }
      btn.disabled = false;
      if (st.status === 'done') {
        _queueSig = ''; // принудительно перерисовать колонку CV/PDF
        await refreshAll();
        log.textContent = (st.log || '') + '\\n\\n' + stampCvUiLine('✓ Ссылка «⬇ Скачать» рядом с кнопкой CV');
      } else {
        log.textContent = (st.log || '') + '\\n\\n' + stampCvUiLine('✗ ' + (st.error || 'ошибка'));
      }
    };
    poll();
  } catch (e) {
    btn.disabled = false;
    log.textContent = stampCvUiLine(e.message);
  }
}
/**
 * «Ответить» (DOU / Jobico / Djinni / Work.ua): CV flow + Playwright-отправка.
 * Лог пишется в тот же cvTailorBox, чтобы не плодить UI.
 * Алиас applyDouFromBtn — для старых onclick в кэше браузера.
 */
async function applyFromBtn(btn) {
  const url = btn.getAttribute('data-url') || '';
  const title = btn.getAttribute('data-title') || '';
  const company = btn.getAttribute('data-company') || '';
  const portal = btn.getAttribute('data-portal') || 'портал';
  // Radio строки (AI/PHP/DevOps) → иначе auto/селекты в шапке
  const picked = resolveTplFromRow(btn);
  const template = picked.template;
  const prompt = picked.prompt;
  if (!url) return alert('Нет URL вакансии');
  // Подсказка по порталу: DOU — наш PDF; остальные чаще CV из кабинета
  const portalHint = portal === 'Jobico'
    ? '\\n\\nJobico: в форму уходит CV из профиля jobico.io (не локальный PDF). Локальный PDF — в архив.'
    : (portal === 'Djinni'
      ? '\\n\\nDjinni: в відгук уходит CV из профиля djinni.co (не локальный PDF). Локальный PDF — в архив.'
      : (portal === 'Work.ua'
        ? '\\n\\nWork.ua: резюме из кабинета (+ супровідний текст). Нужна свежая сессия с Cloudflare.'
        : (portal === 'Robota.ua'
          ? '\\n\\nRobota.ua: резюме из кабинета → Продовжити → thanks. Сессия в Settings.'
          : (portal === 'Happy Monday'
            ? '\\n\\nHappy Monday: многие вакансии только «на сайті компанії» (external). Нужна сессия HM.'
            : '\\n\\nDOU: PDF прикрепится к форме reply-form.'))));
  if (!confirm(
    'Ответить на ' + portal + '?\\n' +
    '1) Сгенерировать CV/PDF (если ещё нет)\\n' +
    '2) Отправить отклик на ' + portal + '\\n\\n' +
    'Промпт: ' + prompt + ' · HTML: ' + template + '\\n' + (title || url) +
    '\\n\\nНужна browser-сессия ' + portal + ' (Settings → логин).' +
    portalHint
  )) return;
  btn.disabled = true;
  const box = document.getElementById('cvTailorBox');
  const log = document.getElementById('cvTailorLog');
  const meta = document.getElementById('cvTailorMeta');
  if (box) box.style.display = 'block';
  if (log) log.textContent = stampCvUiLine('Ответить (' + portal + ')…');
  if (meta) meta.textContent = 'apply · running';
  try {
    const job = await api('/api/cv/apply', {
      method: 'POST',
      body: JSON.stringify({ url, title, company, template, prompt }),
    });
    const poll = async () => {
      const st = await api('/api/cv/apply/' + encodeURIComponent(job.id));
      if (log) log.textContent = st.log || st.status;
      if (meta) {
        const a = st.result?.apply?.status || '';
        meta.textContent = st.status + (a ? ' · ' + a : '') +
          (st.result?.pdf ? ' · ' + st.result.pdf : '');
      }
      if (st.status === 'running') {
        setTimeout(poll, 1200);
        return;
      }
      btn.disabled = false;
      if (st.status === 'done') {
        _queueSig = '';
        await refreshAll();
        if (log) {
          log.textContent = (st.log || '') + '\\n\\n' +
            stampCvUiLine('✓ Отклик ' + (st.portal || portal) + ': ' +
              (st.result?.apply?.status || 'ok'));
        }
      } else {
        if (log) {
          log.textContent = (st.log || '') + '\\n\\n' +
            stampCvUiLine('✗ ' + (st.error || 'ошибка'));
        }
      }
    };
    poll();
  } catch (e) {
    btn.disabled = false;
    if (log) log.textContent = stampCvUiLine(e.message);
  }
}
async function applyDouFromBtn(btn) { return applyFromBtn(btn); }

/** Ждём завершения одного /api/cv/apply, не стартуя следующий (Playwright + CV). */
function pollApplyJob(id) {
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const st = await api('/api/cv/apply/' + encodeURIComponent(id));
        if (st.status === 'running') {
          const log = document.getElementById('cvTailorLog');
          if (log && st.log) {
            const base = log.dataset.batchBase || '';
            log.textContent = base + (base ? '\\n' : '') + st.log;
            log.scrollTop = log.scrollHeight;
          }
          setTimeout(tick, 1200);
          return;
        }
        resolve(st);
      } catch (e) {
        reject(e);
      }
    };
    tick();
  });
}

/**
 * Отмеченные чекбоксы → кого реально можно отправить.
 * Другие порталы и уже отправленные отклики не трогаем.
 */
function selectedApplyTargets() {
  const jobs = [];
  const skipped = [];
  // Выбор хранится в Set — виртуальный скролл не держит все чекбоксы в DOM
  for (const enc of _rowChkSelected) {
    const url = decodeURIComponent(enc || '');
    if (!url) continue;
    const it = (_pendingViewItems || []).find((x) => x.url === url);
    const title = (it && it.title) || '';
    const company = (it && it.company) || '';
    const portal = it ? (applyPortalLabel(it) || '') : '';
    const applied = !!(it && it.cv && (it.cv.applyStatus === 'sent' || it.cv.applyStatus === 'already'));
    if (!portal) {
      skipped.push(title || url);
      continue;
    }
    if (applied) {
      skipped.push((title || url) + ' (уже отклик)');
      continue;
    }
    const saved = getSavedRowTpl(url);
    const picked = saved
      ? { template: saved, prompt: saved }
      : {
          template: document.getElementById('cvTemplatePick')?.value || 'auto',
          prompt: document.getElementById('cvPromptPick')?.value || 'auto',
        };
    jobs.push({
      url,
      title,
      company,
      portal,
      template: picked.template,
      prompt: picked.prompt,
    });
  }
  return { jobs, skipped };
}

/** Массовый «Ответить»: по одной вакансии, чтобы не плодить браузеры и запросы в OpenRouter. */
let _applyBatchCancel = false;
async function applySelected() {
  const btn = document.getElementById('btnApplySelected');
  if (btn && btn.dataset.running === '1') {
    _applyBatchCancel = true;
    btn.textContent = 'Останавливаю…';
    return;
  }
  const { jobs, skipped } = selectedApplyTargets();
  if (!jobs.length) {
    alert(skipped.length
      ? ('Среди выбранных нет новых откликов DOU/Jobico/Djinni/Work.ua.\\nПропущено: ' + skipped.length)
      : 'Ничего не выбрано. Отметьте вакансии чекбоксом слева.');
    return;
  }
  const portals = [...new Set(jobs.map((j) => j.portal))].join(', ');
  const preview = jobs.slice(0, 8).map((j) =>
    '· ' + j.portal + ' [' + (j.template || 'auto') + '] — ' + (j.title || j.url)
  ).join('\\n');
  const n = jobs.length;
  const n10 = n % 10;
  const n100 = n % 100;
  const noun = (n10 === 1 && n100 !== 11) ? 'вакансию' : (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? 'вакансии' : 'вакансий');
  if (!confirm(
    'Ответить на ' + n + ' ' + noun + ' по очереди?\\n' +
    'Порталы: ' + portals + '\\n' +
    'Шаблон: radio в строке (AI/PHP/Ops) или auto сверху\\n' +
    (skipped.length ? ('Пропуск (не DOU/Jobico/Djinni/Work.ua или уже отклик): ' + skipped.length + '\\n') : '') +
    '\\n' + preview + (jobs.length > 8 ? '\\n…' : '') +
    '\\n\\nКаждая: CV/PDF, если ещё нет, затем отклик. Нужна сессия портала в Настройках.'
  )) return;

  _applyBatchCancel = false;
  if (btn) {
    btn.dataset.running = '1';
    btn.textContent = 'Стоп отклики';
  }
  const box = document.getElementById('cvTailorBox');
  const log = document.getElementById('cvTailorLog');
  const meta = document.getElementById('cvTailorMeta');
  if (box) box.style.display = 'block';
  const lines = [];
  let ok = 0;
  let fail = 0;
  const write = (extra) => {
    const text = lines.join('\\n') + (extra ? '\\n' + extra : '');
    if (log) {
      log.dataset.batchBase = text;
      log.textContent = text;
      log.scrollTop = log.scrollHeight;
    }
  };
  for (let i = 0; i < jobs.length; i++) {
    if (_applyBatchCancel) {
      lines.push(stampCvUiLine('Остановлено на ' + (i + 1) + '/' + jobs.length));
      break;
    }
    const j = jobs[i];
    // Метка времени + номер в пачке — видно, когда стартовала каждая вакансия
    lines.push(stampCvUiLine(
      '[' + (i + 1) + '/' + jobs.length + '] ' + j.portal +
      ' [' + (j.template || 'auto') + '] · ' + (j.title || j.url)
    ));
    write('…');
    if (meta) meta.textContent = 'apply ' + (i + 1) + '/' + jobs.length;
    try {
      const started = await api('/api/cv/apply', {
        method: 'POST',
        body: JSON.stringify({
          url: j.url,
          title: j.title,
          company: j.company,
          template: j.template || 'auto',
          prompt: j.prompt || 'auto',
        }),
      });
      const st = await pollApplyJob(started.id);
      if (st.status === 'done') {
        ok += 1;
        lines.push(stampCvUiLine('  ✓ ' + (st.result?.apply?.status || 'ok')));
      } else {
        fail += 1;
        lines.push(stampCvUiLine('  ✗ ' + (st.error || 'ошибка')));
      }
    } catch (e) {
      fail += 1;
      lines.push(stampCvUiLine('  ✗ ' + (e.message || e)));
    }
    write('');
  }
  lines.push(stampCvUiLine(
    'Итого: отправлено ' + ok + ', ошибок ' + fail +
    (skipped.length ? ', пропущено ' + skipped.length : '')
  ));
  write('');
  if (meta) meta.textContent = 'apply · готово';
  if (btn) {
    btn.dataset.running = '';
    btn.textContent = 'Ответить выбранным';
  }
  _queueSig = '';
  await refreshAll();
}

function selectedUrls() {
  return [..._rowChkSelected].map((enc) => decodeURIComponent(enc));
}
/**
 * Клик по пустому месту строки вакансии → поставить/снять галочку.
 * Клики по ссылкам, кнопкам, самому чекбоксу не перехватываем.
 */
function onPendingRowClick(ev) {
  const tr = ev.target && ev.target.closest ? ev.target.closest('#pendingBody tr[data-idx]') : null;
  if (!tr) return;
  if (ev.target.closest('a, button, input, label, select, textarea, .cv-actions, .tpl-radios, .tpl-cell')) return;
  const chk = tr.querySelector('.rowChk');
  if (!chk) return;
  chk.checked = !chk.checked;
  onRowChkChange(chk);
}
function toggleAll(on) {
  // Пометить все строки текущего фильтра (не только видимые в viewport)
  if (on) {
    for (const it of _pendingViewItems) {
      if (it.url) _rowChkSelected.add(encodeURIComponent(it.url));
    }
  } else {
    _rowChkSelected.clear();
  }
  paintVirtualPending(true);
  syncChkAll();
}
/** Шапка «выбрать всё»: по полному отфильтрованному списку, не по DOM viewport. */
function syncChkAll() {
  const master = document.getElementById('chkAll');
  if (!master) return;
  const n = (_pendingViewItems || []).length;
  const nOn = _rowChkSelected.size;
  // Быстрый путь: Set уже содержит только URL из текущего фильтра (см. renderPending)
  if (nOn === 0) {
    master.checked = false;
    master.indeterminate = false;
    return;
  }
  if (nOn === n) {
    master.checked = n > 0;
    master.indeterminate = false;
    return;
  }
  // Частичный выбор — сверить, что отмеченные ещё в списке
  let aliveOn = 0;
  for (const it of _pendingViewItems || []) {
    if (_rowChkSelected.has(encodeURIComponent(it.url))) aliveOn += 1;
  }
  master.checked = n > 0 && aliveOn === n;
  master.indeterminate = aliveOn > 0 && aliveOn < n;
}
function renderWatch(w) {
  if (!w) return;
  document.getElementById('watchStatus').innerHTML = w.running
    ? \`<span class="watch-on">● RUNNING</span> · #\${w.cycles} · \${w.intervalMin} мин · TG \${w.telegramConfigured ? 'OK' : 'нет'}\`
    : \`○ stopped · TG \${w.telegramConfigured ? 'OK' : 'нужен TELEGRAM_*'}\`;
  document.getElementById('watchLog').textContent = (w.logs || []).join('\\n') || '—';
  // Отдельный блок последних ошибок источников (удобно искать ✗)
  const errBox = document.getElementById('watchErrors');
  if (errBox) {
    const errs = w.lastScanErrors || [];
    if (!errs.length) {
      errBox.innerHTML = w.lastError
        ? \`<span class="err">fatal: \${esc(w.lastError)}</span>\`
        : '<span class="ok">ошибок источников нет</span>';
    } else {
      errBox.innerHTML = errs.map((e) => {
        const when = e.at ? String(e.at).slice(11, 19) : '';
        const cat = e.category ? '/' + esc(e.category) : '';
        return \`<div class="err">✗ \${esc(e.source || '?')}\${cat}: \${esc(e.error || '?')}\${when ? ' · ' + when : ''}</div>\`;
      }).join('');
    }
  }
}
async function watchStart() {
  renderWatch(await api('/api/watcher/start', { method: 'POST', body: '{}' }));
}
async function watchStop() {
  renderWatch(await api('/api/watcher/stop', { method: 'POST', body: '{}' }));
}
async function telegramTest() {
  const r = await api('/api/telegram/test', { method: 'POST', body: '{}' });
  alert(r.ok ? 'Отправлено' : ('Ошибка: ' + (r.error || '?')));
}
/** Подпись включённых источников на вкладке Рекрутер (только чтение из ua-feeds.yml). */
function applyUaConfig(cfg) {
  const sources = cfg?.sources || {};
  const order = ['DOU','Djinni','Jobico','RobotaUa','WorkUa','HappyMonday','LinkedIn','JustJoin','NoFluff','Jooble','WeWorkRemotely','RemoteCo','Wellfound'];
  const labels = {
    RobotaUa: 'Robota', WorkUa: 'Work', HappyMonday: 'HappyMon', JustJoin: 'JustJoin', NoFluff: 'NoFluff',
    WeWorkRemotely: 'WWR', RemoteCo: 'Remote.co', Wellfound: 'Wellfound',
  };
  const hint = document.getElementById('scanSourcesHint');
  if (hint) {
    hint.innerHTML = order.map((k) => {
      const on = sources[k] ? sources[k].enabled !== false : false;
      const name = labels[k] || k;
      return \`<span class="chip"><b class="\${on?'ok':'err'}">\${on?'●':'○'}</b> \${esc(name)}</span>\`;
    }).join(' ') + ' · <a href="/settings">изменить</a>';
  }
}
async function scanUa() {
  const btn = document.getElementById('btnUa');
  btn.disabled = true;
  const log = document.getElementById('scanLog');
  // Живой лог: POST стартует job → poll GET /api/scan/ua/:id (как CV)
  log.textContent = 'Скан… (источники из Настроек / ua-feeds.yml)';
  try {
    const job = await api('/api/scan/ua', {
      method: 'POST',
      body: JSON.stringify({ useConfigCategories: true }),
    });
    const poll = async () => {
      const st = await api('/api/scan/ua/' + encodeURIComponent(job.id));
      log.textContent = st.log || st.status || '…';
      log.scrollTop = log.scrollHeight;
      if (st.status === 'running') {
        setTimeout(poll, 700);
        return;
      }
      btn.disabled = false;
      if (st.status === 'done' && st.result) {
        const r = st.result;
        let extra = '\\n\\nИтого: +' + r.added + ' (raw ' + r.rawCount + ' → filter ' + r.filteredCount + ')';
        if (r.verboseHttpLog) extra += ' · HTTP-лог: полный';
        if (r.linkedin) extra += '\\nLI ' + JSON.stringify(r.linkedin);
        log.textContent = (st.log || '') + extra;
        log.scrollTop = log.scrollHeight;
        await refreshAll();
      } else if (st.status === 'error') {
        log.textContent = (st.log || '') + '\\n\\n✗ ' + (st.error || 'ошибка');
      }
    };
    poll();
  } catch (e) {
    btn.disabled = false;
    log.textContent = '[' + new Date().toISOString().slice(11, 19) + '] ✗ ' + e.message;
  }
}
async function clearAllPending() {
  if (!confirm('Очистить очередь?')) return;
  await api('/api/pipeline/clear', { method: 'POST', body: '{}' });
  await refreshAll();
}
async function removeSelected() {
  const urls = selectedUrls();
  if (!urls.length) return alert('Ничего не выбрано');
  await api('/api/pipeline/remove', { method: 'POST', body: JSON.stringify({ urls }) });
  await refreshAll();
}
/** Сигнатура очереди — не перерисовываем 120 строк DOM, если ничего не изменилось. */
let _queueSig = '';
let _pdfSig = '';

/** Формат цены в UI (дублирует серверный formatUsdAmount для уже посчитанных label). */
function fmtUsd(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs === 0) return '$0';
  if (abs < 0.01) return sign + '$' + abs.toFixed(4);
  if (abs < 1) return sign + '$' + abs.toFixed(4);
  return sign + '$' + abs.toFixed(2);
}
function fmtTokens(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('ru-RU');
}
function shortDate(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return String(iso); }
}
/** Скан в очереди: «24.11 14:03» вместо длинного «2026-11-24 14:03:18».
 *  В template literal \\d (не \\d → d) — иначе regex ломается при вставке в HTML. */
function shortScanAt(raw) {
  if (!raw) return '—';
  const s = String(raw).trim();
  const m = s.match(/([0-9]{4})-([0-9]{2})-([0-9]{2})[ T]([0-9]{2}):([0-9]{2})/);
  if (m) return m[3] + '.' + m[2] + ' ' + m[4] + ':' + m[5];
  return shortDate(s);
}
/** Дата публикации: «23.11» */
function shortPostedAt(raw) {
  if (!raw) return '—';
  const s = String(raw).trim();
  const m = s.match(/([0-9]{4})-([0-9]{2})-([0-9]{2})/);
  if (m) return m[3] + '.' + m[2];
  return shortDate(s);
}

/** Нижняя таблица: PDF + токены + цена генерации */
function renderPdfCostTable(rows, totalCount) {
  const tb = document.getElementById('pdfCostBody');
  const sumEl = document.getElementById('pdfCostSum');
  if (!tb) return;
  const list = rows || [];
  if (!list.length) {
    tb.innerHTML = '<tr><td colspan="7" class="muted">Пока нет сгенерированных PDF. Нажмите CV у вакансии.</td></tr>';
    if (sumEl) sumEl.textContent = '';
    return;
  }
  let costSum = 0;
  let costKnown = 0;
  let tokSum = 0;
  tb.innerHTML = list.map((r) => {
    if (r.costUsd != null && Number.isFinite(Number(r.costUsd))) {
      costSum += Number(r.costUsd);
      costKnown += 1;
    }
    if (r.totalTokens != null && Number.isFinite(Number(r.totalTokens))) {
      tokSum += Number(r.totalTokens);
    }
    const pdf = r.pdf || '';
    const role = [r.company, r.title].filter(Boolean).join(' · ') || '—';
    const tokHint = (r.promptTokens != null || r.completionTokens != null)
      ? ('in ' + fmtTokens(r.promptTokens) + ' / out ' + fmtTokens(r.completionTokens))
      : '';
    const link = pdf && !r.missingFile
      ? \`<a class="pdf-link" href="/api/output/\${encodeURIComponent(pdf)}?download=1" download="\${esc(pdf)}" target="_blank" rel="noreferrer" title="Скачать PDF">⬇ PDF</a>\`
      : '<span class="muted">нет PDF</span>';
    // HTML — результат rewriteCvHtml (шаблон до Playwright): открыть или скачать
    const htmlName = r.html || '';
    const htmlLink = htmlName && r.htmlOk
      ? \`<a class="html-link" href="/api/output/\${encodeURIComponent(htmlName)}" target="_blank" rel="noreferrer" title="Открыть HTML">HTML</a>
         <a class="html-link" href="/api/output/\${encodeURIComponent(htmlName)}?download=1" download="\${esc(htmlName)}" title="Скачать HTML">⬇HTML</a>\`
      : '';
    const logBtn = r.logOk && r.log
      ? \`<button type="button" class="btn tiny secondary" title="Лог OpenRouter"
          data-log="\${esc(r.log)}" onclick="openOrLog(this)">лог</button>\`
      : '';
    const del = \`<button type="button" class="btn tiny danger" title="Удалить PDF"
      data-url="\${esc(r.url || '')}" data-pdf="\${esc(pdf)}" onclick="deleteCvPdf(this)">✕</button>\`;
    return \`<tr>
      <td class="date">\${shortDate(r.updatedAt)}</td>
      <td title="\${esc(pdf)}"><code style="font-size:.75rem">\${esc(pdf.length > 42 ? pdf.slice(0,40)+'…' : pdf)}</code></td>
      <td>\${esc(role)}<div class="cv-hint"><a href="\${esc(r.url || '#')}" target="_blank" rel="noreferrer">вакансия</a></div></td>
      <td class="muted" style="font-size:.78rem">\${esc(r.model || '—')}</td>
      <td class="num" title="\${esc(tokHint)}">\${fmtTokens(r.totalTokens)}</td>
      <td class="num">\${fmtUsd(r.costUsd)}</td>
      <td class="cv-cell"><div class="cv-actions">\${link}\${htmlLink}\${logBtn}\${del}</div></td>
    </tr>\`;
  }).join('');
  if (sumEl) {
    const total = totalCount != null ? Number(totalCount) : list.length;
    const shownBit = total > list.length
      ? (list.length + ' из ' + total + ' PDF (свежие)')
      : (list.length + ' PDF');
    sumEl.textContent = shownBit +
      (costKnown ? (' · учтено ' + costKnown + ' · сумма ' + fmtUsd(costSum) +
        (tokSum ? (' · ' + fmtTokens(tokSum) + ' ток.') : '')) : '');
  }
}

/** Допустимые значения «Показать» (0 = вся очередь). */
const PENDING_LIMIT_ALLOWED = new Set(['50', '100', '200', '300', '500', '1000', '2000', '0']);

/** Сколько строк очереди грузить (localStorage). 0 = все. Дефолт 200. */
function getPendingLimit() {
  try {
    let v = localStorage.getItem('naymiPendingLimit');
    if (v === 'all') v = '0';
    if (v != null && PENDING_LIMIT_ALLOWED.has(String(v))) return Number(v);
    // Старые произвольные числа (напр. 400) — ближайший допустимый или 200
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) {
      const allowed = [50, 100, 200, 300, 500, 1000, 2000];
      let best = 200;
      let bestD = Infinity;
      for (const a of allowed) {
        const d = Math.abs(a - n);
        if (d < bestD) { bestD = d; best = a; }
      }
      return best;
    }
  } catch { /* private mode */ }
  return 200;
}
function setPendingLimit(val, { refresh = true } = {}) {
  let v = String(val ?? '200');
  if (v === 'all') v = '0';
  if (!PENDING_LIMIT_ALLOWED.has(v)) v = '200';
  try { localStorage.setItem('naymiPendingLimit', v); } catch { /* ignore */ }
  // Синхрон обоих селектов: Recruiter + Настройки
  for (const id of ['pendingLimitPick', 'cfgPendingLimit']) {
    const sel = document.getElementById(id);
    if (sel && sel.value !== v) sel.value = v;
  }
  _queueSig = '';
  if (refresh && typeof refreshAll === 'function') {
    refreshAll().catch((e) => alert(e.message));
  }
}
function syncPendingLimitSelect() {
  const lim = getPendingLimit();
  const want = String(lim);
  for (const id of ['pendingLimitPick', 'cfgPendingLimit']) {
    const sel = document.getElementById(id);
    if (!sel) continue;
    if (![...sel.options].some((o) => o.value === want)) sel.value = '200';
    else sel.value = want;
  }
}

/** Склейка параллельных refreshAll: один in-flight + один повтор после. */
let _refreshPromise = null;
let _refreshQueued = false;

async function refreshAll() {
  if (_refreshPromise) {
    _refreshQueued = true;
    return _refreshPromise;
  }
  _refreshPromise = (async () => {
    try {
      do {
        _refreshQueued = false;
        await refreshAllBody();
      } while (_refreshQueued);
    } finally {
      _refreshPromise = null;
    }
  })();
  return _refreshPromise;
}

async function refreshAllBody() {
  syncPendingLimitSelect();
  const lim = getPendingLimit();
  // 0 = вся очередь (сервер отдаёт все pending без summary)
  const q = '?limit=' + encodeURIComponent(String(lim));
  const s = await api('/api/status' + q);
  const bal = s.openrouterBalance || {};
  const balOk = bal.ok && bal.remainingUsd != null;
  const balCls = !s.openrouter ? 'err' : (!bal.ok ? 'err' : (Number(bal.remainingUsd) < 0 ? 'err' : 'ok'));
  const balMain = !s.openrouter
    ? 'нет ключа'
    : (balOk ? esc(bal.remainingLabel || fmtUsd(bal.remainingUsd)) : (bal.error ? 'ошибка' : '—'));
  const balSub = balOk
    ? ('купл. ' + (bal.totalCreditsLabel || fmtUsd(bal.totalCredits)) +
       ' · исп. ' + (bal.totalUsageLabel || fmtUsd(bal.totalUsage)))
    : esc(bal.error || (s.openrouter ? 'нет данных' : 'OPENROUTER_API_KEY'));
  document.getElementById('stats').innerHTML = \`
    <div class="stat balance"><b class="\${balCls}">\${balMain}</b><span>баланс OpenRouter</span>
      <span class="bal-sub">\${balSub}</span></div>
    <div class="stat"><b>\${s.pending}</b><span>в очереди</span></div>
    <div class="stat"><b>\${s.processed}</b><span>обработано</span></div>
    <div class="stat"><b class="\${s.openrouter?'ok':'err'}">\${s.openrouter?'OK':'нет'}</b><span>\${esc(s.model || '—')}</span></div>\`;
  const items = s.items || [];
  _pendingItems = items;
  renderPlaceFilterOptions(items);
  renderSourceFilterOptions(items);
  // Одна проходка вместо 4× reduce по всей очереди
  let pdfN = 0, tokN = 0, viewedN = 0, applySig = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const cv = it.cv;
    if (cv && cv.pdf) pdfN += 1;
    if (cv && cv.totalTokens) tokN += Number(cv.totalTokens) || 0;
    if (it.viewedAt) viewedN += 1;
    if (cv && cv.applyStatus) applySig += String(cv.applyStatus).length;
  }
  const sig = [
    s.pending, lim, items.length,
    items[0]?.url || '', items[items.length - 1]?.url || '',
    pdfN, tokN, viewedN, applySig,
  ].join('|');
  if (sig !== _queueSig) {
    _queueSig = sig;
    renderPending(items);
  }
  // Таблица PDF: только свежий хвост с сервера
  const cvs = s.generatedCvs || [];
  const pdfSig = String(s.generatedCvsTotal || cvs.length) + '|' + cvs.map(r =>
    (r.pdf || '') + ':' + (r.totalTokens ?? '') + ':' + (r.costUsd ?? '')
  ).join('|');
  if (pdfSig !== _pdfSig) {
    _pdfSig = pdfSig;
    renderPdfCostTable(cvs, s.generatedCvsTotal);
  }
  const cap = document.getElementById('pendingCapHint');
  if (cap) {
    const shown = s.pendingShown != null ? s.pendingShown : items.length;
    const total = s.pending || shown;
    const filt = queueFilterActive()
      ? ' Фильтры — только по загруженным строкам; увеличь «Показать», если нужной нет.'
      : '';
    cap.textContent = total > shown
      ? ('Показано ' + shown + ' из ' + total + ' (сверху — свежие). В «Показать» можно выбрать больше или «все».' + filt)
      : (total ? ('В таблице все ' + total + ' вакансий.' + filt) : '');
  }
  applyUaConfig(s.uaConfig);
  const p = s.profile;
  document.getElementById('profileBox').innerHTML = p
    ? \`<b>\${esc(p.name)}</b><br/>\${esc(p.email)}<br/><span class="muted">\${esc(p.headline)}</span>\`
    : 'нет profile.yml';
  renderWatch(s.watcher);
  const hint = document.getElementById('scanAuthHint');
  if (hint && s.portalAuth) {
    hint.innerHTML = Object.values(s.portalAuth).map(x =>
      \`<span class="\${x.set?'ok':'err'}">\${esc(x.label)}:\${x.set?'OK':'guest'}</span>\`
    ).join(' · ') + ' · <a href="/settings">настроить</a>';
  }
}

/** Просмотр полного лога OpenRouter (*.or.json рядом с PDF) */
async function openOrLog(btn) {
  const name = btn.getAttribute('data-log') || '';
  if (!name) return;
  const modal = document.getElementById('orLogModal');
  const body = document.getElementById('orLogBody');
  const meta = document.getElementById('orLogMeta');
  modal.style.display = 'block';
  body.textContent = 'Загрузка…';
  meta.textContent = name;
  try {
    const r = await fetch('/api/output/' + encodeURIComponent(name));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    const req = data.request || {};
    meta.textContent = name + ' · ' + (req.model || data.model || '—') +
      ' · temp ' + (req.temperature ?? '—') + ' · max_tokens ' + (req.max_tokens ?? '—');
    body.textContent = JSON.stringify(data, null, 2);
  } catch (e) {
    body.textContent = 'Ошибка: ' + e.message;
  }
}
function closeOrLog() {
  const modal = document.getElementById('orLogModal');
  if (modal) modal.style.display = 'none';
}
document.getElementById('orLogModal')?.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'orLogModal') closeOrLog();
});

/**
 * Вкл/выкл отметку «просмотрено» (POST /api/vacancy/viewed → vacancy-viewed.json).
 * Оптимистично обновляет кнопку и локальный _pendingItems до следующего refresh.
 */
async function toggleVacancyViewed(btn, forceViewed) {
  if (!btn) return;
  const url = btn.getAttribute('data-url') || '';
  if (!url) return;
  const curOn = btn.getAttribute('data-viewed') === '1' || btn.classList.contains('on');
  const next = typeof forceViewed === 'boolean' ? forceViewed : !curOn;
  btn.disabled = true;
  try {
    const data = await api('/api/vacancy/viewed', {
      method: 'POST',
      body: JSON.stringify({ url, viewed: next }),
    });
    const on = data.viewed === true;
    const at = data.viewedAt || '';
    btn.classList.toggle('on', on);
    btn.setAttribute('data-viewed', on ? '1' : '0');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on
      ? ('Просмотрено · ' + at + ' · клик — снять')
      : 'Отметить как просмотренную';
    btn.setAttribute('aria-label', on ? 'Снять отметку просмотрено' : 'Отметить просмотрено');
    const tr = btn.closest('tr');
    if (tr) {
      tr.classList.toggle('row-viewed', on);
      tr.setAttribute('data-viewed', on ? '1' : '');
    }
    const hit = (_pendingItems || []).find((it) => it.url === url);
    if (hit) {
      if (on) hit.viewedAt = at || new Date().toISOString();
      else delete hit.viewedAt;
    }
    // Сброс сигнатуры очереди — следующий poll подтянет актуальный viewedAt
    _queueSig = '';
  } catch (e) {
    alert(e.message || String(e));
  } finally {
    btn.disabled = false;
  }
}

/**
 * Открыть модалку с описанием: текст тянем с /api/vacancy/summary (не из DOM data-*).
 * При открытии автоматически ставим «просмотрено», если ещё не стояло.
 */
async function openVacancyDesc(btn) {
  const modal = document.getElementById('vacDescModal');
  if (!modal || !btn) return;
  const title = btn.getAttribute('data-title') || '—';
  const company = btn.getAttribute('data-company') || '';
  const source = btn.getAttribute('data-source') || '';
  const url = btn.getAttribute('data-url') || '';
  const hasSummary = btn.getAttribute('data-has-summary') === '1';
  const titleEl = document.getElementById('vacDescTitle');
  const metaEl = document.getElementById('vacDescMeta');
  const bodyEl = document.getElementById('vacDescBody');
  const linkEl = document.getElementById('vacDescLink');
  if (titleEl) titleEl.textContent = title;
  if (metaEl) {
    metaEl.textContent = [company, source].filter(Boolean).join(' · ') || '—';
  }
  if (bodyEl) {
    bodyEl.textContent = hasSummary ? 'Загрузка описания…' : 'Краткое описание ещё не сохранено для этой вакансии. Оно появится после следующего скана источника.';
    bodyEl.classList.toggle('muted', true);
  }
  if (linkEl) {
    if (url) {
      linkEl.href = url;
      linkEl.style.display = '';
    } else {
      linkEl.removeAttribute('href');
      linkEl.style.display = 'none';
    }
  }
  modal.style.display = 'block';
  // Полный текст — отдельный лёгкий запрос (раньше summary раздувал всю очередь)
  if (url && hasSummary && bodyEl) {
    try {
      const data = await api('/api/vacancy/summary?url=' + encodeURIComponent(url));
      const text = String(data.summary || '').trim();
      bodyEl.textContent = text || 'Описание пустое.';
      bodyEl.classList.toggle('muted', !text);
    } catch (e) {
      bodyEl.textContent = 'Не удалось загрузить описание: ' + (e.message || e);
      bodyEl.classList.add('muted');
    }
  }
  // Авто-метка при просмотре описания (не снимаем, если уже стояла)
  if (url) {
    const tr = btn.closest('tr');
    const viewedBtn = tr && tr.querySelector('.vac-viewed-btn');
    if (viewedBtn && viewedBtn.getAttribute('data-viewed') !== '1') {
      toggleVacancyViewed(viewedBtn, true).catch(() => {});
    }
  }
}
function closeVacancyDesc() {
  const modal = document.getElementById('vacDescModal');
  if (modal) modal.style.display = 'none';
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const vac = document.getElementById('vacDescModal');
  if (vac && vac.style.display === 'block') closeVacancyDesc();
});

restorePlaceFilter();
restoreSourceFilter();
// Клик по пустому месту строки → галочка (делегирование на tbody)
document.getElementById('pendingBody')?.addEventListener('click', onPendingRowClick);
refreshAll().catch(e => alert(e.message));
// Поллинг очереди: парсер пишет в pipeline.md без F5; пауза, если вкладка скрыта
const PIPELINE_POLL_MS = 15000;
setInterval(() => {
  if (document.hidden) return;
  refreshAll().catch(() => {});
}, PIPELINE_POLL_MS);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshAll().catch(() => {});
});
`;

  return shell({
    title: embed ? 'Naymi Recruiter' : 'Naymi AI — Admin',
    active: 'home',
    body,
    script,
    embed,
  });
}

/** Settings: auth, model, feeds, docs, watcher interval */
export function pageSettings() {
  const body = `
  <div class="settings-grid">
    <div>
      <div class="card">
        <h2>Авторизация порталов</h2>
        <p class="muted">Рекомендуется <b>браузерный логин</b> — откроется <b>системный Google Chrome</b> (не Playwright Chromium), войдите / пройдите капчу вручную, сессия сохранится в <code>data/auth/</code>. Для Work.ua без этого CF даёт 403.</p>
        <div id="portalAuthStatus" class="muted" style="margin-bottom:8px">—</div>
        <div id="browserLoginBox" style="margin-bottom:12px"></div>
        <div id="portalAuthMsg" class="muted" style="margin-bottom:12px">—</div>
        <details>
          <summary class="muted" style="cursor:pointer;margin-bottom:8px">Вставка cookies вручную (fallback)</summary>
          <div class="field"><label>LinkedIn · li_at</label>
            <input type="password" id="auth_LINKEDIN_LI_AT" autocomplete="off" placeholder="AQED…"/></div>
          <div class="field"><label>LinkedIn · Cookie (целиком, опционально)</label>
            <textarea class="editor" id="auth_LINKEDIN_COOKIE" style="min-height:56px"></textarea></div>
          <div class="field"><label>LinkedIn · локация</label>
            <input type="text" id="auth_LINKEDIN_LOCATION" placeholder="Ukraine"/></div>
          <div class="field"><label>Djinni · Cookie</label>
            <textarea class="editor" id="auth_DJINNI_COOKIE" style="min-height:56px"></textarea></div>
          <div class="field"><label>DOU · Cookie</label>
            <textarea class="editor" id="auth_DOU_COOKIE" style="min-height:56px"></textarea></div>
          <div class="field"><label>Work.ua · Cookie</label>
            <textarea class="editor" id="auth_WORKUA_COOKIE" style="min-height:56px"></textarea></div>
          <div class="field"><label>Robota.ua · Cookie</label>
            <textarea class="editor" id="auth_ROBOTA_COOKIE" style="min-height:56px"></textarea></div>
          <div class="field"><label>Happy Monday · Cookie</label>
            <textarea class="editor" id="auth_HAPPYMONDAY_COOKIE" style="min-height:56px" placeholder="Cookie header с happymonday.ua"></textarea></div>
          <div class="row">
            <button class="btn" onclick="savePortalAuth()">Сохранить cookies</button>
            <button class="btn secondary" onclick="loadPortalAuth()">Обновить</button>
          </div>
        </details>
      </div>

      <div class="card">
        <h2>OpenRouter · модель для CV</h2>
        <p class="muted">Ключ <code>OPENROUTER_API_KEY</code> в <code>.env</code>. Выбранная модель пишется в <code>OPENROUTER_MODEL</code> и используется кнопкой <b>CV</b>.</p>
        <div class="field">
          <label>Фильтр</label>
          <input type="text" id="modelFilter" placeholder="claude, deepseek, gpt…" oninput="filterModels()" autocomplete="off"/>
        </div>
        <div class="field">
          <label>Модель</label>
          <select id="modelSelect" size="8" style="width:100%;min-height:180px;font-family:ui-monospace,Consolas,monospace;font-size:.82rem"></select>
        </div>
        <div class="row">
          <button class="btn" onclick="saveModel()">Сохранить модель</button>
          <button class="btn secondary" onclick="loadModels(false)">Обновить список</button>
          <button class="btn secondary" onclick="loadModels(true)">Сбросить кэш</button>
        </div>
        <div id="modelMeta" class="muted" style="margin-top:8px">—</div>
      </div>

      <div class="card">
        <h2>Промпты CV (LLM)</h2>
        <p class="muted">Инструкции на <b>русском</b>. Треки: <b>AI</b>, <b>PHP</b>, <b>DevOps</b>, <b>Python</b>, <b>Support</b>. Плейсхолдеры: <code>{{template_label}}</code>, <code>{{pdf_hint}}</code>, <code>{{template_id}}</code>. Файл: <code>config/cv-prompts.yml</code>.</p>
        <div class="field">
          <label>AI Backend <span class="muted">(Oleg_Siekhin_AI_Backend_Resume)</span></label>
          <textarea class="editor" id="promptAi" style="min-height:120px" spellcheck="false"></textarea>
        </div>
        <div class="field">
          <label>PHP Backend <span class="muted">(Oleg_Siekhin_PHP_Backend_Resume)</span></label>
          <textarea class="editor" id="promptPhp" style="min-height:120px" spellcheck="false"></textarea>
        </div>
        <div class="field">
          <label>DevOps <span class="muted">(Oleg_Siekhin_DevOps_Engineer_Resume)</span></label>
          <textarea class="editor" id="promptDevops" style="min-height:120px" spellcheck="false"></textarea>
        </div>
        <div class="field">
          <label>Python <span class="muted">(Oleg_Siekhin_Python_Developer_Resume)</span></label>
          <textarea class="editor" id="promptPython" style="min-height:120px" spellcheck="false"></textarea>
        </div>
        <div class="field">
          <label>Support <span class="muted">(Oleg_Siekhin_Technical_Support_Resume)</span></label>
          <textarea class="editor" id="promptSupport" style="min-height:120px" spellcheck="false"></textarea>
        </div>
        <div class="row">
          <button class="btn" onclick="saveCvPrompts()">Сохранить промпты</button>
          <button class="btn secondary" onclick="loadCvPromptsUi()">Обновить</button>
          <button class="btn secondary" onclick="resetCvPrompts('ai')">Сброс AI</button>
          <button class="btn secondary" onclick="resetCvPrompts('php')">Сброс PHP</button>
          <button class="btn secondary" onclick="resetCvPrompts('devops')">Сброс DevOps</button>
          <button class="btn secondary" onclick="resetCvPrompts('python')">Сброс Python</button>
          <button class="btn secondary" onclick="resetCvPrompts('support')">Сброс Support</button>
        </div>
        <div id="cvPromptsMsg" class="muted">—</div>
      </div>
    </div>

    <div>
      <div class="card">
        <h2>Очередь Recruiter</h2>
        <p class="muted">Сколько вакансий грузить в таблицу <b>Очередь pipeline</b>. Хранится в браузере (<code>localStorage</code>), то же значение, что селект «Показать» на Recruiter. «Все» — вся очередь; таблица виртуализирована (на экране только видимые строки).</p>
        <div class="field">
          <label>Показать в очереди</label>
          <select id="cfgPendingLimit" style="max-width:200px">
            <option value="50">50</option>
            <option value="100">100</option>
            <option value="200" selected>200</option>
            <option value="300">300</option>
            <option value="500">500</option>
            <option value="1000">1000</option>
            <option value="2000">2000</option>
            <option value="0">все</option>
          </select>
        </div>
        <div class="row" style="margin-top:8px">
          <button class="btn" type="button" onclick="savePendingLimitSetting()">Сохранить лимит очереди</button>
        </div>
        <div id="cfgPendingLimitMsg" class="muted" style="margin-top:6px">—</div>
        <hr style="border:none;border-top:1px solid var(--line);margin:14px 0"/>
        <h2 style="margin-top:0;font-size:1.05rem">Свежесть вакансий</h2>
        <p class="muted">Ручной фильтр для <b>Сканировать UA</b> и <b>Watcher</b>. Пишется в <code>config/ua-feeds.yml</code> → <code>max_posted_age_days</code>. Вакансии старше N дней по дате публикации не попадают в очередь.</p>
        <div class="field">
          <label>Макс. возраст (дней)</label>
          <input type="number" id="cfgMaxAge" min="1" max="90" value="7" style="max-width:120px"/>
          <span class="muted"> дефолт <b>7</b> (неделя)</span>
        </div>
        <label class="muted" style="display:flex;gap:8px;align-items:center;margin:8px 0">
          <input type="checkbox" id="cfgAllowUndated" checked/> Пропускать вакансии без даты публикации
        </label>
        <label class="muted" style="display:flex;gap:8px;align-items:center;margin:8px 0">
          <input type="checkbox" id="cfgPruneStale" checked/> Чистить уже лежащие старые из pipeline (Watcher)
        </label>
        <label class="muted" style="display:flex;gap:8px;align-items:flex-start;margin:8px 0">
          <input type="checkbox" id="cfgHmPreferUpdated" checked style="margin-top:3px"/>
          <span><b>Happy Monday</b>: считать возраст по <code>updated_at</code> (как на сайте — bump держит вакансию «свежей»).
            Выкл = только <code>published_at</code> (тогда при 7 днях почти пустая очередь).</span>
        </label>
        <hr style="border:none;border-top:1px solid var(--line);margin:14px 0"/>
        <h2 style="margin-top:0;font-size:1.05rem">Work.ua · браузер</h2>
        <p class="muted">Парсер Work.ua поднимает Chrome (Cloudflare). Пишется в <code>ua-feeds.yml</code> → <code>workua_quiet_mode</code>.</p>
        <label class="muted" style="display:flex;gap:8px;align-items:flex-start;margin:8px 0">
          <input type="checkbox" id="cfgWorkUaQuiet" checked style="margin-top:3px"/>
          <span><b>Тихий режим</b> — headless, без окна Chrome на рабочем столе (Watcher / «Сканировать UA»).<br/>
          Выкл = видимое окно (надёжнее против Cloudflare, если headless снова даёт 403).</span>
        </label>
        <hr style="border:none;border-top:1px solid var(--line);margin:14px 0"/>
        <h2 style="margin-top:0;font-size:1.05rem">Расширенный лог</h2>
        <p class="muted">Для <b>Сканировать UA</b> и <b>Watcher</b>. Пишется в <code>ua-feeds.yml</code> → <code>verbose_http_log</code>.</p>
        <label class="muted" style="display:flex;gap:8px;align-items:flex-start;margin:8px 0">
          <input type="checkbox" id="cfgVerboseHttp" style="margin-top:3px"/>
          <span><b>Вкл</b> — полный HTTP (URL, метод, заголовки, тела запросов/ответов, время).<br/>
          <b>Выкл</b> — кратко: источник, статус, число вакансий, мс.</span>
        </label>
      </div>

      <div class="card">
        <h2>Фильтр описания (body_filter)</h2>
        <p class="muted">Для <b>Сканировать UA</b> и <b>Watcher</b> → <code>ua-feeds.yml</code> → <code>body_filter</code>.
          Матч по <b>title + описанию + techStack</b> (title нужен: в RSS DOU AI/ML ключи часто только в заголовке).
          Нужен ≥1 <b>positive</b>, не должно быть <b>negative</b>.
          Через запятую или с новой строки.</p>
        <div class="field">
          <label>positive (нужны в тексте)</label>
          <textarea class="editor" id="cfgBodyPositive" style="min-height:120px" spellcheck="false"
            placeholder="PHP, Laravel, DevOps, Support, Docker, Kubernetes, AI Engineer, LLM…"></textarea>
        </div>
        <div class="field">
          <label>negative (запрещены в тексте)</label>
          <textarea class="editor" id="cfgBodyNegative" style="min-height:90px" spellcheck="false"
            placeholder="Junior, Intern, Trainee, .NET, Kotlin…"></textarea>
        </div>
      </div>

      <div class="card" id="joobleApiCard">
        <h2>Jooble API</h2>
        <p class="muted">Без ключа скан пишет ✗ Jooble и пропускает источник. Бесплатный ключ:
          <a href="https://jooble.org/api/about" target="_blank" rel="noopener">jooble.org/api/about</a>.
          Сохранение → <code>.env</code> строка <code>JOOBLE_API_KEY=...</code> (и <code>JOOBLE_LOCATION</code>), сразу в <code>process.env</code> — перезапуск admin не нужен.</p>
        <div id="joobleKeyStatus" class="muted" style="margin-bottom:8px">—</div>
        <div class="field">
          <label>JOOBLE_API_KEY</label>
          <input type="password" id="cfgJoobleApiKey" autocomplete="off" placeholder="вставь ключ с jooble.org/api/about" style="width:100%"/>
        </div>
        <div class="field">
          <label>JOOBLE_LOCATION</label>
          <input type="text" id="cfgJoobleApiLoc" placeholder="Europe, Ukraine" style="max-width:320px"/>
        </div>
        <div class="row">
          <button class="btn" type="button" onclick="saveJoobleApiKey()">Сохранить</button>
          <button class="btn secondary" type="button" onclick="loadJoobleApiKey()">Обновить</button>
        </div>
        <div id="joobleApiMsg" class="muted" style="margin-top:8px">—</div>
      </div>

      <div class="card">
        <h2>Фиды UA — источники и категории</h2>
        <p class="muted">Единый источник правды: <code>config/ua-feeds.yml</code>. Галочки <b>enabled</b> влияют на ручной скан, Watcher и Telegram. Keywords <b>body_filter</b> — карточка выше.</p>
        <p class="muted" style="margin:8px 0 4px"><b>Источники</b> (вкл/выкл):</p>
        <div class="checks" id="uaSources">
          <label><input type="checkbox" data-src="DOU" checked/> DOU</label>
          <label><input type="checkbox" data-src="Djinni" checked/> Djinni</label>
          <label><input type="checkbox" data-src="Jobico" checked/> Jobico</label>
          <label><input type="checkbox" data-src="RobotaUa" checked/> Robota</label>
          <label><input type="checkbox" data-src="WorkUa" checked/> Work</label>
          <label><input type="checkbox" data-src="HappyMonday" checked/> Happy Monday</label>
          <label><input type="checkbox" data-src="LinkedIn" checked/> LinkedIn</label>
          <label><input type="checkbox" data-src="JustJoin" checked/> JustJoin</label>
          <label><input type="checkbox" data-src="NoFluff" checked/> NoFluff</label>
          <label><input type="checkbox" data-src="WeWorkRemotely" checked/> We Work Remotely</label>
          <label><input type="checkbox" data-src="RemoteCo" checked/> Remote.co</label>
          <label><input type="checkbox" data-src="Wellfound" checked/> Wellfound</label>
          <label><input type="checkbox" data-src="Jooble" checked/> Jooble</label>
        </div>
        <p class="muted" style="margin:14px 0 4px"><b>Категории / keywords</b></p>
        <div class="field"><label>DOU</label><input type="text" id="cfgDOU" placeholder="PHP, Python, Data Science, Machine Learning, Big Data"/></div>
        <div class="field"><label>Djinni</label><input type="text" id="cfgDjinni" placeholder="PHP, Python, Data Science, Data Engineer, Data Analyst"/></div>
        <div class="field"><label>Jobico</label><input type="text" id="cfgJobico" placeholder="backend, php, frontend, python, data"/></div>
        <div class="field"><label>Robota.ua</label><input type="text" id="cfgRobotaUa" placeholder="PHP, Data Scientist, AI Engineer, Machine Learning"/></div>
        <div class="field"><label>Work.ua slugs</label><input type="text" id="cfgWorkUa" placeholder="php, python, data-scientist, machine-learning, ai"/></div>
        <div class="field"><label>Happy Monday slugs</label><input type="text" id="cfgHappyMonday" placeholder="php, python, devops, fullstack-developer, pidtrymka"/><span class="muted" style="display:block;margin-top:4px">Словарь: <a href="https://happymonday.ua/jobs-feed-categories.json" target="_blank" rel="noopener">jobs-feed-categories.json</a></span></div>
        <div class="field"><label>LinkedIn keywords</label><input type="text" id="cfgLinkedIn" placeholder="PHP, Data Scientist, AI Engineer, ML Engineer"/></div>
        <div class="field"><label>LinkedIn location</label><input type="text" id="cfgLinkedInLoc" placeholder="Ukraine"/></div>
        <div class="field"><label>JustJoin slugs</label><input type="text" id="cfgJustJoin" placeholder="php, python, data, ai, analytics"/></div>
        <div class="field"><label>NoFluff paths</label><input type="text" id="cfgNoFluff" placeholder="php, python, data, artificial-intelligence"/></div>
        <div class="field"><label>We Work Remotely</label><input type="text" id="cfgWeWorkRemotely" placeholder="programming, devops, support"/></div>
        <div class="field"><label>Remote.co</label><input type="text" id="cfgRemoteCo" placeholder="developer, customer-service"/></div>
        <div class="field"><label>Wellfound roles</label><input type="text" id="cfgWellfound" placeholder="software-engineer, backend-engineer, devops-engineer"/></div>
        <div class="field"><label>Jooble keywords</label><input type="text" id="cfgJooble" placeholder="PHP, Data Scientist, AI Engineer, LLM"/></div>
        <div class="field"><label>Jooble location</label><input type="text" id="cfgJoobleLoc" placeholder="Europe, Ukraine"/><span class="muted" style="display:block;margin-top:4px">Несколько через запятую — скан по каждому региону</span></div>
        <div class="row"><button class="btn" onclick="saveUaConfig()">Сохранить фиды, фильтры, свежесть и лог</button></div>
        <div id="uaCfgMsg" class="muted">—</div>
      </div>

      <div class="card">
        <h2>Watcher</h2>
        <div class="field">
          <label>Интервал (минуты)</label>
          <input type="number" id="watchInterval" min="1" value="10" style="max-width:120px"/>
          <button class="btn secondary" onclick="watchSetInterval()" style="margin-left:8px">Применить</button>
        </div>
        <p class="muted">TELEGRAM_BOT_TOKEN / CHAT_ID — в .env (или через Setup).</p>
        <div id="watchStatus" class="muted">—</div>
      </div>

      <div class="card">
        <h2>Документы</h2>
        <div class="tabs" id="docTabs">
          <button type="button" class="tab active" data-doc="cv.md" onclick="switchDoc(this)">cv.md</button>
          <button type="button" class="tab" data-doc="profile.yml" onclick="switchDoc(this)">profile.yml</button>
        </div>
        <textarea class="editor" id="docEditor" spellcheck="false"></textarea>
        <div class="row">
          <button class="btn" onclick="saveDoc()">Сохранить</button>
          <button class="btn secondary" onclick="reloadDoc()">Перезагрузить</button>
        </div>
        <div id="docStatus" class="muted">—</div>
      </div>

      <div class="card">
        <h2>Профиль (кратко)</h2>
        <div id="profileBox" class="muted">…</div>
      </div>
    </div>
  </div>`;

  const script = `
let _models = [];
let _currentModel = '';
let _docId = 'cv.md';

function csv(v) { return String(v||'').split(/[,;]+/).map(s=>s.trim()).filter(Boolean); }

const BROWSER_LOGIN_IDS = ['LinkedIn', 'Djinni', 'DOU', 'Jobico', 'WorkUa', 'RobotaUa', 'HappyMonday', 'RemoteCo'];
const BROWSER_LOGIN_LABELS = {
  LinkedIn: 'LinkedIn', Djinni: 'Djinni', DOU: 'DOU', Jobico: 'Jobico',
  WorkUa: 'Work.ua', RobotaUa: 'Robota.ua', HappyMonday: 'Happy Monday', RemoteCo: 'Remote.co'
};

function renderPortalAuthStatus(pa) {
  const box = document.getElementById('portalAuthStatus');
  if (!box || !pa) return;
  box.innerHTML = Object.values(pa).map(p => {
    const via = p.via === 'browser' ? 'browser' : (p.set ? 'cookie' : 'нет');
    const cls = p.set ? 'ok' : 'err';
    return \`<span class="chip">\${esc(p.label)}: <b class="\${cls}">\${esc(via)}</b></span>\`;
  }).join(' ');
}

function renderBrowserLoginBox(sessions, status, loginInFlight) {
  const box = document.getElementById('browserLoginBox');
  if (!box) return;
  const busy = loginInFlight ? String(loginInFlight) : '';
  const cancelBit = busy
    ? \`<div class="row" style="margin-bottom:8px">
        <span class="chip"><b class="err">идёт логин: \${esc(busy)}</b></span>
        <button class="btn secondary" type="button" onclick="cancelBrowserLoginUi()">Отменить логин</button>
      </div>\`
    : '';
  box.innerHTML = cancelBit + BROWSER_LOGIN_IDS.map(id => {
    const s = (sessions && sessions[id]) || {};
    const age = s.set ? (s.ageHours != null ? s.ageHours + 'ч' : 'ok') : 'нет';
    const label = BROWSER_LOGIN_LABELS[id] || id;
    const disabled = busy ? 'disabled' : '';
    return \`<div class="row" style="align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">
      <span style="min-width:90px"><b>\${esc(label)}</b></span>
      <span class="chip">сессия: <b class="\${s.set?'ok':'err'}">\${s.set ? (s.cookies + ' cookies · ' + age) : 'нет'}</b></span>
      <button class="btn" type="button" \${disabled}
        onclick="startBrowserLogin('\${id}')">Войти в браузере</button>
      <button class="btn secondary" type="button" onclick="clearBrowserLogin('\${id}')" \${s.set && !busy?'':'disabled'}>Сбросить</button>
    </div>\`;
  }).join('');
}

async function loadPortalAuth() {
  const data = await api('/api/portal-auth');
  const v = data.values || {};
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
  set('auth_LINKEDIN_LI_AT', v.LINKEDIN_LI_AT);
  set('auth_LINKEDIN_COOKIE', v.LINKEDIN_COOKIE);
  set('auth_LINKEDIN_LOCATION', v.LINKEDIN_LOCATION || 'Ukraine');
  set('auth_DJINNI_COOKIE', v.DJINNI_COOKIE);
  set('auth_DOU_COOKIE', v.DOU_COOKIE);
  set('auth_WORKUA_COOKIE', v.WORKUA_COOKIE);
  set('auth_ROBOTA_COOKIE', v.ROBOTA_COOKIE);
  set('auth_HAPPYMONDAY_COOKIE', v.HAPPYMONDAY_COOKIE);
  renderPortalAuthStatus(data.status);
  renderBrowserLoginBox(data.browserSessions, data.status, data.loginInFlight);
  document.getElementById('portalAuthMsg').textContent = 'Статус обновлён';
  // Карточка Jooble API (отдельная) — тот же /api/portal-auth
  applyJoobleApiFields(v);
}

/** Подсказка при старте headed-login — своя для каждого портала (не work.ua для всех). */
function browserLoginHint(portalId) {
  // Общее: подключаемся к вашему Chrome (профиль Oleg), не к пустому Playwright.
  const oleg =
    'Вкладка откроется в вашем Chrome (профиль Oleg). Если не вышло — chrome://inspect → Allow remote debugging.';
  if (portalId === 'WorkUa') {
    return oleg + ' Пройдите Cloudflare/логин на work.ua (до 5 мин); сессия → data/auth/WorkUa-storage.json';
  }
  if (portalId === 'Jobico') {
    return oleg + ' jobico.io/en/login — войдите как кандидат (до 5 мин). Резюме в профиле Jobico нужно для «Ответить».';
  }
  if (portalId === 'DOU') {
    return oleg + ' dou.ua/login — войдите (до 5 мин); сессия → data/auth/DOU-storage.json';
  }
  if (portalId === 'Djinni') {
    return oleg + ' djinni.co/login — войдите как кандидат (до 5 мин). Резюме в профиле Djinni нужно для «Ответить».';
  }
  if (portalId === 'RemoteCo') {
    return oleg + ' remote.co/login — войдите (до 5 мин). Сессия может помочь обойти Akamai 403 при скане.';
  }
  if (portalId === 'HappyMonday') {
    return oleg + ' happymonday.ua/login — войдите (до 5 мин); сессия → data/auth/HappyMonday-storage.json. Публичный feed работает и без входа.';
  }
  return oleg + ' Войдите в ' + portalId + ' (до 5 мин); сессия → data/auth/' + portalId + '-storage.json';
}

async function startBrowserLogin(portalId, opts) {
  const force = !!(opts && opts.force);
  const msg = document.getElementById('portalAuthMsg');
  if (!msg) return alert('Нет блока статуса (portalAuthMsg)');
  // Сразу блокируем кнопки — иначе повторный клик выглядит как «ничего не происходит»
  renderBrowserLoginBox({}, {}, portalId);
  msg.innerHTML = '<span class="ok">' + esc(browserLoginHint(portalId)) +
    (force ? ' · force-restart' : '') + '</span>';
  try {
    // Долгий запрос — AbortSignal не ставим (ждём ручной вход)
    const r = await fetch('/api/portal-auth/browser-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portalId, force }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      // Типичный lock: предложить force
      const err = data.error || ('HTTP ' + r.status);
      if (/Уже идёт логин/i.test(err) && !force) {
        msg.innerHTML = '<span class="err">' + esc(err) +
          '</span> <button class="btn tiny" type="button" onclick="startBrowserLogin(\\'' +
          portalId + '\\',{force:true})">Перезапустить</button>';
        renderBrowserLoginBox(data.browserSessions, data.status, data.loginInFlight);
        return;
      }
      throw new Error(err);
    }
    renderPortalAuthStatus(data.status);
    renderBrowserLoginBox(data.browserSessions, data.status, data.loginInFlight);
    msg.innerHTML = '<span class="ok" style="white-space:pre-wrap">' + esc(data.message || 'Сессия сохранена') + '</span>';
  } catch (e) {
    msg.innerHTML = '<span class="err" style="white-space:pre-wrap">' + esc(e.message) + '</span>';
    // Снять UI-lock: перечитать реальный статус
    try { await loadPortalAuth(); } catch { /* ignore */ }
  }
}

async function cancelBrowserLoginUi() {
  const msg = document.getElementById('portalAuthMsg');
  try {
    const data = await api('/api/portal-auth/browser-login-cancel', {
      method: 'POST',
      body: '{}',
    });
    renderPortalAuthStatus(data.status);
    renderBrowserLoginBox(data.browserSessions, data.status, data.loginInFlight);
    if (msg) msg.textContent = 'Логин отменён' + (data.cancelled ? (' (' + data.cancelled + ')') : '');
  } catch (e) {
    if (msg) msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>';
  }
}

async function clearBrowserLogin(portalId) {
  const msg = document.getElementById('portalAuthMsg');
  try {
    const data = await api('/api/portal-auth/browser-clear', {
      method: 'POST',
      body: JSON.stringify({ portalId }),
    });
    renderPortalAuthStatus(data.status);
    renderBrowserLoginBox(data.browserSessions, data.status, data.loginInFlight);
    msg.textContent = portalId + ': сессия сброшена';
  } catch (e) {
    msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>';
  }
}

async function savePortalAuth() {
  const get = (id) => document.getElementById(id)?.value || '';
  const msg = document.getElementById('portalAuthMsg');
  msg.textContent = '…';
  try {
    const data = await api('/api/portal-auth', {
      method: 'POST',
      body: JSON.stringify({
        LINKEDIN_LI_AT: get('auth_LINKEDIN_LI_AT'),
        LINKEDIN_COOKIE: get('auth_LINKEDIN_COOKIE'),
        LINKEDIN_LOCATION: get('auth_LINKEDIN_LOCATION'),
        DJINNI_COOKIE: get('auth_DJINNI_COOKIE'),
        DOU_COOKIE: get('auth_DOU_COOKIE'),
        WORKUA_COOKIE: get('auth_WORKUA_COOKIE'),
        ROBOTA_COOKIE: get('auth_ROBOTA_COOKIE'),
        HAPPYMONDAY_COOKIE: get('auth_HAPPYMONDAY_COOKIE'),
      }),
    });
    renderPortalAuthStatus(data.status);
    msg.innerHTML = '<span class="ok">Сохранено</span> ' + esc((data.updated||[]).join(', '));
  } catch (e) { msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>'; }
}

/** Статус + поля карточки Jooble API */
function applyJoobleApiFields(v) {
  const keyEl = document.getElementById('cfgJoobleApiKey');
  const locEl = document.getElementById('cfgJoobleApiLoc');
  const st = document.getElementById('joobleKeyStatus');
  const key = (v && v.JOOBLE_API_KEY) || '';
  if (keyEl && document.activeElement !== keyEl) keyEl.value = key;
  if (locEl) locEl.value = (v && v.JOOBLE_LOCATION) || 'Ukraine';
  if (st) {
    st.innerHTML = key
      ? '<span class="ok">ключ задан (' + key.length + ' симв.)</span> — Jooble будет сканироваться'
      : '<span class="err">ключ пустой</span> — источник Jooble пропускается';
  }
}
async function loadJoobleApiKey() {
  const data = await api('/api/portal-auth');
  applyJoobleApiFields(data.values || {});
  const msg = document.getElementById('joobleApiMsg');
  if (msg) msg.textContent = 'Статус обновлён';
}
async function saveJoobleApiKey() {
  const msg = document.getElementById('joobleApiMsg');
  msg.textContent = '…';
  try {
    const key = (document.getElementById('cfgJoobleApiKey')?.value || '').trim();
    const loc = (document.getElementById('cfgJoobleApiLoc')?.value || '').trim() || 'Ukraine';
    const data = await api('/api/portal-auth', {
      method: 'POST',
      body: JSON.stringify({
        JOOBLE_API_KEY: key,
        JOOBLE_LOCATION: loc,
      }),
    });
    applyJoobleApiFields(data.values || { JOOBLE_API_KEY: key, JOOBLE_LOCATION: loc });
    // Синхрон location в ua-feeds (поле Jooble location в фидах)
    const feedLoc = document.getElementById('cfgJoobleLoc');
    if (feedLoc) feedLoc.value = loc;
    msg.innerHTML = key
      ? '<span class="ok">Сохранено в .env</span> · JOOBLE_API_KEY + LOCATION · скан Jooble готов'
      : '<span class="err">Сохранено пустое значение</span> — Jooble снова будет пропускаться';
  } catch (e) {
    msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>';
  }
}

function renderModelSelect(filter = '') {
  const sel = document.getElementById('modelSelect');
  if (!sel) return;
  const q = filter.trim().toLowerCase();
  const list = q ? _models.filter(m => (m.name+m.id).toLowerCase().includes(q)) : _models;
  sel.innerHTML = list.map(m =>
    \`<option value="\${esc(m.id)}" \${m.id===_currentModel?'selected':''}>\${esc(m.label)}</option>\`
  ).join('') || '<option value="">—</option>';
  updateModelMeta();
}
function updateModelMeta() {
  const m = _models.find(x => x.id === document.getElementById('modelSelect')?.value);
  const box = document.getElementById('modelMeta');
  if (!m) { box.textContent = '—'; return; }
  box.innerHTML = \`<b>\${esc(m.id)}</b><br/>in \${esc(m.prompt_label)} / out \${esc(m.completion_label)} per 1M\`;
}
function filterModels() { renderModelSelect(document.getElementById('modelFilter').value); }
async function loadModels(refresh) {
  const box = document.getElementById('modelMeta');
  box.textContent = 'Загрузка…';
  try {
    const data = await api('/api/models' + (refresh ? '?refresh=1' : ''));
    _models = data.models || [];
    _currentModel = data.current || '';
    renderModelSelect(document.getElementById('modelFilter').value);
    box.textContent = _models.length + ' моделей · ' + _currentModel;
    updateModelMeta();
  } catch (e) { box.innerHTML = '<span class="err">' + esc(e.message) + '</span>'; }
}
async function saveModel() {
  const id = document.getElementById('modelSelect').value;
  if (!id) return;
  const data = await api('/api/models', { method: 'POST', body: JSON.stringify({ model: id }) });
  _currentModel = data.model;
  document.getElementById('modelMeta').innerHTML = '<span class="ok">Сохранено</span> ' + esc(data.model);
}
document.getElementById('modelSelect')?.addEventListener('change', updateModelMeta);

/** enabled-флаг источника из галочки Настроек (#uaSources). */
function srcEnabled(key) {
  const el = document.querySelector('#uaSources input[data-src="' + key + '"]');
  return el ? !!el.checked : true;
}

function loadUaFields(cfg) {
  const s = cfg?.sources || {};
  // Галочки источников — единый enabled для скан / Watcher / Telegram
  for (const el of document.querySelectorAll('#uaSources input[data-src]')) {
    const src = s[el.dataset.src];
    el.checked = src ? src.enabled !== false : true;
  }
  const set = (id, cats) => {
    const el = document.getElementById(id);
    if (el) el.value = (cats || []).join(', ');
  };
  set('cfgDOU', s.DOU?.categories);
  set('cfgDjinni', s.Djinni?.categories);
  set('cfgJobico', s.Jobico?.categories);
  set('cfgRobotaUa', s.RobotaUa?.categories);
  set('cfgWorkUa', s.WorkUa?.categories);
  set('cfgHappyMonday', s.HappyMonday?.categories);
  set('cfgLinkedIn', s.LinkedIn?.categories);
  set('cfgJustJoin', s.JustJoin?.categories);
  set('cfgNoFluff', s.NoFluff?.categories);
  set('cfgWeWorkRemotely', s.WeWorkRemotely?.categories);
  set('cfgRemoteCo', s.RemoteCo?.categories);
  set('cfgWellfound', s.Wellfound?.categories);
  set('cfgJooble', s.Jooble?.categories);
  const loc = document.getElementById('cfgLinkedInLoc');
  if (loc) loc.value = s.LinkedIn?.location || cfg?.linkedin_location || 'Ukraine';
  const jloc = document.getElementById('cfgJoobleLoc');
  if (jloc) {
    // Массив [Europe, Ukraine] или строка «Europe, Ukraine»
    const rawLoc = s.Jooble?.location ?? cfg?.jooble_location ?? 'Ukraine';
    jloc.value = Array.isArray(rawLoc) ? rawLoc.join(', ') : String(rawLoc || 'Ukraine');
  }
  const age = document.getElementById('cfgMaxAge');
  if (age) age.value = cfg?.max_posted_age_days ?? 7;
  const und = document.getElementById('cfgAllowUndated');
  if (und) und.checked = cfg?.allow_undated_offers !== false;
  const prune = document.getElementById('cfgPruneStale');
  if (prune) prune.checked = cfg?.prune_stale_pending !== false;
  // Happy Monday: свежесть по updated_at (дефолт вкл.)
  const hmUpd = document.getElementById('cfgHmPreferUpdated');
  if (hmUpd) hmUpd.checked = s.HappyMonday?.prefer_updated_at !== false;
  const verb = document.getElementById('cfgVerboseHttp');
  if (verb) verb.checked = cfg?.verbose_http_log === true;
  // Work.ua тихий режим (headless) — дефолт вкл.
  const quiet = document.getElementById('cfgWorkUaQuiet');
  if (quiet) quiet.checked = cfg?.workua_quiet_mode !== false;
  // body_filter positive / negative
  const bf = cfg?.body_filter || cfg?.title_filter || {};
  const posEl = document.getElementById('cfgBodyPositive');
  const negEl = document.getElementById('cfgBodyNegative');
  if (posEl) posEl.value = (bf.positive || []).join(', ');
  if (negEl) negEl.value = (bf.negative || []).join(', ');
}

async function saveUaConfig() {
  const msg = document.getElementById('uaCfgMsg');
  msg.textContent = '…';
  try {
    const data = await api('/api/ua-config', {
      method: 'POST',
      body: JSON.stringify({
        sources: {
          DOU: { enabled: srcEnabled('DOU'), categories: csv(document.getElementById('cfgDOU').value) },
          Djinni: { enabled: srcEnabled('Djinni'), categories: csv(document.getElementById('cfgDjinni').value) },
          Jobico: { enabled: srcEnabled('Jobico'), categories: csv(document.getElementById('cfgJobico').value) },
          RobotaUa: { enabled: srcEnabled('RobotaUa'), categories: csv(document.getElementById('cfgRobotaUa').value) },
          WorkUa: { enabled: srcEnabled('WorkUa'), categories: csv(document.getElementById('cfgWorkUa').value) },
          HappyMonday: {
            enabled: srcEnabled('HappyMonday'),
            categories: csv(document.getElementById('cfgHappyMonday').value),
            // Свежесть: updated_at vs published_at (чекбокс в блоке «Свежесть вакансий»)
            prefer_updated_at: !!document.getElementById('cfgHmPreferUpdated')?.checked,
          },
          LinkedIn: {
            enabled: srcEnabled('LinkedIn'),
            categories: csv(document.getElementById('cfgLinkedIn').value),
            location: document.getElementById('cfgLinkedInLoc').value.trim() || 'Ukraine',
          },
          JustJoin: { enabled: srcEnabled('JustJoin'), categories: csv(document.getElementById('cfgJustJoin').value) },
          NoFluff: { enabled: srcEnabled('NoFluff'), categories: csv(document.getElementById('cfgNoFluff').value) },
          WeWorkRemotely: {
            enabled: srcEnabled('WeWorkRemotely'),
            categories: csv(document.getElementById('cfgWeWorkRemotely').value),
          },
          RemoteCo: {
            enabled: srcEnabled('RemoteCo'),
            categories: csv(document.getElementById('cfgRemoteCo').value),
          },
          Wellfound: {
            enabled: srcEnabled('Wellfound'),
            categories: csv(document.getElementById('cfgWellfound').value),
          },
          Jooble: {
            enabled: srcEnabled('Jooble'),
            categories: csv(document.getElementById('cfgJooble').value),
            location: document.getElementById('cfgJoobleLoc').value.trim() || 'Ukraine',
          },
        },
        linkedin_location: document.getElementById('cfgLinkedInLoc').value.trim() || 'Ukraine',
        jooble_location: document.getElementById('cfgJoobleLoc').value.trim() || 'Ukraine',
        max_posted_age_days: Number(document.getElementById('cfgMaxAge')?.value) || 7,
        allow_undated_offers: !!document.getElementById('cfgAllowUndated')?.checked,
        prune_stale_pending: !!document.getElementById('cfgPruneStale')?.checked,
        verbose_http_log: !!document.getElementById('cfgVerboseHttp')?.checked,
        workua_quiet_mode: !!document.getElementById('cfgWorkUaQuiet')?.checked,
        body_filter: {
          positive: document.getElementById('cfgBodyPositive')?.value || '',
          negative: document.getElementById('cfgBodyNegative')?.value || '',
        },
      }),
    });
    const days = data.config?.max_posted_age_days ?? 7;
    const verb = data.config?.verbose_http_log === true ? 'полный' : 'краткий';
    const quietOn = data.config?.workua_quiet_mode !== false;
    const posN = (data.config?.body_filter?.positive || []).length;
    const negN = (data.config?.body_filter?.negative || []).length;
    msg.innerHTML = '<span class="ok">Сохранено ua-feeds.yml</span> · свежесть ' + days +
      ' дн. · filter +' + posN + '/−' + negN + ' · HTTP: ' + verb +
      ' · Work.ua: ' + (quietOn ? 'тихий' : 'с окном') + ' · скан + Watcher + TG';
    loadUaFields(data.config);
  } catch (e) { msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>'; }
}

async function watchSetInterval() {
  const min = Number(document.getElementById('watchInterval').value) || 10;
  const w = await api('/api/watcher/interval', { method: 'POST', body: JSON.stringify({ minutes: min }) });
  document.getElementById('watchStatus').textContent = 'Интервал: ' + w.intervalMin + ' мин';
}

function switchDoc(btn) {
  document.querySelectorAll('#docTabs .tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  _docId = btn.dataset.doc;
  reloadDoc();
}
async function reloadDoc() {
  const st = document.getElementById('docStatus');
  st.textContent = '…';
  try {
    const data = await api('/api/files/' + encodeURIComponent(_docId));
    document.getElementById('docEditor').value = data.content || '';
    st.textContent = _docId + ' · ' + (data.content||'').length + ' симв.';
  } catch (e) { st.innerHTML = '<span class="err">' + esc(e.message) + '</span>'; }
}
async function saveDoc() {
  const st = document.getElementById('docStatus');
  try {
    await api('/api/files/' + encodeURIComponent(_docId), {
      method: 'PUT',
      body: JSON.stringify({ content: document.getElementById('docEditor').value }),
    });
    st.innerHTML = '<span class="ok">Сохранено</span> ' + esc(_docId);
  } catch (e) { st.innerHTML = '<span class="err">' + esc(e.message) + '</span>'; }
}

async function loadCvPromptsUi() {
  const msg = document.getElementById('cvPromptsMsg');
  try {
    const data = await api('/api/cv-prompts');
    const ai = document.getElementById('promptAi');
    const php = document.getElementById('promptPhp');
    const devops = document.getElementById('promptDevops');
    const python = document.getElementById('promptPython');
    const support = document.getElementById('promptSupport');
    if (ai) ai.value = data.ai || '';
    if (php) php.value = data.php || data.hr || '';
    if (devops) devops.value = data.devops || '';
    if (python) python.value = data.python || '';
    if (support) support.value = data.support || '';
    if (msg) {
      msg.textContent = (data.fromFile ? 'из файла · ' : 'дефолты кода · ') +
        (data.path || '') + ' · AI ' + (data.ai||'').length +
        ' / PHP ' + ((data.php||data.hr)||'').length +
        ' / DevOps ' + (data.devops||'').length +
        ' / Py ' + (data.python||'').length +
        ' / Sup ' + (data.support||'').length + ' симв.';
    }
  } catch (e) {
    if (msg) msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>';
  }
}
async function saveCvPrompts() {
  const msg = document.getElementById('cvPromptsMsg');
  msg.textContent = '…';
  try {
    const data = await api('/api/cv-prompts', {
      method: 'POST',
      body: JSON.stringify({
        ai: document.getElementById('promptAi')?.value || '',
        php: document.getElementById('promptPhp')?.value || '',
        devops: document.getElementById('promptDevops')?.value || '',
        python: document.getElementById('promptPython')?.value || '',
        support: document.getElementById('promptSupport')?.value || '',
      }),
    });
    msg.innerHTML = '<span class="ok">Сохранено</span> ' + esc(data.path || '');
    await loadCvPromptsUi();
  } catch (e) {
    msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>';
  }
}
async function resetCvPrompts(which) {
  if (!confirm('Сбросить промпт «' + which + '» к дефолту из кода?')) return;
  const msg = document.getElementById('cvPromptsMsg');
  try {
    await api('/api/cv-prompts/reset', {
      method: 'POST',
      body: JSON.stringify({ which }),
    });
    msg.innerHTML = '<span class="ok">Сброшено</span> ' + esc(which);
    await loadCvPromptsUi();
  } catch (e) {
    msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>';
  }
}

/** Лимит строк очереди Recruiter — тот же localStorage, что селект «Показать». */
const PENDING_LIMIT_ALLOWED = new Set(['50', '100', '200', '300', '500', '1000', '2000', '0']);
function getPendingLimitSetting() {
  try {
    let v = localStorage.getItem('naymiPendingLimit');
    if (v === 'all') v = '0';
    if (v != null && PENDING_LIMIT_ALLOWED.has(String(v))) return String(v);
  } catch { /* ignore */ }
  return '200';
}
function syncPendingLimitSettingUi() {
  const sel = document.getElementById('cfgPendingLimit');
  if (!sel) return;
  const want = getPendingLimitSetting();
  sel.value = [...sel.options].some((o) => o.value === want) ? want : '200';
  const msg = document.getElementById('cfgPendingLimitMsg');
  if (msg) {
    msg.textContent = want === '0'
      ? 'Сейчас: все строки очереди'
      : ('Сейчас: ' + want + ' свежих сверху');
  }
}
function savePendingLimitSetting() {
  const sel = document.getElementById('cfgPendingLimit');
  const msg = document.getElementById('cfgPendingLimitMsg');
  let v = String(sel?.value ?? '200');
  if (v === 'all') v = '0';
  if (!PENDING_LIMIT_ALLOWED.has(v)) v = '200';
  try { localStorage.setItem('naymiPendingLimit', v); } catch (e) {
    if (msg) msg.innerHTML = '<span class="err">' + esc(e.message) + '</span>';
    return;
  }
  if (sel) sel.value = v;
  if (msg) {
    msg.innerHTML = '<span class="ok">Сохранено</span> · ' +
      (v === '0' ? 'все' : v) +
      ' · открой/обнови Recruiter, чтобы применить';
  }
}

async function init() {
  const s = await api('/api/status');
  loadUaFields(s.uaConfig);
  syncPendingLimitSettingUi();
  const p = s.profile;
  document.getElementById('profileBox').innerHTML = p
    ? \`<b>\${esc(p.name)}</b><br/>\${esc(p.email)}<br/>\${esc(p.headline)}\`
    : '—';
  if (s.watcher?.intervalMin) document.getElementById('watchInterval').value = s.watcher.intervalMin;
  document.getElementById('watchStatus').textContent = s.watcher?.running
    ? 'Watcher RUNNING · ' + s.watcher.intervalMin + ' мин'
    : 'Watcher stopped · ' + (s.watcher?.intervalMin || 10) + ' мин';
  await loadPortalAuth();
  await reloadDoc();
  await loadCvPromptsUi();
  // Автозагрузка списка моделей OpenRouter для селекта
  const modelMeta = document.getElementById('modelMeta');
  if (!s.openrouter) {
    if (modelMeta) {
      modelMeta.innerHTML = '<span class="err">Нет OPENROUTER_API_KEY</span> — кнопка CV не сработает';
    }
  } else {
    await loadModels(false);
  }
}
init().catch(e => alert(e.message));
`;

  return shell({ title: 'Naymi AI — Настройки', active: 'settings', body, script });
}
