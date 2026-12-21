/**
 * Read / write data/pipeline.md inbox (Pendientes / Procesadas sections).
 *
 * Line format (current):
 *   - [ ] url | company | title | postedAt | source | location | scannedAt
 * scannedAt: YYYY-MM-DD HH:MM:SS (local) или legacy YYYY-MM-DD
 * location: город, страна или «Remote» / «віддалено» (может быть пустым).
 * Legacy без location и без scannedAt всё ещё читается.
 *
 * Важно: в company/title/source символ `|` запрещён (заменяется на `·`),
 * иначе разбор колонок ломается и «Скан» в UI пустой.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { todayISO, nowLocalDateTime, isPostedWithinDays } from './date-utils.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PIPELINE_PATH = join(ROOT, 'data', 'pipeline.md');
export const SCAN_HISTORY_PATH = join(ROOT, 'data', 'scan-history.tsv');
/** Sidecar: url → краткое описание вакансии (в pipeline.md не влезает из‑за `|`). */
export const VACANCY_SUMMARIES_PATH = join(ROOT, 'data', 'vacancy-summaries.json');
/** Sidecar: url → ISO-время отметки «просмотрено» (колонка в очереди Recruiter). */
export const VACANCY_VIEWED_PATH = join(ROOT, 'data', 'vacancy-viewed.json');
/** Макс. длина описания в модалке очереди (раньше 500 — слишком коротко). */
const SUMMARY_STORE_LEN = 2500;

const DEFAULT_PIPELINE = `# Pipeline inbox

Add job URLs here, or let scanners / Admin append matches.

## Pendientes

## Procesadas
`;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Дата или дата+время скана (целиком поле) */
const SCANNED_AT_RE =
  /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/;

export function ensurePipelineFile() {
  mkdirSync(dirname(PIPELINE_PATH), { recursive: true });
  if (!existsSync(PIPELINE_PATH)) {
    writeFileSync(PIPELINE_PATH, DEFAULT_PIPELINE, 'utf-8');
  }
}

/** Убрать `|` из текстовых полей — иначе ломается TSV-подобный формат строки. */
export function sanitizeField(s) {
  return String(s || '')
    .replace(/\|/g, '·')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeScannedAt(raw) {
  const s = String(raw || '').trim();
  if (!SCANNED_AT_RE.test(s)) return '';
  return s.replace('T', ' ');
}

/**
 * Разбор с конца: scannedAt → source → postedAt → company + title (title может быть склеен).
 * Так переживают старые строки, где в title был `|`.
 */
export function parsePendingLine(rest) {
  const urlMatch = rest.match(/^(https?:\/\/\S+)\s*(.*)$/);
  if (!urlMatch) return null;
  const url = urlMatch[1].trim();
  let parts = (urlMatch[2] || '')
    .replace(/^\|\s*/, '')
    .split('|')
    .map((p) => p.trim());

  let scannedAt = '';
  let postedAt = '';
  let source = '';

  // 1) scannedAt — последнее поле, если это дата/дата-время
  if (parts.length >= 1 && SCANNED_AT_RE.test(parts[parts.length - 1] || '')) {
    scannedAt = normalizeScannedAt(parts.pop());
  }

  // 2) Новый формат: … | postedAt | source | location
  //    (location — отдельное поле; пустая строка тоже считается полем).
  //    Старый формат без location: … | postedAt | source — не трогаем, если
  //    третье с конца не дата.
  let location = '';
  if (
    parts.length >= 5 &&
    (DATE_RE.test(parts[parts.length - 3] || '') || parts[parts.length - 3] === '')
  ) {
    location = sanitizeField(parts.pop());
    source = sanitizeField(parts.pop());
    const postedRaw = parts.pop();
    postedAt = DATE_RE.test(postedRaw) ? postedRaw.slice(0, 10) : '';
  } else if (parts.length >= 2) {
    const maybeSource = parts[parts.length - 1];
    const maybePosted = parts[parts.length - 2];
    if (DATE_RE.test(maybePosted) || maybePosted === '') {
      postedAt = DATE_RE.test(maybePosted) ? maybePosted.slice(0, 10) : '';
      source = sanitizeField(maybeSource);
      parts = parts.slice(0, -2);
    } else if (DATE_RE.test(maybeSource)) {
      postedAt = maybeSource.slice(0, 10);
      parts = parts.slice(0, -1);
    } else if (maybeSource) {
      source = sanitizeField(maybeSource);
      parts = parts.slice(0, -1);
      if (parts.length >= 1 && (DATE_RE.test(parts[parts.length - 1]) || parts[parts.length - 1] === '')) {
        const p = parts.pop();
        postedAt = DATE_RE.test(p) ? p.slice(0, 10) : '';
      }
    }
  } else if (parts.length === 1 && DATE_RE.test(parts[0])) {
    postedAt = parts.pop().slice(0, 10);
  }

  const company = sanitizeField(parts[0] || '');
  const title = sanitizeField(parts.slice(1).join(' · '));

  return { url, company, title, postedAt, source, location, scannedAt };
}

/**
 * Очередь Recruiter = «что только что нашли».
 * Сортировка: scannedAt desc (когда попало в pipeline / TG), затем postedAt.
 *
 * Раньше первым шёл postedAt — JustJoin/NoFluff без даты публикации
 * уезжали ниже ~120 видимых строк, хотя Telegram уже уведомил.
 */
export function sortPendingByScanDate(items) {
  return [...items].sort((a, b) => {
    const sa = a.scannedAt || '';
    const sb = b.scannedAt || '';
    if (sa && sb && sa !== sb) return sa < sb ? 1 : -1;
    if (sa && !sb) return -1;
    if (!sa && sb) return 1;
    const pa = a.postedAt || '';
    const pb = b.postedAt || '';
    if (pa && pb && pa !== pb) return pa < pb ? 1 : -1;
    if (pa && !pb) return -1;
    if (!pa && pb) return 1;
    return 0;
  });
}

/**
 * Убрать из Pendientes вакансии старше maxDays по postedAt.
 * Без даты — оставляем (если allowUndated) или удаляем.
 * @returns {{ removed: number, kept: number }}
 */
export function pruneStalePending(maxDays, { allowUndated = true } = {}) {
  if (maxDays == null || !Number.isFinite(Number(maxDays)) || Number(maxDays) < 0) {
    return { removed: 0, kept: listPending().length };
  }
  const all = listPending();
  const kept = all.filter((row) =>
    isPostedWithinDays(row.postedAt, Number(maxDays), { allowUndated })
  );
  writePendingSection(kept);
  return { removed: all.length - kept.length, kept: kept.length };
}

/** Нормализовать текст описания для sidecar / UI. */
export function normalizeOfferSummary(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SUMMARY_STORE_LEN);
}

/**
 * Выбрать наиболее полный текст для модалки: body (без title) или summary.
 * Раньше брали короткий summary (260) и игнорировали длинный body.
 */
export function pickOfferDescriptionText(o) {
  const title = String(o?.title || '').trim();
  let summary = String(o?.summary || '').trim();
  let body = String(o?.body || '').trim();
  // body часто = «title\\nописание» — убираем заголовок, он уже в шапке модалки
  if (title && body) {
    if (body.startsWith(title)) {
      body = body.slice(title.length).replace(/^[\s\n:·\-–—|]+/, '');
    } else {
      const firstLine = body.split(/\n/)[0] || '';
      if (firstLine.trim() === title) {
        body = body.slice(firstLine.length).replace(/^[\s\n:·\-–—|]+/, '');
      }
    }
  }
  if (title && summary.startsWith(title)) {
    summary = summary.slice(title.length).replace(/^[\s\n:·\-–—|]+/, '');
  }
  const a = normalizeOfferSummary(summary);
  const b = normalizeOfferSummary(body);
  return b.length > a.length ? b : a;
}

/** Прочитать map url → summary из data/vacancy-summaries.json. */
export function loadVacancySummaries() {
  try {
    if (!existsSync(VACANCY_SUMMARIES_PATH)) return {};
    const j = JSON.parse(readFileSync(VACANCY_SUMMARIES_PATH, 'utf-8'));
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  } catch {
    return {};
  }
}

/**
 * Сохранить/обновить описания по URL.
 * Берём более полный текст; короткий новый не затирает уже сохранённый длинный.
 * @param {Array<{url?:string, title?:string, summary?:string, body?:string}>} offers
 * @param {{ pruneToUrls?: Set<string>|string[] }} [opts]
 */
export function upsertVacancySummaries(offers, opts = {}) {
  if (!offers?.length && !opts.pruneToUrls) return { saved: 0 };
  mkdirSync(dirname(VACANCY_SUMMARIES_PATH), { recursive: true });
  const map = loadVacancySummaries();
  let saved = 0;
  for (const o of offers || []) {
    const url = String(o?.url || '').trim();
    if (!url) continue;
    const text = pickOfferDescriptionText(o);
    if (!text) continue;
    const prev = map[url] || '';
    // Не укорачиваем уже сохранённое более полное описание
    if (prev && text.length <= prev.length && text !== prev) continue;
    if (text === prev) continue;
    map[url] = text;
    saved += 1;
  }
  if (opts.pruneToUrls) {
    const keep = opts.pruneToUrls instanceof Set
      ? opts.pruneToUrls
      : new Set(opts.pruneToUrls);
    for (const key of Object.keys(map)) {
      if (!keep.has(key)) delete map[key];
    }
  }
  writeFileSync(VACANCY_SUMMARIES_PATH, JSON.stringify(map, null, 0), 'utf-8');
  return { saved, total: Object.keys(map).length };
}

/**
 * Прочитанный map url → ISO «когда отметили просмотренной».
 * Файл data/vacancy-viewed.json — отдельно от CV, чтобы ✕ PDF не сбрасывал метку.
 */
export function loadVacancyViewed() {
  try {
    if (!existsSync(VACANCY_VIEWED_PATH)) return {};
    const j = JSON.parse(readFileSync(VACANCY_VIEWED_PATH, 'utf-8'));
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  } catch {
    return {};
  }
}

/**
 * Вкл/выкл отметки «просмотрено» для URL вакансии.
 * @param {string} url
 * @param {boolean} viewed
 * @returns {{ ok: boolean, url: string, viewed: boolean, viewedAt: string|null }}
 */
export function setVacancyViewed(url, viewed) {
  const u = String(url || '').trim();
  if (!u) throw new Error('url required');
  mkdirSync(dirname(VACANCY_VIEWED_PATH), { recursive: true });
  const map = loadVacancyViewed();
  let viewedAt = null;
  if (viewed) {
    viewedAt = new Date().toISOString();
    map[u] = viewedAt;
  } else {
    delete map[u];
  }
  writeFileSync(VACANCY_VIEWED_PATH, JSON.stringify(map, null, 0), 'utf-8');
  return { ok: true, url: u, viewed: Boolean(viewed), viewedAt };
}

/**
 * Полный текст описания вакансии из sidecar (для модалки «Опис.»).
 * @param {string} url
 * @returns {string}
 */
export function getVacancySummary(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  const map = loadVacancySummaries();
  return map[u] ? String(map[u]) : '';
}

/**
 * Parse pending checkbox lines, sorted by freshness.
 * По умолчанию НЕ тащит полные summary в каждую строку (это раздувало /api/status до МБ
 * и вешало Recruiter). Вместо этого hasSummary=true; полный текст — getVacancySummary / API.
 *
 * @param {{ includeSummaries?: boolean }} [opts]
 */
export function listPending(opts = {}) {
  ensurePipelineFile();
  const text = readFileSync(PIPELINE_PATH, 'utf-8');
  const pending = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^- \[ \] (.+)$/);
    if (!m) continue;
    const row = parsePendingLine(m[1]);
    if (row) pending.push(row);
  }
  const sorted = sortPendingByScanDate(pending);
  const summaries = loadVacancySummaries();
  const viewed = loadVacancyViewed();
  const wantFull = opts.includeSummaries === true;
  for (const row of sorted) {
    const s = summaries[row.url];
    if (s) {
      // Флаг для кнопки «Опис.» без вставки 2–3 КБ на каждую строку в JSON/DOM
      row.hasSummary = true;
      if (wantFull) row.summary = s;
    }
    // ISO-метка из vacancy-viewed.json → колонка «Смотр.» в UI
    const at = viewed[row.url];
    if (at) row.viewedAt = String(at);
  }
  return sorted;
}

export function listProcessed() {
  ensurePipelineFile();
  const text = readFileSync(PIPELINE_PATH, 'utf-8');
  const items = [];
  const re = /^- \[x\] ([^\n]+)/gm;
  let m;
  while ((m = re.exec(text))) {
    items.push({ line: m[1].trim() });
  }
  return items;
}

/** Только счётчик Procesadas — без массива (дешевле для /api/status). */
export function countProcessed() {
  ensurePipelineFile();
  const text = readFileSync(PIPELINE_PATH, 'utf-8');
  let n = 0;
  const re = /^- \[x\] /gm;
  while (re.exec(text)) n += 1;
  return n;
}

function formatOfferLine(o, { backfillScanAt = '' } = {}) {
  const postedAt = o.postedAt || '';
  const source = sanitizeField(o.source || '');
  // Город / страна / remote — колонка «Локация» в очереди. Пустое поле сохраняем,
  // чтобы разбор не спутал source со scannedAt.
  const location = sanitizeField(o.location);
  // Всегда пишем scannedAt — иначе колонка «Скан» в Recruiter пустая
  const scannedAt = normalizeScannedAt(o.scannedAt) || backfillScanAt || nowLocalDateTime();
  return `- [ ] ${o.url} | ${sanitizeField(o.company)} | ${sanitizeField(o.title)} | ${postedAt} | ${source} | ${location} | ${scannedAt}`;
}

/** Перезаписать секцию Pendientes отсортированным списком. */
function writePendingSection(items) {
  ensurePipelineFile();
  let text = readFileSync(PIPELINE_PATH, 'utf-8');
  const marker = '## Pendientes';
  let idx = text.indexOf(marker);
  if (idx === -1) {
    text += `\n${marker}\n\n## Procesadas\n`;
    idx = text.indexOf(marker);
  }
  const afterMarker = idx + marker.length;
  const nextSection = text.indexOf('\n## ', afterMarker);
  const head = text.slice(0, afterMarker);
  const tail = nextSection === -1 ? '\n\n## Procesadas\n' : text.slice(nextSection);
  const fill = nowLocalDateTime();
  const sorted = sortPendingByScanDate(items);
  const body =
    sorted.length > 0
      ? '\n' + sorted.map((o) => formatOfferLine(o, { backfillScanAt: fill })).join('\n') + '\n'
      : '\n';
  writeFileSync(PIPELINE_PATH, `${head}${body}${tail.startsWith('\n') ? '' : '\n'}${tail}`, 'utf-8');
}

/**
 * Переписать Pendientes: починить `|` в title и заполнить пустой scannedAt.
 * @returns {{ fixed: number, total: number }}
 */
export function repairPendingLines() {
  const all = listPending();
  let fixed = 0;
  for (const row of all) {
    const needs =
      !row.scannedAt ||
      /\|/.test(row.title || '') ||
      /\|/.test(row.company || '') ||
      /\|/.test(row.source || '');
    if (needs) fixed += 1;
  }
  writePendingSection(all);
  return { fixed, total: all.length };
}

/** Append offers to ## Pendientes (dedupe by URL against whole file). */
export function appendOffers(offers) {
  if (!offers?.length) return { added: 0, offers: [] };
  ensurePipelineFile();
  const text = readFileSync(PIPELINE_PATH, 'utf-8');
  const existing = new Set(
    [...text.matchAll(/https?:\/\/\S+/g)].map((x) => x[0].replace(/[)|,]+$/, ''))
  );

  const scanAt = nowLocalDateTime();
  const fresh = offers
    .filter((o) => o.url && !existing.has(o.url))
    .map((o) => ({
      ...o,
      company: sanitizeField(o.company),
      title: sanitizeField(o.title),
      source: sanitizeField(o.source),
      location: sanitizeField(o.location),
      scannedAt: normalizeScannedAt(o.scannedAt) || scanAt,
    }));

  // Уже в черзі, але без міста: повторний скан дописує location, не плодячи рядок.
  const locByKey = new Map();
  const keyOf = (url) => {
    try {
      const u = new URL(url);
      return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}`;
    } catch {
      return String(url || '');
    }
  };
  for (const o of offers) {
    const loc = sanitizeField(o?.location);
    if (o?.url && loc) locByKey.set(keyOf(o.url), loc);
  }

  const current = [];
  let filled = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^- \[ \] (.+)$/);
    if (!m) continue;
    const row = parsePendingLine(m[1]);
    if (!row) continue;
    if (!row.location) {
      const loc = locByKey.get(keyOf(row.url));
      if (loc) {
        row.location = loc;
        filled += 1;
      }
    }
    current.push(row);
  }
  if (!fresh.length && !filled) {
    // Даже без новых строк — обновить sidecar описаний (повторный скан)
    upsertVacancySummaries(offers);
    return { added: 0, offers: [] };
  }

  writePendingSection([...fresh, ...current]);
  // Краткое описание для модалки в очереди (pipeline.md его не хранит)
  const keepUrls = new Set([...fresh, ...current].map((r) => r.url).filter(Boolean));
  upsertVacancySummaries(offers, { pruneToUrls: keepUrls });
  return { added: fresh.length, offers: fresh, locationsFilled: filled };
}

/**
 * Проставить location уже лежащим в очереди строкам (url → текст).
 * Пустое новое значение не затирает старое.
 * @param {Map<string, string> | Record<string, string>} byUrl
 */
export function updatePendingLocations(byUrl) {
  const keyOf = (url) => {
    try {
      const u = new URL(url);
      return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}`;
    } catch {
      return String(url || '').split('?')[0].replace(/\/$/, '');
    }
  };
  const src = byUrl instanceof Map ? byUrl : new Map(Object.entries(byUrl || {}));
  const lookup = new Map();
  for (const [k, v] of src) {
    const loc = sanitizeField(v);
    if (!loc) continue;
    lookup.set(k, loc);
    lookup.set(keyOf(k), loc);
  }
  const all = listPending();
  let updated = 0;
  for (const row of all) {
    const loc = lookup.get(row.url) || lookup.get(keyOf(row.url));
    if (!loc || loc === row.location) continue;
    row.location = loc;
    updated += 1;
  }
  if (updated) writePendingSection(all);
  return { updated, total: all.length };
}

/** Remove pending lines whose URL is in urls[]. */
export function removePendingUrls(urls) {
  ensurePipelineFile();
  const set = new Set(urls);
  const kept = listPending().filter((row) => !set.has(row.url));
  writePendingSection(kept);
}

/** Clear all pending items (keep Procesadas section). */
export function clearPending() {
  writePendingSection([]);
}

export function appendScanHistory(
  offers,
  portalLabel,
  date = todayISO()
) {
  if (!offers?.length) return;
  const scannedDefault = nowLocalDateTime();
  mkdirSync(dirname(SCAN_HISTORY_PATH), { recursive: true });
  if (!existsSync(SCAN_HISTORY_PATH)) {
    writeFileSync(
      SCAN_HISTORY_PATH,
      'url\tfirst_seen\tportal\ttitle\tcompany\tstatus\tposted_at\tscanned_at\n',
      'utf-8'
    );
  }
  const lines =
    offers
      .map(
        (o) =>
          `${o.url}\t${date}\t${portalLabel}\t${sanitizeField(o.title).replace(/\t/g, ' ')}\t${sanitizeField(o.company).replace(/\t/g, ' ')}\tadded\t${o.postedAt || ''}\t${o.scannedAt || scannedDefault}`
      )
      .join('\n') + '\n';
  appendFileSync(SCAN_HISTORY_PATH, lines, 'utf-8');
}
