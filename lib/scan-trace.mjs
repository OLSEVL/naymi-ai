/**
 * HTTP-трейс scanUaFeeds.
 *
 * Режим задаётся AsyncLocalStorage.verbose (из ua-feeds.yml → verbose_http_log):
 *   false — краткие строки: → METHOD url / ← status · N вак · ms
 *   true  — полный обмен: заголовки, тела (обрезанные), время, ошибки
 *
 * Fetchers зовут tracedFetch / tracedGoto / traceHttp без проброса callback.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const als = new AsyncLocalStorage();

/** Лимит тела в расширенном логе (символы). */
export const TRACE_BODY_LIMIT = Number(process.env.NAYMI_SCAN_TRACE_BODY || 3500);

export function redactScanUrl(url) {
  return String(url || '')
    .replace(/^(https?:\/\/jooble\.org\/api\/)[^/?#]+/i, '$1***')
    .slice(0, 500);
}

export function redactHeaders(headers) {
  const out = {};
  if (!headers) return out;
  const obj =
    typeof headers.forEach === 'function' && typeof headers.entries === 'function'
      ? Object.fromEntries(headers.entries())
      : { ...headers };
  for (const [k, v] of Object.entries(obj)) {
    const key = String(k);
    const low = key.toLowerCase();
    let val = Array.isArray(v) ? v.join(', ') : String(v ?? '');
    if (low === 'cookie' || low === 'set-cookie' || low === 'authorization') {
      val = val.length > 12 ? `${val.slice(0, 8)}…(${val.length}c)` : '***';
    }
    out[key] = val;
  }
  return out;
}

export function formatTraceBody(body, limit = TRACE_BODY_LIMIT) {
  if (body == null || body === '') return '(пусто)';
  let s;
  if (typeof body === 'string') s = body;
  else if (typeof Buffer !== 'undefined' && Buffer.isBuffer?.(body)) s = body.toString('utf8');
  else {
    try {
      s = JSON.stringify(body, null, 2);
    } catch {
      s = String(body);
    }
  }
  if (s.length > limit * 2 && /<rss|<html|<!doctype/i.test(s.slice(0, 200))) {
    s = s.replace(/\s+/g, ' ').trim();
  }
  if (s.length <= limit) return s;
  return `${s.slice(0, limit)}\n…[+${s.length - limit} символов, лимит ${limit}]`;
}

/**
 * @param {{ verbose?: boolean, onHttp?: (block: string, evt: object) => void }} hooks
 * @param {() => Promise<T>} fn
 */
export function runScanTrace(hooks, fn) {
  return als.run(hooks && typeof hooks === 'object' ? hooks : {}, fn);
}

export function isVerboseHttp() {
  return Boolean(als.getStore()?.verbose);
}

function emit(block, evt) {
  const hooks = als.getStore();
  if (hooks?.onHttp) {
    try {
      hooks.onHttp(block, evt);
    } catch {
      /* sink не роняет скан */
    }
    return;
  }
  if (evt?.error || (evt?.status != null && Number(evt.status) >= 400)) {
    console.error('[scan-ua:http]\n' + block);
  } else {
    console.log('[scan-ua:http]\n' + block);
  }
}

/** Краткая однострочная форма (режим выкл.). */
function formatBrief(evt) {
  const method = String(evt.method || (evt.phase === 'nav' ? 'GOTO' : 'GET')).toUpperCase();
  const url = redactScanUrl(evt.url);
  if (evt.phase === 'req' || evt.phase === 'nav') {
    return `→ ${method} ${url}`;
  }
  const st =
    evt.status != null && evt.status !== ''
      ? String(evt.status)
      : evt.error
        ? 'ERR'
        : '?';
  const ms = evt.ms != null ? ` · ${evt.ms}ms` : '';
  const cnt =
    evt.count != null && Number.isFinite(Number(evt.count))
      ? ` · ${Number(evt.count)} вак.`
      : '';
  const err = evt.error ? ` · ${evt.error}` : '';
  return `← ${st}${ms}${cnt}${err} ${url}`;
}

/** Полный dump (режим вкл.). */
function formatVerbose(evt) {
  const method = String(evt.method || (evt.phase === 'nav' ? 'GOTO' : 'GET')).toUpperCase();
  const url = redactScanUrl(evt.url);
  const lines = [];
  if (evt.phase === 'req' || evt.phase === 'nav') {
    lines.push(`→ ${method} ${url}`);
    if (evt.note) lines.push(`  note: ${evt.note}`);
    const hdrs = redactHeaders(evt.headers);
    if (Object.keys(hdrs).length) {
      lines.push('  request-headers:');
      for (const [k, v] of Object.entries(hdrs)) lines.push(`    ${k}: ${v}`);
    }
    if (evt.body != null && evt.body !== '') {
      lines.push('  request-body:');
      for (const row of formatTraceBody(evt.body).split('\n')) lines.push(`    ${row}`);
    }
  } else {
    const st =
      evt.status != null && evt.status !== ''
        ? String(evt.status)
        : evt.error
          ? 'ERR'
          : '?';
    const ms = evt.ms != null ? ` · ${evt.ms}ms` : '';
    const cnt =
      evt.count != null && Number.isFinite(Number(evt.count))
        ? ` · ${Number(evt.count)} вак.`
        : '';
    lines.push(`← ${st}${ms}${cnt} ${url}`);
    if (evt.note) lines.push(`  note: ${evt.note}`);
    if (evt.error) lines.push(`  error: ${evt.error}`);
    const hdrs = redactHeaders(evt.headers);
    if (Object.keys(hdrs).length) {
      lines.push('  response-headers:');
      for (const [k, v] of Object.entries(hdrs)) lines.push(`    ${k}: ${v}`);
    }
    if (evt.body != null && evt.body !== '') {
      lines.push('  response-body:');
      for (const row of formatTraceBody(evt.body).split('\n')) lines.push(`    ${row}`);
    }
  }
  return lines.join('\n');
}

/**
 * @param {object} evt — phase req|res|nav, method, url, headers, body, status, ms, count, error…
 */
export function traceHttp(evt = {}) {
  const verbose = isVerboseHttp();
  // В кратком режиме не дублируем «→» отдельно от «←» с count — только res/ошибки/req без defer
  if (!verbose && evt.phase === 'res' && evt._skipBrief) return;
  const block = verbose ? formatVerbose(evt) : formatBrief(evt);
  // В кратком режиме пропускаем пустой req если будет finish с count (deferResLog)
  if (!verbose && (evt.phase === 'req' || evt.phase === 'nav') && evt.deferResLog) {
    // всё равно покажем → сразу — пользователь видит прогресс в live-логе
  }
  emit(block, evt);
}

/**
 * fetch + трейс. meta.deferResLog — ← после парсинга через tr.finish({ count }).
 */
export async function tracedFetch(url, init = {}, meta = {}) {
  const method = String(init.method || 'GET').toUpperCase();
  const headers = init.headers || {};
  const t0 = Date.now();
  const verbose = isVerboseHttp();
  traceHttp({
    phase: 'req',
    method,
    url,
    headers: verbose ? headers : undefined,
    body: verbose ? init.body : undefined,
    deferResLog: meta.deferResLog,
    ...meta,
  });
  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    traceHttp({
      phase: 'res',
      method,
      url,
      ms: Date.now() - t0,
      error: err?.message || String(err),
      ...meta,
    });
    throw err;
  }
  const text = await res.text();
  const ms = Date.now() - t0;
  const resHeaders = {};
  res.headers.forEach((v, k) => {
    resHeaders[k] = v;
  });

  const baseRes = {
    phase: 'res',
    method,
    url,
    status: res.status,
    headers: verbose ? resHeaders : undefined,
    body: verbose ? text : undefined,
    ms,
    ...meta,
  };

  if (!res.ok) {
    traceHttp({ ...baseRes, error: `HTTP ${res.status}` });
  } else if (!meta.deferResLog) {
    traceHttp({ ...baseRes, count: meta.count });
  }

  return {
    ok: res.ok,
    status: res.status,
    headers: res.headers,
    headerObj: resHeaders,
    text,
    ms,
    finish(extra = {}) {
      traceHttp({
        ...baseRes,
        headers: verbose ? resHeaders : undefined,
        body: verbose ? text : undefined,
        ...extra,
      });
    },
    json() {
      return text ? JSON.parse(text) : null;
    },
  };
}

/** Playwright page.goto с трейсом. */
export async function tracedGoto(page, url, opts = {}, meta = {}) {
  const t0 = Date.now();
  const verbose = isVerboseHttp();
  traceHttp({
    phase: 'nav',
    method: 'GOTO',
    url,
    note: opts.waitUntil ? `waitUntil=${opts.waitUntil}` : undefined,
    deferResLog: meta.deferResLog,
    ...meta,
  });
  let resp;
  try {
    resp = await page.goto(url, opts);
  } catch (err) {
    traceHttp({
      phase: 'res',
      method: 'GOTO',
      url,
      ms: Date.now() - t0,
      error: err?.message || String(err),
      ...meta,
    });
    throw err;
  }
  const status = resp?.status() || 0;
  const ms = Date.now() - t0;
  let title = '';
  let snippet = '';
  if (verbose) {
    try {
      title = await page.title();
      snippet = (await page.content()).slice(0, TRACE_BODY_LIMIT);
    } catch {
      /* ignore */
    }
  } else {
    try {
      title = await page.title();
    } catch {
      /* ignore */
    }
  }
  const finish = (extra = {}) => {
    traceHttp({
      phase: 'res',
      method: 'GOTO',
      url,
      status,
      ms,
      body: verbose
        ? snippet
          ? `<!-- title: ${title} -->\n${snippet}`
          : title || '(no body)'
        : undefined,
      note: title ? `title="${title}"` : undefined,
      ...meta,
      ...extra,
    });
  };
  if (!meta.deferResLog) finish({ count: meta.count });
  return { resp, status, ms, title, finish };
}
