/**
 * Связка вакансия (URL) → сгенерированный PDF/HTML в output/.
 * Хранится в data/cv-by-url.json — чтобы в таблице очереди показывать ссылку
 * и уметь удалить файл + запись.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STORE_PATH = join(ROOT, 'data', 'cv-by-url.json');
const OUTPUT_DIR = join(ROOT, 'output');

/**
 * Кэш имён файлов в output/ — вместо тысяч existsSync на /api/status
 * (attachCv раньше занимал ~1.3с на 2k вакансий).
 */
let _outputNamesCache = { at: 0, set: null };
const OUTPUT_NAMES_TTL_MS = 2500;

/** Сброс кэша после удаления/записи PDF (чтобы UI сразу увидел missing). */
export function invalidateOutputNamesCache() {
  _outputNamesCache = { at: 0, set: null };
}

/** Один readdir → Set basename; TTL короткий, чтобы ловить новые CV. */
function outputBasenameSet() {
  const now = Date.now();
  if (_outputNamesCache.set && now - _outputNamesCache.at < OUTPUT_NAMES_TTL_MS) {
    return _outputNamesCache.set;
  }
  let set = new Set();
  try {
    if (existsSync(OUTPUT_DIR)) {
      for (const name of readdirSync(OUTPUT_DIR)) set.add(name);
    }
  } catch {
    set = new Set();
  }
  _outputNamesCache = { at: now, set };
  return set;
}

function ensureStore() {
  mkdirSync(dirname(STORE_PATH), { recursive: true });
  if (!existsSync(STORE_PATH)) {
    writeFileSync(STORE_PATH, '{}\n', 'utf8');
  }
}

/**
 * @typedef {object} CvUsageMeta
 * @property {number|null} [promptTokens]
 * @property {number|null} [completionTokens]
 * @property {number|null} [totalTokens]
 * @property {number|null} [costUsd]
 * @property {string|null} [model]
 * @property {string|null} [generationId]
 */

/** @returns {Record<string, object>} */
export function loadCvStore() {
  ensureStore();
  try {
    const raw = JSON.parse(readFileSync(STORE_PATH, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function saveCvStore(map) {
  ensureStore();
  writeFileSync(STORE_PATH, JSON.stringify(map, null, 2) + '\n', 'utf8');
}

/** Нормализуем число из meta (null если нет / NaN). */
function numOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Запись/обновление PDF для URL вакансии (+ usage OpenRouter). */
export function setCvForUrl(url, meta = {}) {
  const u = String(url || '').trim();
  if (!u) throw new Error('url required');
  const map = loadCvStore();
  const prev = map[u] || {};
  // usage может прийти вложенным объектом или плоскими полями из tailor-cv
  const usageIn = meta.usage && typeof meta.usage === 'object' ? meta.usage : {};
  map[u] = {
    ...prev,
    pdf: meta.pdf != null ? String(meta.pdf) : prev.pdf || null,
    html: meta.html != null ? String(meta.html) : prev.html || null,
    // Имя *.or.json с полным запросом/ответом OpenRouter (рядом с PDF в output/)
    log: meta.log != null ? String(meta.log) : prev.log || null,
    template: meta.template != null ? String(meta.template) : prev.template || null,
    prompt: meta.prompt != null ? String(meta.prompt) : prev.prompt || null,
    title: meta.title != null ? String(meta.title) : prev.title || null,
    company: meta.company != null ? String(meta.company) : prev.company || null,
    // Учёт генерации: токены и цена (чтобы таблица PDF в Admin показывала cost)
    promptTokens:
      numOrNull(meta.promptTokens ?? usageIn.promptTokens) ??
      prev.promptTokens ??
      null,
    completionTokens:
      numOrNull(meta.completionTokens ?? usageIn.completionTokens) ??
      prev.completionTokens ??
      null,
    totalTokens:
      numOrNull(meta.totalTokens ?? usageIn.totalTokens) ??
      prev.totalTokens ??
      null,
    costUsd:
      numOrNull(meta.costUsd ?? usageIn.costUsd) ?? prev.costUsd ?? null,
    model:
      meta.model != null
        ? String(meta.model)
        : usageIn.model != null
          ? String(usageIn.model)
          : prev.model || null,
    generationId:
      meta.generationId != null
        ? String(meta.generationId)
        : usageIn.generationId != null
          ? String(usageIn.generationId)
          : prev.generationId || null,
    // Метка автоотклика (кнопка «Ответить» → DOU и др.)
    appliedAt:
      meta.appliedAt != null ? String(meta.appliedAt) : prev.appliedAt || null,
    applyStatus:
      meta.applyStatus != null
        ? String(meta.applyStatus)
        : prev.applyStatus || null,
    applyPortal:
      meta.applyPortal != null
        ? String(meta.applyPortal)
        : prev.applyPortal || null,
    applyDetail:
      meta.applyDetail != null
        ? String(meta.applyDetail)
        : prev.applyDetail || null,
    applyFinalUrl:
      meta.applyFinalUrl != null
        ? String(meta.applyFinalUrl)
        : prev.applyFinalUrl || null,
    updatedAt: new Date().toISOString(),
  };
  saveCvStore(map);
  // Новый PDF мог появиться в output/ — сбросить snapshot имён
  invalidateOutputNamesCache();
  return map[u];
}

/**
 * Список сгенерированных PDF для нижней таблицы Admin.
 * Новые сверху; без файла на диске — missingFile=true.
 */
/** Companion HTML рядом с PDF: то же имя, расширение .html */
function companionHtmlName(pdfBase, htmlField) {
  if (htmlField) {
    const h = String(htmlField).replace(/^.*[\\/]/, '');
    if (h && !h.includes('..')) return h;
  }
  if (pdfBase.toLowerCase().endsWith('.pdf')) {
    return pdfBase.slice(0, -4) + '.html';
  }
  return null;
}

/** Companion лог OpenRouter: *.or.json */
function companionLogName(pdfBase, logField) {
  if (logField) {
    const l = String(logField).replace(/^.*[\\/]/, '');
    if (l && !l.includes('..')) return l;
  }
  if (pdfBase.toLowerCase().endsWith('.pdf')) {
    return pdfBase.slice(0, -4) + '.or.json';
  }
  return null;
}

export function listGeneratedCvs() {
  const map = loadCvStore();
  // Один readdir вместо existsSync на каждый PDF/HTML/log
  const files = outputBasenameSet();
  const rows = [];
  for (const [url, entry] of Object.entries(map)) {
    if (!entry || typeof entry !== 'object') continue;
    const pdf = entry.pdf ? String(entry.pdf).replace(/^.*[\\/]/, '') : '';
    if (!pdf) continue;
    const pdfOk = files.has(pdf);
    const html = companionHtmlName(pdf, entry.html);
    const log = companionLogName(pdf, entry.log);
    const htmlOk = Boolean(html && files.has(html));
    const logOk = Boolean(log && files.has(log));
    rows.push({
      url,
      pdf,
      html,
      htmlOk,
      log,
      logOk,
      template: entry.template || null,
      title: entry.title || null,
      company: entry.company || null,
      updatedAt: entry.updatedAt || null,
      promptTokens: entry.promptTokens ?? null,
      completionTokens: entry.completionTokens ?? null,
      totalTokens: entry.totalTokens ?? null,
      costUsd: entry.costUsd ?? null,
      model: entry.model || null,
      missingFile: !pdfOk,
    });
  }
  rows.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return rows;
}

export function getCvForUrl(url) {
  const u = String(url || '').trim();
  if (!u) return null;
  return loadCvStore()[u] || null;
}

/**
 * Удалить PDF (+ HTML) с диска и запись в store.
 * @returns {{ ok: boolean, deleted: string[], missing: string[] }}
 */
export function deleteCvForUrl(url) {
  const u = String(url || '').trim();
  if (!u) throw new Error('url required');
  const map = loadCvStore();
  const entry = map[u];
  const deleted = [];
  const missing = [];

  if (entry) {
    // Удаляем PDF + HTML + лог OpenRouter (*.or.json)
    const names = new Set();
    for (const key of ['pdf', 'html', 'log']) {
      if (entry[key]) names.add(String(entry[key]).replace(/^.*[\\/]/, ''));
    }
    if (entry.pdf) {
      const pdfBase = String(entry.pdf).replace(/^.*[\\/]/, '');
      const htmlC = companionHtmlName(pdfBase, entry.html);
      const logC = companionLogName(pdfBase, entry.log);
      if (htmlC) names.add(htmlC);
      if (logC) names.add(logC);
    }
    for (const base of names) {
      if (!base || base.includes('..')) continue;
      const abs = join(OUTPUT_DIR, base);
      if (existsSync(abs)) {
        try {
          unlinkSync(abs);
          deleted.push(base);
        } catch {
          missing.push(base);
        }
      } else {
        missing.push(base);
      }
    }
    delete map[u];
    saveCvStore(map);
  }
  invalidateOutputNamesCache();

  return { ok: true, deleted, missing, url: u };
}

/**
 * Удалить PDF/HTML по имени файла в output/ и снять все URL-связи, которые на него ссылаются.
 * Нужно для кнопки «удалить» в блоке «Отчёты и PDF».
 */
export function deleteOutputFileByName(fileName) {
  const base = String(fileName || '').replace(/^.*[\\/]/, '');
  if (!base || base.includes('..')) throw new Error('Invalid file name');
  const abs = join(OUTPUT_DIR, base);
  const deleted = [];
  const missing = [];
  if (existsSync(abs)) {
    unlinkSync(abs);
    deleted.push(base);
  } else {
    missing.push(base);
  }

  // Companion HTML + OpenRouter log (тот же stem, что у PDF)
  if (base.toLowerCase().endsWith('.pdf')) {
    for (const companion of [base.slice(0, -4) + '.html', base.slice(0, -4) + '.or.json']) {
      const companionAbs = join(OUTPUT_DIR, companion);
      if (existsSync(companionAbs)) {
        try {
          unlinkSync(companionAbs);
          deleted.push(companion);
        } catch {
          missing.push(companion);
        }
      }
    }
  }

  const map = loadCvStore();
  let clearedUrls = 0;
  for (const [url, entry] of Object.entries(map)) {
    if (!entry) continue;
    const pdfBase = entry.pdf ? String(entry.pdf).replace(/^.*[\\/]/, '') : '';
    const htmlBase = entry.html ? String(entry.html).replace(/^.*[\\/]/, '') : '';
    if (pdfBase === base || htmlBase === base || deleted.includes(htmlBase)) {
      delete map[url];
      clearedUrls += 1;
    }
  }
  if (clearedUrls) saveCvStore(map);
  invalidateOutputNamesCache();

  return { ok: true, deleted, missing, clearedUrls };
}

/**
 * Индекс origin+pathname → entry.
 * Без него lookupCvEntry делал O(store×items) new URL() и вешал /api/status (~1.5с).
 */
function buildCvPathIndex(map) {
  const byPath = new Map();
  for (const key of Object.keys(map)) {
    const entry = map[key];
    if (!entry) continue;
    try {
      const k = new URL(key);
      const bare = `${k.origin}${k.pathname}`;
      if (!byPath.has(bare)) byPath.set(bare, entry);
    } catch {
      /* skip bad keys */
    }
  }
  return byPath;
}

/**
 * Найти запись CV по URL с учётом utm/?sent — в pipeline часто jobsrss,
 * а apply/tailor пишут канонический URL без query.
 * @param {Map<string, object>} [pathIndex] — кэш origin+path из buildCvPathIndex
 */
function lookupCvEntry(map, url, pathIndex) {
  const u = String(url || '').trim();
  if (!u) return null;
  if (map[u]) return map[u];
  try {
    const parsed = new URL(u);
    parsed.hash = '';
    const full = parsed.toString().replace(/\?$/, '');
    if (map[full]) return map[full];
    // без query — основной ключ после apply-dou / tailor
    const bare = `${parsed.origin}${parsed.pathname}`;
    if (map[bare]) return map[bare];
    if (pathIndex && pathIndex.has(bare)) return pathIndex.get(bare);
    // Fallback без индекса (единичные вызовы вне attachCv)
    if (!pathIndex) {
      for (const key of Object.keys(map)) {
        try {
          const k = new URL(key);
          if (k.origin === parsed.origin && k.pathname === parsed.pathname) {
            return map[key];
          }
        } catch {
          /* skip */
        }
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** Для /api/status: обогатить items полем cv (+ htmlOk для ссылки «HTML» рядом с PDF) */
export function attachCvToItems(items) {
  const map = loadCvStore();
  // Один snapshot каталога output/ — критично при «Показать → все» (2k+ строк)
  const files = outputBasenameSet();
  const pathIndex = buildCvPathIndex(map);
  return (items || []).map((it) => {
    const cv = lookupCvEntry(map, it.url, pathIndex);
    if (!cv) return { ...it, cv: null };
    const pdfBase = cv.pdf ? String(cv.pdf).replace(/^.*[\\/]/, '') : '';
    const pdfOk = Boolean(pdfBase && files.has(pdfBase));
    // HTML-шаблон (до Playwright) — рядом с PDF в UI
    const htmlName = companionHtmlName(pdfBase, cv.html);
    const htmlOk = Boolean(htmlName && files.has(htmlName));
    return {
      ...it,
      cv: {
        pdf: pdfOk ? cv.pdf : null,
        html: htmlOk ? htmlName : cv.html || null,
        htmlOk,
        template: cv.template || null,
        updatedAt: cv.updatedAt || null,
        missingFile: Boolean(cv.pdf && !pdfOk),
        // Те же usage-поля, что в нижней таблице PDF (Токены / Цена)
        promptTokens: cv.promptTokens ?? null,
        completionTokens: cv.completionTokens ?? null,
        totalTokens: cv.totalTokens ?? null,
        costUsd: cv.costUsd ?? null,
        // Статус автоотклика — колонка «Откл.» в очереди (иконка ✓ / ✗)
        appliedAt: cv.appliedAt || null,
        applyStatus: cv.applyStatus || null,
        applyPortal: cv.applyPortal || null,
        applyDetail: cv.applyDetail || null,
        applyFinalUrl: cv.applyFinalUrl || null,
      },
    };
  });
}
