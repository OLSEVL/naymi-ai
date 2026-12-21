#!/usr/bin/env node
/**
 * Naymi AI — Portal / Admin (единый процесс)
 * Рекрутер + монитор фидов + pipeline + CV/PDF под вакансию.
 *
 * Usage: npm run admin  →  http://localhost:3740
 *   /           — Portal (Рекрутер | Монитор)
 *   /recruiter  — очередь / CV
 *   /monitor    — живая лента
 *   /settings   — конфигурация
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import yaml from 'js-yaml';
import {
  scanUaFeeds,
  loadConfig as loadUaConfig,
  isLinkedInAuthed,
  getPortalAuthStatus,
  saveUaConfig,
} from './lib/ua-feeds.mjs';
import { pageHome, pageSettings } from './lib/admin-pages.mjs';
import { pagePortal } from './lib/portal-shell.mjs';
import { pageMonitor } from './lib/monitor-page.mjs';
import {
  getPortalAuthFormValues,
  setPortalAuthEnv,
  PORTAL_AUTH,
} from './lib/portal-auth.mjs';
import {
  BROWSER_LOGIN_PORTALS,
  loginPortalInteractive,
  clearBrowserSession,
  getAllBrowserSessionStatus,
  getBrowserLoginInFlight,
  cancelBrowserLogin,
} from './lib/browser-login.mjs';
import {
  listPending,
  listProcessed,
  countProcessed,
  appendOffers,
  appendScanHistory,
  clearPending,
  removePendingUrls,
  setVacancyViewed,
  getVacancySummary,
} from './lib/pipeline-io.mjs';
import {
  loadEnvFile,
  getApiKey,
  getModel,
  setModel,
  listModels,
  getCreditsBalance,
  formatUsdAmount,
} from './lib/openrouter.mjs';
import { createWatcher } from './lib/watcher.mjs';
import { isTelegramConfigured, sendTelegramMessage } from './lib/telegram.mjs';
import { CV_TEMPLATES, tailorCvForVacancy } from './lib/tailor-cv.mjs';
import { applyDouVacancy, isDouVacancyUrl } from './lib/apply-dou.mjs';
import { applyJobicoVacancy, isJobicoVacancyUrl } from './lib/apply-jobico.mjs';
import { applyDjinniVacancy, isDjinniVacancyUrl } from './lib/apply-djinni.mjs';
import { applyWorkUaVacancy, isWorkUaVacancyUrl } from './lib/apply-workua.mjs';
import { applyRobotaUaVacancy, isRobotaUaVacancyUrl } from './lib/apply-robotaua.mjs';
import { applyHappyMondayVacancy, isHappyMondayVacancyUrl } from './lib/apply-happymonday.mjs';
import {
  deleteCvForUrl,
  attachCvToItems,
  setCvForUrl,
  listGeneratedCvs,
} from './lib/cv-store.mjs';
import {
  loadCvPrompts,
  saveCvPrompts,
  DEFAULT_PROMPT_AI,
  DEFAULT_PROMPT_PHP,
  DEFAULT_PROMPT_DEVOPS,
  DEFAULT_PROMPT_PYTHON,
  DEFAULT_PROMPT_SUPPORT,
  CV_PROMPT_LABELS,
} from './lib/cv-prompts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.NAYMI_ADMIN_PORT || 3740);
const ROOT = __dirname;

loadEnvFile();

/** In-memory CV generation jobs (Admin кнопка CV → PDF рядом в очереди). */
const cvJobs = new Map();
/**
 * Jobs кнопки «Ответить»: DOU, Jobico, Djinni, Work.ua, Robota.ua, Happy Monday.
 * UI поллит GET /api/cv/apply/:id
 */
const applyJobs = new Map();
/** Ручной скан UA: живой лог через poll GET /api/scan/ua/:id */
const scanJobs = new Map();

/**
 * Префикс [HH:MM:SS] для строк лога CV / «Ответить» —
 * в блоке «Лог CV · размышления модели» видно, когда шаг выполнен.
 * Многострочные сообщения: метка на каждой непустой строке.
 */
function stampCvLogLine(line, at = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const ts = `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
  return String(line ?? '')
    .split('\n')
    .map((l) => (l.trim() === '' ? l : `[${ts}] ${l}`))
    .join('\n');
}

/**
 * Allowlisted editable project files for Admin document editor.
 * Keys = API ids; values = relative paths from project root.
 */
const EDITABLE_FILES = {
  'cv.md': 'cv.md',
  'profile.yml': 'config/profile.yml',
};

/** Continuous UA watcher → pipeline + Monitor live + Telegram */
const watcher = createWatcher({
  intervalMs: Number(process.env.NAYMI_WATCH_INTERVAL_MS || 10 * 60 * 1000),
  notifyTelegram: true,
});
/** Автостарт ленты при запуске Admin (отключить: NAYMI_WATCH_AUTO=0). */
const WATCH_AUTO = String(process.env.NAYMI_WATCH_AUTO ?? '1') !== '0';

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 2_000_000) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

/** Origins allowed to call Admin APIs from JobWatcher (browser / portal iframe). */
const CORS_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3740',
  'http://127.0.0.1:3740',
]);

function corsHeaders(req) {
  const origin = req.headers.origin || '';
  if (!CORS_ORIGINS.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function send(res, code, data, type = 'application/json', req = null) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    // Allow embedding Recruiter/Monitor inside the portal shell on :3740
    'Content-Security-Policy':
      "frame-ancestors 'self' http://localhost:3740 http://127.0.0.1:3740",
    ...(req ? corsHeaders(req) : {}),
  });
  res.end(body);
}

/** Safe basename: no path traversal */
function safeBaseName(name) {
  const base = path.basename(String(name || ''));
  if (!base || base === '.' || base === '..') return null;
  if (base.includes('\0')) return null;
  return base;
}

/**
 * Content-Disposition без кириллицы в filename= (Node HTTP падает с 500 на non-Latin1).
 * RFC 5987: filename*=UTF-8''… — корректное имя при скачивании; ASCII fallback для старых клиентов.
 * disposition: inline (просмотр) | attachment (скачивание, ?download=1).
 */
function contentDispositionHeader(filename, disposition = 'inline') {
  const raw = String(filename || 'file').replace(/[\r\n"]/g, '_');
  const ascii = raw.replace(/[^\x20-\x7E]/g, '_').replace(/\\/g, '_') || 'file';
  const encoded = encodeURIComponent(raw).replace(/['()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

function resolveEditable(id) {
  const rel = EDITABLE_FILES[id];
  if (!rel) return null;
  return { id, rel, abs: path.join(ROOT, rel) };
}

function profileSummary() {
  try {
    const p = yaml.load(fs.readFileSync(path.join(ROOT, 'config/profile.yml'), 'utf8'));
    return {
      name: p?.candidate?.full_name || '—',
      email: p?.candidate?.email || '—',
      headline: p?.narrative?.headline || '—',
      roles: p?.target_roles?.primary || [],
      language: p?.language || {},
    };
  } catch {
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const { pathname } = url;

  try {
    // Preflight for JobWatcher → pipeline/add and other Admin APIs
    if (req.method === 'OPTIONS') {
      return send(res, 204, '', 'text/plain', req);
    }

    // Unified portal: Recruiter + Monitor (same-origin iframes)
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html' || pathname === '/portal')) {
      return send(res, 200, pagePortal(), 'text/html', req);
    }
    // Recruiter dashboard (also loaded inside portal iframe with ?embed=1)
    if (
      req.method === 'GET' &&
      (pathname === '/recruiter' || pathname === '/recruiter/' || pathname === '/home')
    ) {
      const embed = url.searchParams.get('embed') === '1';
      return send(res, 200, pageHome({ embed }), 'text/html', req);
    }
    // Встроенный монитор (замена отдельного JobWatcher)
    if (req.method === 'GET' && (pathname === '/monitor' || pathname === '/monitor/')) {
      const embed = url.searchParams.get('embed') === '1';
      return send(res, 200, pageMonitor({ embed }), 'text/html', req);
    }
    if (req.method === 'GET' && (pathname === '/settings' || pathname === '/settings.html')) {
      return send(res, 200, pageSettings(), 'text/html', req);
    }

    // Live-лента монитора + статус Watcher
    if (req.method === 'GET' && pathname === '/api/monitor') {
      watcher.seedFromPipeline();
      return send(res, 200, watcher.getMonitor(), 'application/json', req);
    }
    if (req.method === 'POST' && pathname === '/api/monitor/read') {
      const body = await readJson(req);
      if (body.all) watcher.markAllRead();
      else watcher.markRead(body.ids || []);
      return send(res, 200, watcher.getMonitor(), 'application/json', req);
    }

    if (req.method === 'GET' && pathname === '/api/status') {
      // Без полных summary — иначе JSON >2 МБ и Recruiter не кликается
      const pending = listPending({ includeSummaries: false });
      // ?limit=0|all → вся очередь; иначе N свежих (сверху). Жёсткий потолок 20k от абсурда.
      const HARD_MAX_ROWS = 20000;
      const limRaw = url.searchParams.get('limit');
      const wantAll = limRaw === '0' || limRaw === 'all';
      const limit = wantAll
        ? 0
        : Math.min(HARD_MAX_ROWS, Math.max(1, Number(limRaw) || 200));
      const slice = limit === 0 ? pending : pending.slice(0, limit);
      // attachCv: один readdir output/ вместо existsSync×N (раньше ~1.3с на «все»)
      const items = attachCvToItems(slice);
      // Баланс OpenRouter (кэш 60с внутри getCreditsBalance)
      const balance = getApiKey()
        ? await getCreditsBalance({
            refresh: url.searchParams.get('refreshBalance') === '1',
          })
        : {
            ok: false,
            error: 'OPENROUTER_API_KEY missing',
            remainingUsd: null,
          };
      // Таблица PDF: только свежие N — полный listGeneratedCvs вешал UI (сотни строк)
      const allCvs = listGeneratedCvs();
      const CV_TABLE_MAX = 40;
      const generatedCvs = allCvs.slice(0, CV_TABLE_MAX);
      return send(res, 200, {
        pending: pending.length,
        pendingShown: items.length,
        pendingLimit: limit === 0 ? pending.length : limit,
        pendingLimitRaw: wantAll ? 0 : limit,
        pendingCapped: pending.length > items.length,
        processed: countProcessed(),
        items,
        openrouter: Boolean(getApiKey()),
        runtime: getApiKey() ? 'openrouter+cv' : 'no-key',
        model: getApiKey() ? getModel() : 'OPENROUTER_API_KEY missing',
        openrouterBalance: {
          ...balance,
          remainingLabel: formatUsdAmount(balance.remainingUsd),
          totalCreditsLabel: formatUsdAmount(balance.totalCredits),
          totalUsageLabel: formatUsdAmount(balance.totalUsage),
        },
        generatedCvs,
        generatedCvsTotal: allCvs.length,
        profile: profileSummary(),
        uaConfig: loadUaConfig(),
        watcher: watcher.getStatus(),
        telegram: isTelegramConfigured(),
        linkedinAuthed: isLinkedInAuthed(),
        portalAuth: getPortalAuthStatus(),
        editable: Object.keys(EDITABLE_FILES),
      });
    }

    // Полное описание вакансии для модалки (не тащим в /api/status)
    if (req.method === 'GET' && pathname === '/api/vacancy/summary') {
      const jobUrl = String(url.searchParams.get('url') || '').trim();
      if (!jobUrl) return send(res, 400, { error: 'url required' });
      const summary = getVacancySummary(jobUrl);
      return send(res, 200, {
        url: jobUrl,
        summary,
        hasSummary: Boolean(summary),
      });
    }

    // Portal cookies — paste from Chrome like LinkedIn li_at
    if (req.method === 'GET' && pathname === '/api/portal-auth') {
      return send(res, 200, {
        status: getPortalAuthStatus(),
        values: getPortalAuthFormValues(),
        portals: Object.keys(PORTAL_AUTH),
        browserLogin: Object.keys(BROWSER_LOGIN_PORTALS),
        browserSessions: getAllBrowserSessionStatus(),
        loginInFlight: getBrowserLoginInFlight(),
      });
    }
    if (req.method === 'POST' && pathname === '/api/portal-auth') {
      const body = await readJson(req);
      const result = setPortalAuthEnv(body);
      return send(res, 200, result);
    }
    // Браузерный логин: открывает headed Chrome, пользователь входит вручную
    if (req.method === 'POST' && pathname === '/api/portal-auth/browser-login') {
      const body = await readJson(req);
      const portalId = String(body.portalId || '').trim();
      if (!BROWSER_LOGIN_PORTALS[portalId]) {
        return send(res, 400, {
          error: `Неизвестный портал. Доступно: ${Object.keys(BROWSER_LOGIN_PORTALS).join(', ')}`,
        });
      }
      try {
        // Долгий запрос — ждём ручной логин (до 5 мин)
        // force=true — сорвать «залипший» предыдущий логин (типичная причина «кнопка молчит»)
        const result = await loginPortalInteractive(portalId, {
          timeoutMs: Number(body.timeoutMs) || 5 * 60 * 1000,
          force: Boolean(body.force),
        });
        return send(res, 200, {
          ...result,
          status: getPortalAuthStatus(),
          browserSessions: getAllBrowserSessionStatus(),
          loginInFlight: getBrowserLoginInFlight(),
        });
      } catch (e) {
        return send(res, 500, {
          error: e.message || String(e),
          status: getPortalAuthStatus(),
          browserSessions: getAllBrowserSessionStatus(),
          loginInFlight: getBrowserLoginInFlight(),
        });
      }
    }
    // Отменить headed-login (снять lock + закрыть Chrome)
    if (req.method === 'POST' && pathname === '/api/portal-auth/browser-login-cancel') {
      const result = await cancelBrowserLogin('ui-cancel');
      return send(res, 200, {
        ...result,
        status: getPortalAuthStatus(),
        browserSessions: getAllBrowserSessionStatus(),
        loginInFlight: getBrowserLoginInFlight(),
      });
    }
    if (req.method === 'POST' && pathname === '/api/portal-auth/browser-clear') {
      const body = await readJson(req);
      const portalId = String(body.portalId || '').trim();
      if (!BROWSER_LOGIN_PORTALS[portalId]) {
        return send(res, 400, { error: 'Неизвестный портал' });
      }
      clearBrowserSession(portalId);
      return send(res, 200, {
        ok: true,
        portalId,
        status: getPortalAuthStatus(),
        browserSessions: getAllBrowserSessionStatus(),
      });
    }

    
    if (req.method === 'GET' && pathname === '/api/ua-config') {
      return send(res, 200, { config: loadUaConfig() });
    }
    if (req.method === 'POST' && pathname === '/api/ua-config') {
      const body = await readJson(req);
      const config = saveUaConfig(body);
      return send(res, 200, { ok: true, config });
    }

// --- Editable project files (cv / profile / tracker) ---
    if (req.method === 'GET' && pathname.startsWith('/api/files/')) {
      const id = decodeURIComponent(pathname.slice('/api/files/'.length));
      const file = resolveEditable(id);
      if (!file) return send(res, 404, { error: 'File not allowlisted' });
      if (!fs.existsSync(file.abs)) {
        return send(res, 200, { id: file.id, path: file.rel, content: '', missing: true });
      }
      return send(res, 200, {
        id: file.id,
        path: file.rel,
        content: fs.readFileSync(file.abs, 'utf8'),
      });
    }
    if (req.method === 'PUT' && pathname.startsWith('/api/files/')) {
      const id = decodeURIComponent(pathname.slice('/api/files/'.length));
      const file = resolveEditable(id);
      if (!file) return send(res, 404, { error: 'File not allowlisted' });
      const body = await readJson(req);
      if (typeof body.content !== 'string') {
        return send(res, 400, { error: 'content string required' });
      }
      if (body.content.length > 2_000_000) {
        return send(res, 400, { error: 'File too large' });
      }
      fs.mkdirSync(path.dirname(file.abs), { recursive: true });
      fs.writeFileSync(file.abs, body.content, 'utf8');
      return send(res, 200, { ok: true, id: file.id, bytes: Buffer.byteLength(body.content, 'utf8') });
    }

    // Файлы из output/: PDF / HTML (результат LLM до Playwright) / .or.json (лог OpenRouter)
    // ?download=1 → attachment (скачать), иначе inline (открыть в вкладке)
    if (req.method === 'GET' && pathname.startsWith('/api/output/')) {
      const name = safeBaseName(decodeURIComponent(pathname.slice('/api/output/'.length)));
      const lower = (name || '').toLowerCase();
      if (
        !name ||
        !(lower.endsWith('.pdf') || lower.endsWith('.html') || lower.endsWith('.or.json'))
      ) {
        return send(res, 400, { error: 'Invalid output file name' });
      }
      const outRoot = path.resolve(ROOT, 'output');
      const abs = path.resolve(outRoot, name);
      if (!abs.startsWith(outRoot + path.sep) || !fs.existsSync(abs)) {
        return send(res, 404, { error: 'Not found' });
      }
      const buf = fs.readFileSync(abs);
      const type = lower.endsWith('.pdf')
        ? 'application/pdf'
        : lower.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : 'application/json; charset=utf-8';
      const wantDownload =
        url.searchParams.get('download') === '1' || url.searchParams.get('download') === 'true';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Disposition': contentDispositionHeader(
          name,
          wantDownload ? 'attachment' : 'inline'
        ),
        'Cache-Control': 'no-store',
      });
      return res.end(buf);
    }

    // CV под вакансию: OpenRouter + Playwright → PDF; ссылка пишется в cv-by-url.json
    if (req.method === 'POST' && pathname === '/api/cv/tailor') {
      const body = await readJson(req);
      const jobUrl = String(body.url || '').trim();
      if (!jobUrl) return send(res, 400, { error: 'url required' });
      if (!getApiKey()) {
        return send(res, 400, { error: 'OPENROUTER_API_KEY missing in .env' });
      }
      const template = String(body.template || 'auto').toLowerCase();
      // Промпт AI|PHP|DevOps|Python|Support из настроек; auto = по JD
      const promptRaw = String(body.prompt || 'auto').toLowerCase();
      const promptKnown = new Set([
        'ai',
        'php',
        'hr',
        'devops',
        'sre',
        'python',
        'py',
        'support',
        'sup',
        'auto',
      ]);
      const prompt = !promptKnown.has(promptRaw)
        ? 'auto'
        : promptRaw === 'hr'
          ? 'php'
          : promptRaw === 'sre'
            ? 'devops'
            : promptRaw === 'py'
              ? 'python'
              : promptRaw === 'sup'
                ? 'support'
                : promptRaw;
      const title = body.title != null ? String(body.title) : '';
      const company = body.company != null ? String(body.company) : '';
      const id = `cv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const job = {
        id,
        status: 'running',
        log: '',
        result: null,
        error: null,
        url: jobUrl,
      };
      cvJobs.set(id, job);

      // Фоновая генерация — UI поллит GET /api/cv/tailor/:id
      (async () => {
        const onLog = (line) => {
          // Временные метки для UI «Лог CV · размышления модели»
          job.log += (job.log ? '\n' : '') + stampCvLogLine(line);
        };
        try {
          onLog(`Старт CV · prompt=${prompt} · html=${template} · ${title || jobUrl}`);
          const result = await tailorCvForVacancy({
            url: jobUrl,
            title,
            company,
            template,
            prompt,
            onLog,
          });
          // Привязка PDF к URL (+ токены/цена) — колонка «Скачать» и таблица PDF внизу
          setCvForUrl(jobUrl, {
            pdf: result.pdf,
            html: result.html,
            log: result.log || null,
            template: result.template,
            prompt: result.prompt || null,
            title: result.title,
            company: result.company,
            model: result.model,
            usage: result.usage,
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
            totalTokens: result.totalTokens,
            costUsd: result.costUsd,
            generationId: result.generationId,
          });
          // Сброс кэша баланса — после генерации остаток должен обновиться
          await getCreditsBalance({ refresh: true }).catch(() => null);
          job.result = result;
          job.status = 'done';
          onLog(`✓ готово: ${result.pdf}`);
        } catch (e) {
          job.error = e.message || String(e);
          job.status = 'error';
          onLog(`✗ ${job.error}`);
        }
      })();

      return send(res, 200, {
        id,
        status: 'running',
        templates: Object.fromEntries(
          Object.entries(CV_TEMPLATES).map(([k, v]) => [k, { label: v.label, html: v.htmlRel }])
        ),
      });
    }
    if (req.method === 'GET' && pathname.startsWith('/api/cv/tailor/')) {
      const id = decodeURIComponent(pathname.slice('/api/cv/tailor/'.length));
      const job = cvJobs.get(id);
      if (!job) return send(res, 404, { error: 'job not found' });
      return send(res, 200, {
        id: job.id,
        status: job.status,
        log: job.log,
        error: job.error,
        result: job.result,
      });
    }

    /**
     * «Ответить» = сгенерировать CV (как /api/cv/tailor) + отправить отклик.
     * Поддержка: DOU, Jobico, Djinni, Work.ua, Robota.ua, Happy Monday.
     */
    if (req.method === 'POST' && pathname === '/api/cv/apply') {
      const body = await readJson(req);
      const jobUrl = String(body.url || '').trim();
      if (!jobUrl) return send(res, 400, { error: 'url required' });

      // Роутинг портала по URL
      let portal = null;
      let applyFn = null;
      if (isDouVacancyUrl(jobUrl)) {
        portal = 'DOU';
        applyFn = applyDouVacancy;
      } else if (isJobicoVacancyUrl(jobUrl)) {
        portal = 'Jobico';
        applyFn = applyJobicoVacancy;
      } else if (isDjinniVacancyUrl(jobUrl)) {
        portal = 'Djinni';
        applyFn = applyDjinniVacancy;
      } else if (isWorkUaVacancyUrl(jobUrl)) {
        portal = 'WorkUa';
        applyFn = applyWorkUaVacancy;
      } else if (isRobotaUaVacancyUrl(jobUrl)) {
        portal = 'RobotaUa';
        applyFn = applyRobotaUaVacancy;
      } else if (isHappyMondayVacancyUrl(jobUrl)) {
        portal = 'HappyMonday';
        applyFn = applyHappyMondayVacancy;
      } else {
        return send(res, 400, {
          error:
            'Автоотклик: DOU, Jobico, Djinni, Work.ua, Robota.ua, Happy Monday.',
          portal: 'unsupported',
        });
      }

      // Нормализация промпта/шаблона — как у /api/cv/tailor
      const template = String(body.template || 'auto').toLowerCase();
      const promptRaw = String(body.prompt || 'auto').toLowerCase();
      const promptKnownApply = new Set([
        'ai',
        'php',
        'hr',
        'devops',
        'sre',
        'python',
        'py',
        'support',
        'sup',
        'auto',
      ]);
      const prompt = !promptKnownApply.has(promptRaw)
        ? 'auto'
        : promptRaw === 'hr'
          ? 'php'
          : promptRaw === 'sre'
            ? 'devops'
            : promptRaw === 'py'
              ? 'python'
              : promptRaw === 'sup'
                ? 'support'
                : promptRaw;
      const title = body.title != null ? String(body.title) : '';
      const company = body.company != null ? String(body.company) : '';
      const regenerate = Boolean(body.regenerate);
      const id = `apply-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const job = {
        id,
        status: 'running',
        log: '',
        result: null,
        error: null,
        url: jobUrl,
        portal,
      };
      applyJobs.set(id, job);

      (async () => {
        const onLog = (line) => {
          // Те же [HH:MM:SS], что у CV — единый лог в Recruiter
          job.log += (job.log ? '\n' : '') + stampCvLogLine(line);
        };
        try {
          onLog(
            `Старт «Ответить» · ${portal} · prompt=${prompt} · ${title || jobUrl}`
          );
          const result = await applyFn({
            url: jobUrl,
            title,
            company,
            template,
            prompt,
            regenerate,
            onLog,
          });
          // Баланс OpenRouter мог измениться, если шла генерация CV
          if (result.regenerated) {
            await getCreditsBalance({ refresh: true }).catch(() => null);
          }
          job.result = result;
          job.status = 'done';
          onLog(
            `✓ готово: apply=${result.apply?.status} · pdf=${result.pdf || '—'}`
          );
        } catch (e) {
          // external / login — отдельный код, UI покажет понятное сообщение
          job.error = e.message || String(e);
          job.status = 'error';
          if ((e.code === 'external' || e.code === 'login') && e.apply) {
            job.result = { apply: e.apply, cv: e.cv || null, portal };
          }
          onLog(`✗ ${job.error}`);
        }
      })();

      return send(res, 200, { id, status: 'running', portal });
    }
    if (req.method === 'GET' && pathname.startsWith('/api/cv/apply/')) {
      const id = decodeURIComponent(pathname.slice('/api/cv/apply/'.length));
      const job = applyJobs.get(id);
      if (!job) return send(res, 404, { error: 'job not found' });
      return send(res, 200, {
        id: job.id,
        status: job.status,
        log: job.log,
        error: job.error,
        result: job.result,
        portal: job.portal || 'DOU',
        url: job.url,
      });
    }

    // Редактируемые system-промпты AI / PHP / DevOps (config/cv-prompts.yml)
    if (req.method === 'GET' && pathname === '/api/cv-prompts') {
      const p = loadCvPrompts();
      return send(res, 200, {
        ...p,
        labels: CV_PROMPT_LABELS,
        defaults: {
          ai: DEFAULT_PROMPT_AI,
          php: DEFAULT_PROMPT_PHP,
          devops: DEFAULT_PROMPT_DEVOPS,
          python: DEFAULT_PROMPT_PYTHON,
          support: DEFAULT_PROMPT_SUPPORT,
        },
      });
    }
    if (req.method === 'POST' && pathname === '/api/cv-prompts') {
      const body = await readJson(req);
      try {
        const saved = saveCvPrompts({
          ai: body.ai != null ? String(body.ai) : undefined,
          php: body.php != null ? String(body.php) : body.hr != null ? String(body.hr) : undefined,
          devops: body.devops != null ? String(body.devops) : undefined,
          python: body.python != null ? String(body.python) : undefined,
          support: body.support != null ? String(body.support) : undefined,
        });
        return send(res, 200, {
          ok: true,
          ...saved,
          labels: CV_PROMPT_LABELS,
          defaults: {
            ai: DEFAULT_PROMPT_AI,
            php: DEFAULT_PROMPT_PHP,
            devops: DEFAULT_PROMPT_DEVOPS,
            python: DEFAULT_PROMPT_PYTHON,
            support: DEFAULT_PROMPT_SUPPORT,
          },
        });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }
    if (req.method === 'POST' && pathname === '/api/cv-prompts/reset') {
      const body = await readJson(req);
      const which = String(body.which || 'all').toLowerCase();
      const patch = {};
      if (which === 'ai' || which === 'all') patch.ai = DEFAULT_PROMPT_AI;
      if (which === 'php' || which === 'hr' || which === 'all') {
        patch.php = DEFAULT_PROMPT_PHP;
      }
      if (which === 'devops' || which === 'sre' || which === 'all') {
        patch.devops = DEFAULT_PROMPT_DEVOPS;
      }
      if (which === 'python' || which === 'py' || which === 'all') {
        patch.python = DEFAULT_PROMPT_PYTHON;
      }
      if (which === 'support' || which === 'sup' || which === 'all') {
        patch.support = DEFAULT_PROMPT_SUPPORT;
      }
      const saved = saveCvPrompts(patch);
      return send(res, 200, { ok: true, ...saved, labels: CV_PROMPT_LABELS });
    }

    // Удалить PDF (+ HTML) и ссылку у вакансии
    if (req.method === 'POST' && pathname === '/api/cv/delete') {
      const body = await readJson(req);
      const url = String(body.url || '').trim();
      if (!url) return send(res, 400, { error: 'url required' });
      try {
        const r = deleteCvForUrl(url);
        return send(res, 200, r);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    // Отметка «просмотрено» в очереди (data/vacancy-viewed.json)
    if (req.method === 'POST' && pathname === '/api/vacancy/viewed') {
      const body = await readJson(req);
      const url = String(body.url || '').trim();
      if (!url) return send(res, 400, { error: 'url required' });
      // body.viewed: true|false; если не передали — toggle по текущему состоянию
      let viewed;
      if (body.viewed === true || body.viewed === false) {
        viewed = body.viewed;
      } else {
        const pending = listPending();
        const hit = pending.find((it) => it.url === url);
        viewed = !hit?.viewedAt;
      }
      try {
        return send(res, 200, setVacancyViewed(url, viewed));
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/watcher/start') {
      return send(res, 200, watcher.start());
    }
    if (req.method === 'POST' && pathname === '/api/watcher/stop') {
      return send(res, 200, watcher.stop());
    }
    if (req.method === 'POST' && pathname === '/api/watcher/tick') {
      // Ручная проверка «сейчас» из Monitor UI
      const status = await watcher.tick();
      return send(res, 200, status);
    }
    if (req.method === 'GET' && pathname === '/api/watcher/status') {
      return send(res, 200, watcher.getStatus());
    }
    if (req.method === 'POST' && pathname === '/api/watcher/interval') {
      const body = await readJson(req);
      const minutes = Number(body.minutes) || 10;
      return send(res, 200, watcher.setIntervalMs(minutes * 60 * 1000));
    }
    if (req.method === 'POST' && pathname === '/api/telegram/test') {
      const r = await sendTelegramMessage(
        '✅ Naymi AI — тест уведомлений. Watcher готов слать новые вакансии.'
      );
      return send(res, r.ok ? 200 : 400, r);
    }

    // Список моделей OpenRouter + текущая OPENROUTER_MODEL (выбор в Настройках)
    if (req.method === 'GET' && pathname === '/api/models') {
      if (!getApiKey()) {
        return send(res, 200, {
          current: null,
          count: 0,
          models: [],
          error: 'OPENROUTER_API_KEY missing',
        });
      }
      try {
        // toolsOnly=false: для CV не нужны tool-calling модели (иначе многие flash/cheap отфильтруются)
        const refresh = url.searchParams.get('refresh') === '1';
        const models = await listModels({ toolsOnly: false, refresh });
        const current = getModel();
        // Гарантируем, что текущая модель есть в селекте даже если API её временно не отдал
        if (current && !models.some((m) => m.id === current)) {
          models.unshift({
            id: current,
            name: current,
            label: `${current}  ·  (текущая)`,
            prompt_label: '—',
            completion_label: '—',
            supports_tools: false,
          });
        }
        return send(res, 200, {
          current,
          count: models.length,
          models,
          note: 'Модель для кнопки CV (подгонка резюме → PDF).',
        });
      } catch (e) {
        return send(res, 502, {
          current: getModel(),
          count: 0,
          models: [],
          error: e.message || String(e),
        });
      }
    }

    // Сохранить выбранную модель в .env → OPENROUTER_MODEL
    if (req.method === 'POST' && pathname === '/api/models') {
      const body = await readJson(req);
      try {
        const model = setModel(body.model);
        return send(res, 200, { ok: true, model });
      } catch (e) {
        return send(res, 400, { error: e.message || String(e) });
      }
    }

    // Скан UA: старт в фоне → UI поллит GET /api/scan/ua/:id (живой HTTP-лог)
    if (req.method === 'POST' && pathname === '/api/scan/ua') {
      const body = await readJson(req);
      // Источники/категории — только config/ua-feeds.yml (как Watcher).
      const id = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const job = {
        id,
        status: 'running',
        log: '',
        result: null,
        error: null,
      };
      scanJobs.set(id, job);
      // Чистим старые job'ы (>1ч), чтобы Map не рос
      for (const [k, v] of scanJobs) {
        const ts = Number(String(k).split('-')[1]) || 0;
        if (ts && Date.now() - ts > 3600_000) scanJobs.delete(k);
      }

      (async () => {
        const onLog = (line) => {
          job.log += (job.log ? '\n' : '') + String(line);
        };
        try {
          onLog('Скан UA… (verbose_http_log из ua-feeds.yml)');
          const result = await scanUaFeeds({
            applyTitleFilter: body.applyTitleFilter !== false,
            useConfigCategories: true,
            onLog,
          });
          if (result.errors?.length) {
            for (const e of result.errors) {
              console.error(
                `[admin/scan-ua] ✗ ${e.source || '?'}${e.category ? '/' + e.category : ''}: ${e.error || '?'}` +
                  (e.at ? ` · ${e.at}` : '')
              );
            }
          }
          const { added, offers } = appendOffers(result.offers);
          if (added) {
            const bySource = new Map();
            for (const o of offers) {
              if (!bySource.has(o.source)) bySource.set(o.source, []);
              bySource.get(o.source).push(o);
            }
            for (const [src, list] of bySource) appendScanHistory(list, `ua-${src}`);
            watcher.ingestOffers(offers, { unread: true });
          }
          job.result = {
            added,
            rawCount: result.rawCount,
            filteredCount: result.filteredCount,
            filter: 'body',
            verboseHttpLog: result.verboseHttpLog === true,
            linkedin: result.linkedinMeta || { authed: result.linkedinAuthed },
            errors: result.errors || [],
            logs: result.logs || [],
            sample: (offers || []).slice(0, 15),
          };
          job.status = 'done';
          onLog(
            `✓ готово · +${added} (raw ${result.rawCount} → filter ${result.filteredCount})` +
              (result.verboseHttpLog ? ' · HTTP полный' : ' · HTTP краткий')
          );
        } catch (e) {
          job.error = e.message || String(e);
          job.status = 'error';
          onLog(`✗ ${job.error}`);
        }
      })();

      return send(res, 200, { id, status: 'running' });
    }
    if (req.method === 'GET' && pathname.startsWith('/api/scan/ua/')) {
      const id = decodeURIComponent(pathname.slice('/api/scan/ua/'.length));
      const job = scanJobs.get(id);
      if (!job) return send(res, 404, { error: 'scan job not found' });
      return send(res, 200, {
        id: job.id,
        status: job.status,
        log: job.log,
        result: job.result,
        error: job.error,
      });
    }

    // JobWatcher → Naymi: add vacancy URL(s) into data/pipeline.md
    if (req.method === 'POST' && pathname === '/api/pipeline/add') {
      const body = await readJson(req);
      const raw = Array.isArray(body.offers)
        ? body.offers
        : body.url
          ? [
              {
                url: String(body.url),
                company: body.company || '',
                title: body.title || body.position || '',
                postedAt: body.postedAt || '',
                source: body.source || 'JobWatcher',
              },
            ]
          : [];
      const offers = raw
        .map((o) => ({
          url: String(o.url || '').trim(),
          company: String(o.company || '').trim(),
          title: String(o.title || o.position || '').trim(),
          postedAt: String(o.postedAt || '').slice(0, 10),
          source: String(o.source || 'JobWatcher').trim(),
        }))
        .filter((o) => /^https?:\/\//i.test(o.url));
      if (!offers.length) {
        return send(res, 400, { ok: false, error: 'Нужен url или offers[]' }, 'application/json', req);
      }
      const result = appendOffers(offers);
      if (result.added) {
        appendScanHistory(result.offers, 'JobWatcher');
        watcher.ingestOffers(result.offers, { unread: true });
      }
      return send(
        res,
        200,
        { ok: true, added: result.added, totalPending: listPending().length },
        'application/json',
        req,
      );
    }

    if (req.method === 'POST' && pathname === '/api/pipeline/clear') {
      clearPending();
      return send(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/pipeline/remove') {
      const body = await readJson(req);
      removePendingUrls(body.urls || []);
      return send(res, 200, { ok: true });
    }

    send(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    send(res, 500, { error: err.message || String(err) });
  }
});

// Понятная ошибка, если порт уже занят (часто — предыдущий admin.mjs)
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(
      `\n  ✗ Порт ${PORT} уже занят — админка, скорее всего, уже запущена.\n` +
        `  Открой http://localhost:${PORT}\n` +
        `  Или останови старый процесс и запусти снова:\n` +
        `    Get-NetTCPConnection -LocalPort ${PORT} -State Listen | % { Stop-Process -Id $_.OwningProcess -Force }\n` +
        `    node admin.mjs\n`
    );
    process.exit(1);
  }
  console.error(err);
  process.exit(1);
});

server.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n  Naymi AI — Portal / Admin (единый процесс)`);
  console.log(`  ${url}`);
  console.log(`  Monitor:  ${url}/monitor`);
  console.log(`  CV/PDF:   кнопка CV в очереди (OpenRouter)`);
  if (WATCH_AUTO) {
    watcher.start();
    console.log(`  Watcher:  auto-start ON (NAYMI_WATCH_AUTO=0 to disable)\n`);
  } else {
    console.log(`  Watcher:  auto-start OFF\n`);
  }
  // Open browser (Windows / mac / linux)
  const openCmd =
    process.platform === 'win32'
      ? `start "" "${url}"`
      : process.platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(openCmd, () => {});
});
