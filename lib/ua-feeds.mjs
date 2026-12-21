/**
 * UA portal feeds:
 *   DOU      → RSS  (job-watcher)
 *   Djinni   → RSS  (job-watcher)
 *   Jobico   → MCP  (job-watcher)
 *   RobotaUa → JSON https://api.rabota.ua/vacancy/search
 *   WorkUa   → Playwright HTML https://www.work.ua/jobs-{slug}/
 *   HappyMonday → JSON https://happymonday.ua/jobs-feed.json (без ключа)
 *   LinkedIn → Playwright guest SERP + JSON-LD (optional LINKEDIN_LI_AT)
 *   JustJoin → Playwright https://justjoin.it/job-offers/all-locations/{slug}
 *   NoFluff  → Playwright + Chrome channel https://nofluffjobs.com/pl/{cat}
 *   Jooble   → JSON API https://jooble.org/api/{JOOBLE_API_KEY}
 *   WeWorkRemotely → RSS https://weworkremotely.com/categories/{slug}.rss
 *   RemoteCo → Playwright HTML (Akamai часто 403)
 *   Wellfound → Playwright https://wellfound.com/role/r/{slug}
 */
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { XMLParser } from 'fast-xml-parser';
import { toDateISO, isPostedWithinDays, sortOffersNewestFirst } from './date-utils.mjs';
import { fetchLinkedInKeywords, isLinkedInAuthed } from './linkedin-feeds.mjs';
import {
  getCookieHeader,
  getPlaywrightCookies,
  isPortalAuthed,
  getPortalAuthStatus,
} from './portal-auth.mjs';
import { resolvePlaywrightAuth, getStorageStatePath } from './browser-login.mjs';
import { buildBodyFilter, resolveBodyFilterConfig } from './body-filter.mjs';
import {
  fetchJustJoinCategories,
  fetchNoFluffCategories,
  fetchJooble,
} from './eu-feeds.mjs';
import {
  fetchWeWorkRemotelyCategories,
  fetchRemoteCoCategories,
  fetchWellfoundCategories,
} from './remote-feeds.mjs';
import { runScanTrace, tracedFetch, tracedGoto, traceHttp } from './scan-trace.mjs';
import { loadEnvFile } from './openrouter.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = join(ROOT, 'config', 'ua-feeds.yml');

const DOU_ORIGIN = 'https://jobs.dou.ua';
const DJINNI_ORIGIN = 'https://djinni.co';
const JOBICO_ORIGIN = 'https://www.jobico.io';
const WORKUA_ORIGIN = 'https://www.work.ua';
const RABOTA_API = 'https://api.rabota.ua/vacancy/search';
const RSS_ACCEPT = 'application/rss+xml, application/xml, text/xml';
/** Краткое описание для модалки / TG (раньше 260 — слишком обрезало JD). */
const FEED_SUMMARY_LENGTH = 1500;
/** Longer text kept for keyword filter (body only — title never matched). */
const FEED_BODY_LENGTH = 6000;
/** Robota.ua: раньше брали только page=0 (40 шт.) — свежие глубже списка терялись. */
const ROBOTA_PAGE_SIZE = 40;
const ROBOTA_MAX_PAGES = 5; // до 200 вакансий на keyword
/** Jobico MCP: limit≤20; пагинация через page=1..N. */
const JOBICO_PAGE_SIZE = 20;
const JOBICO_MAX_PAGES = 3;
/** Work.ua: первая страница листинга + page=2..N. */
const WORKUA_MAX_PAGES = 3;
const DOU_LEGAL_SUFFIX = /^(Inc|LLC|Ltd|LTD|GmbH|Corp|B\.?V|S\.?A|Oy|AB)\b\.?/;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

/** Source ids shown in Admin / history */
const SOURCE_KEYS = [
  'DOU',
  'Djinni',
  'Jobico',
  'RobotaUa',
  'WorkUa',
  'HappyMonday',
  'LinkedIn',
  'JustJoin',
  'NoFluff',
  'Jooble',
  'WeWorkRemotely',
  'RemoteCo',
  'Wellfound',
];
const HAPPYMONDAY_ORIGIN = 'https://happymonday.ua';
/** Public feed: docs https://happymonday.ua/developers/job-feed — per_page max 100. */
const HAPPYMONDAY_PAGE_SIZE = 100;
const HAPPYMONDAY_MAX_PAGES = 2;

const xmlParser = new XMLParser({
  ignoreAttributes: true,
  isArray: (name) => name === 'item' || name === 'category',
  processEntities: true,
});

function asText(value) {
  return value == null ? '' : String(value);
}

function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ');
}

function stripHtml(html) {
  return decodeEntities(
    String(html ?? '')
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Убрать title из описания — body_filter не должен матчить заголовок. */
function bodyWithoutTitle(body, title) {
  let b = String(body || '')
    .replace(/\s+/g, ' ')
    .trim();
  const t = String(title || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!b || !t) return b;
  if (b.toLowerCase().startsWith(t.toLowerCase())) {
    return b
      .slice(t.length)
      .replace(/^[\s\-–—|:·,.]+/, '')
      .trim();
  }
  const re = new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  return b.replace(re, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeLink(link, base) {
  try {
    const url = new URL(link, base);
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return link;
  }
}

/** Город / «дистанційно» / «Вся Україна» на карточке Work.ua. */
const WORKUA_LOCATION_RE =
  /вся україна|дистанц|віддален|remote|гібрид|київ|львів|харків|одес|дніпр|дніпро|вінниц|запоріж|полтав|черніг|черкас|івано-франк|ужгород|микола|хмельниц|рівне|терноп|луцьк|житомир|суми|кропивниц|чернівц|кривий ріг|за кордоном|область/i;

/**
 * «Львів, [2,6 км від центру](url)» і «Львів, вулиця …» → «Львів».
 * Рядок із відстанню раніше викидався цілком, і місто не потрапляло в чергу.
 */
function normalizeWorkUaPlace(raw) {
  let s = String(raw || '')
    .replace(/^\*+\s*/, '')
    .replace(/\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\d+(?:[,.]\d+)?\s*км\s+від\s+центру/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = s
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 1 && /вул|вулиця|просп|провул|бульвар|площа|шосе/i.test(parts.slice(1).join(' '))) {
    s = parts[0];
  }
  s = s.replace(/^[,·\s]+|[,·\s]+$/g, '').trim();
  if (!s || s.length > 70 || !WORKUA_LOCATION_RE.test(s)) return '';
  return s;
}

const DJINNI_COUNTRY = {
  UA: 'Україна',
  UKR: 'Україна',
  PL: 'Польща',
  POL: 'Польща',
  DE: 'Німеччина',
  DEU: 'Німеччина',
};

function asList(value) {
  if (value == null || value === '') return [];
  return (Array.isArray(value) ? value : [value]).map((v) => String(v || '').trim()).filter(Boolean);
}

/**
 * Город / країна / дистанційно з JSON-LD JobPosting на сторінці Djinni.
 * RSS локацію не віддає — вона лежить у ld+json списку та картки вакансії.
 */
export function locationFromDjinniJobPosting(node) {
  if (!node || node['@type'] !== 'JobPosting') return '';
  const remote = String(node.jobLocationType || '').toUpperCase() === 'TELECOMMUTE';
  const addr = node.jobLocation?.address || {};
  const cities = asList(addr.addressLocality);
  let country = String(addr.addressCountry || '').trim();
  if (/^[A-Z]{2,3}$/.test(country)) country = DJINNI_COUNTRY[country] || '';
  if (!country) {
    const rawReqs = node.applicantLocationRequirements;
    const reqs = rawReqs == null ? [] : Array.isArray(rawReqs) ? rawReqs : [rawReqs];
    const code = reqs.map((r) => r?.address?.addressCountry).find(Boolean);
    const raw = String(code || '').trim();
    country = DJINNI_COUNTRY[raw] || (/^[A-Z]{2,3}$/.test(raw) ? '' : raw);
  }
  const city = cities.join(', ');
  if (remote && city) return `${city} · дистанційно`;
  if (remote) return country ? `Дистанційно · ${country}` : 'Дистанційно';
  if (city && country && !city.toLowerCase().includes(country.toLowerCase())) {
    return `${city}, ${country}`;
  }
  return city || country || '';
}

/** Усі JobPosting із HTML Djinni → Map(url без query → локація). */
export function djinniLocationsFromHtml(html) {
  const map = new Map();
  const re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi;
  for (const block of String(html || '').matchAll(re)) {
    let data;
    try {
      data = JSON.parse(block[1]);
    } catch {
      continue;
    }
    const roots = Array.isArray(data) ? data : [data];
    for (const root of roots) {
      const graph = root?.['@graph'];
      const nodes = graph == null ? [root] : Array.isArray(graph) ? graph : [graph];
      for (const node of nodes) {
        const loc = locationFromDjinniJobPosting(node);
        const url = String(node?.url || '').split('?')[0];
        if (url && loc) map.set(url.replace(/\/$/, ''), loc);
      }
    }
  }
  return map;
}

function djinniLocationForUrl(map, url) {
  const key = String(url || '').split('?')[0].replace(/\/$/, '');
  return map.get(key) || '';
}

function parseRssItems(xmlText, label) {
  let document;
  try {
    document = xmlParser.parse(xmlText);
  } catch (err) {
    throw new Error(`RSS parse failed (${label}): ${err.message}`);
  }
  const items = document?.rss?.channel?.item;
  if (!items) return [];
  return items.map((item) => ({
    title: asText(item.title),
    link: asText(item.link),
    pubDate: asText(item.pubDate),
    description: asText(item.description),
    categories: (item.category ?? []).map((c) => asText(c).trim()),
  }));
}

function parseDouTitle(rawTitle, link) {
  const match = rawTitle.match(/^(.*) в ([^,]+)(?:,\s*(.*))?$/);
  if (match) {
    let company = (match[2] || '').trim();
    let location = (match[3] || '').trim();
    if (DOU_LEGAL_SUFFIX.test(location)) {
      const [suffix = '', ...tail] = location.split(',');
      company = `${company}, ${suffix.trim()}`;
      location = tail.join(',').trim();
    }
    return { title: (match[1] || '').trim(), company, location };
  }
  const companySlug = link.match(/\/companies\/([^/]+)\//);
  return { title: rawTitle.trim(), company: companySlug?.[1] ?? '', location: '' };
}

async function fetchDou(category) {
  const url = `${DOU_ORIGIN}/vacancies/feeds/?category=${encodeURIComponent(category)}`;
  const meta = { source: 'DOU', category, deferResLog: true };
  const cookie = getCookieHeader('DOU');
  const tr = await tracedFetch(
    url,
    {
      headers: {
        'User-Agent': 'NaymiAI-UAFeeds/1.0 (+https://github.com/punjet/naymi-ai)',
        Accept: RSS_ACCEPT,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      redirect: 'follow',
    },
    meta
  );
  if (!tr.ok) throw new Error(`HTTP ${tr.status} for ${url}`);
  const items = parseRssItems(tr.text, `DOU · ${category}`);
  const mapped = items.map((item) => {
    const link = normalizeLink(item.link, DOU_ORIGIN);
    const parsed = parseDouTitle(item.title, link);
    const desc = stripHtml(item.description);
    const title = parsed.title;
    return {
      url: item.link || link,
      title,
      company: parsed.company,
      location: parsed.location,
      source: 'DOU',
      category,
      postedAt: toDateISO(item.pubDate),
      summary: desc.slice(0, FEED_SUMMARY_LENGTH),
      // RSS description без title — фильтр только по телу
      body: bodyWithoutTitle(desc, title).slice(0, FEED_BODY_LENGTH),
    };
  });
  // ← ответ: статус, тело RSS (обрезанное), число вакансий, мс
  tr.finish({ count: mapped.length });
  return mapped;
}

/**
 * primary_keyword у Djinni — только их категория (PHP, Python, DevOps…).
 * Docker и Kubernetes категориями не являются: RSS на них отдаёт общую ленту,
 * и скан помечал запрос ошибкой. Эти слова ищем внутри категории DevOps.
 */
const DJINNI_TEXT_INSIDE = {
  docker: { primary: 'DevOps', pattern: /docker/i },
  kubernetes: { primary: 'DevOps', pattern: /kubernetes|\bk8s\b/i },
  k8s: { primary: 'DevOps', pattern: /kubernetes|\bk8s\b/i },
};

function djinniRequest(category) {
  const label = String(category || '').trim();
  const alias = DJINNI_TEXT_INSIDE[label.toLowerCase()];
  if (!alias) return { primary: label, pattern: null };
  return { primary: alias.primary, pattern: alias.pattern };
}

async function fetchDjinni(category) {
  const query = djinniRequest(category);
  const url = `${DJINNI_ORIGIN}/jobs/rss/?primary_keyword=${encodeURIComponent(query.primary)}`;
  const meta = { source: 'Djinni', category, deferResLog: true };
  const cookie = getCookieHeader('Djinni');
  const tr = await tracedFetch(
    url,
    {
      headers: {
        'User-Agent': 'NaymiAI-UAFeeds/1.0 (+https://github.com/punjet/naymi-ai)',
        Accept: RSS_ACCEPT,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      redirect: 'follow',
    },
    meta
  );
  if (!tr.ok) throw new Error(`HTTP ${tr.status} for ${url}`);
  const items = parseRssItems(tr.text, `Djinni · ${category}`);
  // Совпадение по настоящей категории. Для Docker/Kubernetes — ещё и по тексту вакансии.
  let matching = items.filter((item) => item.categories.includes(query.primary));
  if (query.pattern) {
    matching = matching.filter((item) =>
      query.pattern.test(`${item.title}\n${item.description}\n${item.categories.join(' ')}`)
    );
  }
  // Неизвестное слово: Djinni отдаёт всю ленту без этой категории. Не валим весь скан.
  if (!query.pattern && items.length && !matching.length) {
    tr.finish({
      count: 0,
      error: `неизвестный keyword "${category}"`,
    });
    const err = new Error(
      `Djinni: неизвестный primary_keyword "${category}" — категория пропущена`
    );
    err.code = 'DJINNI_UNKNOWN_KEYWORD';
    err.soft = true;
    throw err;
  }
  const mapped = matching.map((item) => {
    const link = normalizeLink(item.link, DJINNI_ORIGIN);
    const title = item.title.trim();
    const desc = stripHtml(item.description);
    return {
      url: item.link || link,
      title,
      company: '',
      location: '',
      source: 'Djinni',
      category,
      postedAt: toDateISO(item.pubDate),
      summary: desc.slice(0, FEED_SUMMARY_LENGTH),
      body: bodyWithoutTitle(desc, title).slice(0, FEED_BODY_LENGTH),
    };
  });
  // Локація не в RSS. Один HTML-запит списку: JSON-LD JobPosting (місто / TELECOMMUTE).
  try {
    const pageUrl = `${DJINNI_ORIGIN}/jobs/?primary_keyword=${encodeURIComponent(query.primary)}`;
    const htmlTr = await tracedFetch(
      pageUrl,
      {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html',
        },
        redirect: 'follow',
      },
      { source: 'Djinni', category, note: 'locations', deferResLog: true }
    );
    if (htmlTr.ok) {
      const locMap = djinniLocationsFromHtml(htmlTr.text);
      let filled = 0;
      for (const offer of mapped) {
        const loc = djinniLocationForUrl(locMap, offer.url);
        if (loc) {
          offer.location = loc;
          filled += 1;
        }
      }
      htmlTr.finish({ count: filled });
    } else {
      htmlTr.finish({ error: `HTTP ${htmlTr.status}`, count: 0 });
    }
  } catch {
    /* список без локації не валить скан */
  }
  tr.finish({ count: mapped.length });
  return mapped;
}

/**
 * Jobico MCP search_jobs.
 * Важно: specialty — только id вроде backend/frontend/fullstack (php/python → 0).
 * Для ключевых слов из yaml используем query (свободный поиск по title/tech).
 * API принимает limit≤20; глубже — page=1,2,3… (limit=25+ → Invalid tool arguments).
 */
async function fetchJobico(category) {
  const url = `${JOBICO_ORIGIN}/api/mcp`;
  const q = String(category || '').trim();
  // Известные specialty-id Jobico (иначе — query)
  const SPECIALTY_IDS = new Set([
    'backend',
    'frontend',
    'fullstack',
    'mobile',
    'devops',
    'qa',
    'design',
    'pm',
    'hr',
    'marketing',
  ]);
  const baseArgs = SPECIALTY_IDS.has(q.toLowerCase())
    ? { specialty: q.toLowerCase(), limit: JOBICO_PAGE_SIZE }
    : { query: q, limit: JOBICO_PAGE_SIZE };

  const mapJob = (v) => {
    const link = normalizeLink(v.url, JOBICO_ORIGIN);
    const title = (v.title || '').trim();
    const tech = Array.isArray(v.techStack) ? v.techStack.join(' ') : '';
    return {
      url: v.url || link,
      title,
      company: v.company?.name || '',
      location: [v.city, v.country].filter(Boolean).join(', '),
      source: 'Jobico',
      category,
      postedAt: toDateISO(v.postedAt || v.publishedAt || v.date),
      summary: tech.slice(0, FEED_SUMMARY_LENGTH),
      techStack: v.techStack || [],
      // title + tech — иначе body_filter режет вакансии без стека в description
      body: [title, tech].filter(Boolean).join('\n').slice(0, FEED_BODY_LENGTH),
    };
  };

  const seen = new Set();
  const all = [];
  let pagesDone = 0;
  for (let page = 1; page <= JOBICO_MAX_PAGES; page++) {
    const args = { ...baseArgs, page };
    const meta = {
      source: 'Jobico',
      category,
      deferResLog: true,
      note: `page ${page}/${JOBICO_MAX_PAGES}`,
    };
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: page,
      method: 'tools/call',
      params: { name: 'search_jobs', arguments: args },
    });
    const tr = await tracedFetch(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'User-Agent': 'NaymiAI-UAFeeds/1.0',
        },
        body,
      },
      meta
    );
    if (!tr.ok) {
      if (page === 1) throw new Error(`Jobico HTTP ${tr.status}`);
      tr.finish({ error: `HTTP ${tr.status}`, count: 0 });
      break;
    }
    const payload = tr.json();
    if (payload.error) {
      const msg = payload.error.message || 'Jobico MCP error';
      if (page === 1) {
        tr.finish({ error: msg });
        throw new Error(msg);
      }
      tr.finish({ error: msg, count: 0 });
      break;
    }
    // Иногда jobs только в content[0].text JSON
    let jobs = payload.result?.structuredContent?.jobs || [];
    if (!jobs.length && payload.result?.content?.[0]?.text) {
      try {
        const nested = JSON.parse(payload.result.content[0].text);
        jobs = nested.jobs || [];
      } catch {
        /* ignore */
      }
    }
    let added = 0;
    for (const v of jobs) {
      const mapped = mapJob(v);
      const key = mapped.url || '';
      if (!key || seen.has(key)) continue;
      seen.add(key);
      all.push(mapped);
      added += 1;
    }
    pagesDone += 1;
    tr.finish({
      count: added,
      note:
        (args.query ? `query=${args.query}` : `specialty=${args.specialty}`) +
        ` · page ${page}`,
    });
    // Пустая или короткая страница — дальше листать бессмысленно
    if (!jobs.length || jobs.length < JOBICO_PAGE_SIZE) break;
  }
  return all;
}

/** Одна карточка Robota.ua search API → offer. */
function mapRobotaDocument(v, keyword) {
  const id = v.id;
  const notebookId = v.notebookId;
  const jobUrl =
    id && notebookId
      ? `https://rabota.ua/ua/company${notebookId}/vacancy${id}`
      : `https://rabota.ua/ua/vacancy${id}`;
  const title = (v.name || '').trim();
  // Search API почти всегда отдаёт shortDescription = реклама компании без стека.
  // Полный JD (LLM/Python/…) только в GraphQL dracula — Cloudflare без сессии.
  // Поэтому в body кладём title + сниппет: иначе «AI Solution Architect» отсекается
  // body_filter (title раньше запрещён, а в сниппете нет positive-ключей).
  const desc = stripHtml(v.shortDescription || v.description || '');
  const body = [title, bodyWithoutTitle(desc, title)].filter(Boolean).join('\n');
  return {
    url: jobUrl,
    title,
    company: v.companyName || '',
    location: v.cityName || '',
    source: 'RobotaUa',
    category: keyword,
    postedAt: toDateISO(v.date),
    summary: desc.slice(0, FEED_SUMMARY_LENGTH),
    body: body.slice(0, FEED_BODY_LENGTH),
  };
}

/**
 * Happy Monday — публичный JSON-фид без API-ключа.
 * Docs: https://happymonday.ua/developers/job-feed
 * category = slug профессии (php, python, devops, pidtrymka…).
 */
function mapHappyMondayJob(v, category, opts = {}) {
  const title = String(v.title || '').trim();
  const desc = stripHtml(v.description || '');
  const cities = (Array.isArray(v.cities) ? v.cities : [])
    .map((c) => (c && c.name) || '')
    .map((s) => String(s).trim())
    .filter(Boolean);
  const formats = (Array.isArray(v.job_format) ? v.job_format : []).map(String);
  const isRemote = formats.some((f) => /remote|віддален|дистанц/i.test(f));
  let location = cities.join(', ');
  if (isRemote) {
    location = location ? `${location} · дистанційно` : 'Дистанційно';
  }
  const jobUrl = String(v.url || '').trim();
  // title в body: иначе body_filter отсекает роли без стека в description
  const body = [title, bodyWithoutTitle(desc, title)].filter(Boolean).join('\n');
  /**
   * preferUpdatedAt (настройка Настройки → Свежесть):
   * true — как на сайте (post_modified / bump); иначе только published_at.
   */
  const preferUpdatedAt = opts.preferUpdatedAt !== false;
  let freshRaw = preferUpdatedAt
    ? v.updated_at || v.published_at || ''
    : v.published_at || v.updated_at || '';
  if (preferUpdatedAt) {
    const pubMs = Date.parse(v.published_at || '');
    const updMs = Date.parse(v.updated_at || '');
    if (Number.isFinite(pubMs) && Number.isFinite(updMs)) {
      freshRaw = updMs >= pubMs ? v.updated_at : v.published_at;
    }
  }
  return {
    url: jobUrl,
    title,
    company: (v.company && v.company.name) || '',
    location,
    source: 'HappyMonday',
    category,
    postedAt: toDateISO(freshRaw),
    summary: desc.slice(0, FEED_SUMMARY_LENGTH),
    body: body.slice(0, FEED_BODY_LENGTH),
  };
}

async function fetchHappyMonday(category, opts = {}) {
  const slug = String(category || '')
    .trim()
    .toLowerCase();
  if (!slug) return [];
  // Cookie/browser-сессия опциональны: публичный feed работает и без них
  const cookie = getCookieHeader('HappyMonday');
  const mapOpts = { preferUpdatedAt: opts.preferUpdatedAt !== false };
  const seen = new Set();
  const all = [];
  for (let page = 1; page <= HAPPYMONDAY_MAX_PAGES; page++) {
    const url =
      `${HAPPYMONDAY_ORIGIN}/jobs-feed.json` +
      `?category=${encodeURIComponent(slug)}` +
      `&page=${page}&per_page=${HAPPYMONDAY_PAGE_SIZE}`;
    const meta = {
      source: 'HappyMonday',
      category: slug,
      deferResLog: true,
      note: `page ${page}/${HAPPYMONDAY_MAX_PAGES}`,
    };
    const tr = await tracedFetch(
      url,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': BROWSER_UA,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        redirect: 'follow',
      },
      meta
    );
    if (!tr.ok) {
      if (page === 1) throw new Error(`HappyMonday HTTP ${tr.status}`);
      tr.finish({ error: `HTTP ${tr.status}`, count: 0 });
      break;
    }
    let payload;
    try {
      payload = tr.json();
    } catch (err) {
      if (page === 1) throw new Error(`HappyMonday JSON: ${err.message}`);
      tr.finish({ error: 'bad JSON', count: 0 });
      break;
    }
    const jobs = Array.isArray(payload?.data) ? payload.data : [];
    let added = 0;
    for (const v of jobs) {
      const mapped = mapHappyMondayJob(v, slug, mapOpts);
      if (!mapped.url || !mapped.title || seen.has(mapped.url)) continue;
      seen.add(mapped.url);
      all.push(mapped);
      added += 1;
    }
    const total = Number(payload?.meta?.total);
    tr.finish({
      count: added,
      note:
        Number.isFinite(total) && total >= 0
          ? `page ${page} · total ${total}`
          : `page ${page}`,
    });
    // Пустая страница или уже собрали всё — дальше не листаем
    if (!jobs.length || jobs.length < HAPPYMONDAY_PAGE_SIZE) break;
    if (Number.isFinite(total) && all.length >= total) break;
  }
  return sortOffersNewestFirst(all);
}

/**
 * Robota.ua / rabota.ua — public search API (no auth).
 * Листаем page=0..N−1: раньше только первая страница → мало новых при большом total.
 * Link pattern: /ua/company{notebookId}/vacancy{id}
 */
async function fetchRobotaUa(keyword) {
  const cookie = getCookieHeader('RobotaUa');
  const headers = {
    Accept: 'application/json',
    'User-Agent': BROWSER_UA,
    ...(cookie ? { Cookie: cookie } : {}),
  };
  const seen = new Set();
  const all = [];
  let totalHint = null;
  for (let page = 0; page < ROBOTA_MAX_PAGES; page++) {
    const url =
      `${RABOTA_API}?keyWords=${encodeURIComponent(keyword)}` +
      `&count=${ROBOTA_PAGE_SIZE}&page=${page}`;
    const meta = {
      source: 'RobotaUa',
      category: keyword,
      deferResLog: true,
      note: `page ${page + 1}/${ROBOTA_MAX_PAGES}`,
    };
    const tr = await tracedFetch(url, { headers }, meta);
    if (!tr.ok) {
      if (page === 0) throw new Error(`Robota.ua HTTP ${tr.status}`);
      tr.finish({ error: `HTTP ${tr.status}`, count: 0 });
      break;
    }
    const payload = tr.json();
    if (totalHint == null && payload.total != null) totalHint = Number(payload.total);
    const docs = payload.documents || [];
    let added = 0;
    for (const v of docs) {
      const mapped = mapRobotaDocument(v, keyword);
      if (!mapped.url || seen.has(mapped.url)) continue;
      seen.add(mapped.url);
      all.push(mapped);
      added += 1;
    }
    tr.finish({
      count: added,
      note: totalHint != null ? `total≈${totalHint}` : undefined,
    });
    if (!docs.length || docs.length < ROBOTA_PAGE_SIZE) break;
    // Уже собрали всё, что API заявил в total
    if (totalHint != null && all.length >= totalHint) break;
  }
  return all;
}

/** Нормализовать slug категории Work.ua (php → jobs-php). */
function workUaSlug(category) {
  return String(category || '')
    .trim()
    .toLowerCase()
    .replace(/^jobs-/, '')
    .replace(/[^a-z0-9+-]+/gi, '');
}

/**
 * Парсинг markdown от r.jina.ai по листингу Work.ua.
 * Карточки: ## [Title](https://www.work.ua/jobs/ID/ "… від DATE")
 */
function parseWorkUaJinaMarkdown(md, category) {
  const out = [];
  const seen = new Set();
  const re =
    /##\s*\[([^\]]+)\]\((https?:\/\/(?:www\.)?work\.ua\/jobs\/(\d+)\/?)(?:\s+"([^"]*)")?\)/gi;
  let m;
  while ((m = re.exec(md))) {
    const id = m[3];
    if (seen.has(id)) continue;
    seen.add(id);
    const title = m[1].trim();
    const jobUrl = m[2].split('?')[0];
    const tip = m[4] || '';
    // Зарплата + компанія + VIP + місто не вміщаються в 280 символів.
    const after = md.slice(m.index + m[0].length, m.index + m[0].length + 900);
    const lines = after
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    let company = '';
    let location = '';
    let seenCompany = false;
    for (const line of lines.slice(0, 16)) {
      const clean = line.replace(/^\*+\s*/, '').trim();
      if (!clean || /^[#\[]/.test(clean)) continue;
      // Місто часто йде разом із «2,6 км від центру» — спочатку зрізаємо відстань.
      const place = normalizeWorkUaPlace(clean);
      if (/грн|Досвід|Стандартний|Зв['’]?язок|VIP|У збережених|Зберегти|Нове$|год\.|страхуван|харчуван/i.test(clean) && !place) {
        continue;
      }
      if (seenCompany && place) {
        location = place;
        break;
      }
      // Спочатку компанія, наступний короткий рядок — місто / «Вся Україна» / дистанційно.
      if (!seenCompany && !place && clean.length >= 2 && clean.length < 90) {
        company = clean;
        seenCompany = true;
      }
    }
    const snippet = lines
      .filter((l) => l.length > 50 && !/^[#*![]/.test(l))
      .slice(0, 2)
      .join(' ')
      .slice(0, 2000);
    const body = [title, snippet].filter(Boolean).join('\n');
    out.push({
      url: jobUrl,
      title,
      company,
      location,
      source: 'WorkUa',
      category,
      postedAt: toDateISO(tip),
      summary: snippet.slice(0, FEED_SUMMARY_LENGTH),
      body: body.slice(0, FEED_BODY_LENGTH),
    });
  }
  return out;
}

/** url → локація з markdown лістингу Work.ua (r.jina.ai). */
export function workUaLocationsFromMarkdown(md) {
  const map = new Map();
  for (const offer of parseWorkUaJinaMarkdown(md, '')) {
    if (offer.url && offer.location) map.set(offer.url.replace(/\/$/, ''), offer.location);
  }
  return map;
}

/** Один запрос к r.jina.ai; при upstream 403 — повтор с паузой. */
async function fetchJinaMarkdown(targetUrl, meta, { retries = 2 } = {}) {
  let last = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1200 * attempt));
    const proxyUrl = `https://r.jina.ai/${targetUrl}`;
    const tr = await tracedFetch(
      proxyUrl,
      {
        headers: {
          Accept: 'text/plain',
          'X-Return-Format': 'markdown',
          'User-Agent': 'NaymiAI-UAFeeds/1.0',
        },
      },
      {
        ...meta,
        deferResLog: true,
        note: `${meta.note || 'jina'}${attempt ? ` · retry ${attempt}` : ''}`,
      }
    );
    last = tr;
    if (!tr.ok) {
      tr.finish({ error: `Jina HTTP ${tr.status}`, count: 0 });
      continue;
    }
    if (/доступ до сайту тимчасово заборонено|returned error 403/i.test(tr.text)) {
      tr.finish({ error: 'upstream 403 via jina', count: 0 });
      continue;
    }
    return tr;
  }
  return last;
}

/**
 * URL листинга Work.ua с пагинацией (?page=2…).
 * page=1 → без параметра (канонический первый экран).
 */
function workUaListUrls(slug, page) {
  const p = Number(page) > 1 ? Number(page) : 1;
  const qs = p > 1 ? `?page=${p}` : '';
  const searchQs =
    p > 1
      ? `?search=${encodeURIComponent(slug)}&page=${p}`
      : `?search=${encodeURIComponent(slug)}`;
  return {
    categoryUrl: `${WORKUA_ORIGIN}/jobs-${slug}/${qs}`,
    searchUrl: `${WORKUA_ORIGIN}/jobs/${searchQs}`,
  };
}

/**
 * Guest Playwright на Work.ua получает CF 403 («Трохи зачекайте…»).
 * Fallback: публичный reader r.jina.ai → markdown листинга jobs-{slug}/
 * + page=2..N (раньше только первая страница).
 */
async function fetchWorkUaViaJina(categories) {
  const all = [];
  const slugErrors = [];
  const seen = new Set();
  let first = true;
  for (const category of categories || []) {
    const slug = workUaSlug(category);
    if (!slug) continue;
    if (!first) await new Promise((r) => setTimeout(r, 1100));
    first = false;
    const meta = {
      source: 'WorkUa',
      category,
      note: 'jina reader (CF bypass)',
    };
    try {
      let gotAny = false;
      for (let page = 1; page <= WORKUA_MAX_PAGES; page++) {
        const { categoryUrl, searchUrl } = workUaListUrls(slug, page);
        const targets = [categoryUrl, searchUrl];
        let pageItems = [];
        let used = null;
        for (const target of targets) {
          const tr = await fetchJinaMarkdown(
            target,
            { ...meta, note: `jina p${page}` },
            { retries: 1 }
          );
          if (!tr?.ok) continue;
          if (/доступ до сайту тимчасово заборонено|returned error 403/i.test(tr.text)) {
            continue;
          }
          pageItems = parseWorkUaJinaMarkdown(tr.text, category);
          used = tr;
          if (pageItems.length) {
            used.finish({ count: pageItems.length, note: `page ${page}` });
            break;
          }
          used.finish({ count: 0, note: `page ${page} parsed 0` });
        }
        if (!pageItems.length) {
          if (page === 1) slugErrors.push(`${slug}:jina empty/403`);
          break;
        }
        gotAny = true;
        let added = 0;
        for (const it of pageItems) {
          if (!it.url || seen.has(it.url)) continue;
          seen.add(it.url);
          all.push(it);
          added += 1;
        }
        // Мало новых на странице — дальше листать нечего
        if (added === 0 || pageItems.length < 8) break;
        if (page < WORKUA_MAX_PAGES) await new Promise((r) => setTimeout(r, 900));
      }
      if (!gotAny && !slugErrors.some((e) => e.startsWith(`${slug}:`))) {
        slugErrors.push(`${slug}:jina empty/403`);
      }
    } catch (err) {
      slugErrors.push(`${slug}:${err?.message || err}`);
    }
  }
  if (!all.length && slugErrors.length) {
    throw new Error(`Work.ua: нет вакансий (${slugErrors.join('; ')})`);
  }
  const sorted = sortOffersNewestFirst(all);
  if (slugErrors.length) {
    sorted._workUaWarn = `Пропущены slug: ${slugErrors.join('; ')}`;
  }
  return sorted;
}

/**
 * Work.ua — Category "php" → https://www.work.ua/jobs-php/
 *
 * Cloudflare: Playwright launch/channel + storageState → CF 403 (fingerprint).
 * Рабочая схема: classic chrome.exe --remote-debugging-port + постоянный
 * профиль data/auth/chrome-profiles/WorkUa, затем connectOverCDP.
 */
/** Вкладка Chromium умерла: дальше ждать на ней нельзя. */
function isWorkUaPageGone(err) {
  const msg = String(err?.message || err);
  return /crashed|Target closed|has been closed|browser has been closed|Execution context was destroyed/i.test(
    msg
  );
}

/** Собрать карточки вакансий с уже открытой страницы листинга Work.ua. */
async function extractWorkUaCards(page, category) {
  const items = await page.evaluate(
    ({ origin, category: cat }) => {
      const cards = [
        ...document.querySelectorAll('div.card.job-link, div.card-hover.job-link'),
      ];
      const out = [];
      const seen = new Set();
      for (const card of cards) {
        const a = card.querySelector('h2 a[href*="/jobs/"], a[href*="/jobs/"]');
        if (!a) continue;
        const href = a.getAttribute('href') || '';
        const m = href.match(/\/jobs\/(\d+)/);
        if (!m || seen.has(m[1])) continue;
        seen.add(m[1]);
        const title = (a.textContent || '').trim().replace(/\s+/g, ' ');
        const logo = card.querySelector('img.preview-img-logo, img[alt]');
        const company = (logo?.getAttribute('alt') || '').trim();
        const abs = href.startsWith('http') ? href : origin + href;
        const tip = a.getAttribute('title') || '';
        const descEl = card.querySelector(
          '.overflow, p.ellipsis, .job-link__description, [class*="description"]'
        );
        let snippet = (descEl?.textContent || '').replace(/\s+/g, ' ').trim();
        if (!snippet) {
          let cardText = (card.innerText || '').replace(/\s+/g, ' ').trim();
          if (title) cardText = cardText.replace(title, ' ').replace(/\s+/g, ' ').trim();
          if (company) cardText = cardText.replace(company, ' ').replace(/\s+/g, ' ').trim();
          snippet = cardText;
        }
        // Берём максимум текста с карточки (до 2.5k) — в модалке покажем полнее
        snippet = snippet.replace(title, ' ').replace(/\s+/g, ' ').trim().slice(0, 2500);
        const locRe = /вся україна|дистанц|віддален|remote|гібрид|київ|львів|харків|одес|дніпр|дніпро|вінниц|запоріж|полтав|черніг|черкас|івано-франк|ужгород|микола|хмельниц|рівне|терноп|луцьк|житомир|суми|кропивниц|чернівц|кривий ріг|за кордоном|область/i;
        let location = '';
        const marker = card.querySelector('.glyphicon-map-marker, [class*="map-marker"], [class*="geo-alt"]');
        if (marker && marker.parentElement) {
          location = (marker.parentElement.innerText || '').replace(/\s+/g, ' ').trim();
        }
        const tidy = (raw) => {
          let s = String(raw || '')
            .replace(/\d+(?:[,.]\d+)?\s*км\s+від\s+центру/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
          if (parts.length > 1 && /вул|вулиця|просп|провул|бульвар|площа|шосе/i.test(parts.slice(1).join(' '))) {
            s = parts[0];
          }
          s = s.replace(/^[,·\s]+|[,·\s]+$/g, '').trim();
          if (!s || s.length > 70 || !locRe.test(s) || s === title || s === company) return '';
          return s;
        };
        location = tidy(location);
        if (!location) {
          const lines = (card.innerText || '').split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
          location = lines.map(tidy).find(Boolean) || '';
        }
        const body = [title, snippet].filter(Boolean).join('\n');
        out.push({
          url: abs,
          title,
          company,
          location,
          source: 'WorkUa',
          category: cat,
          postedAtRaw: tip,
          summary: snippet.slice(0, 1500),
          body,
        });
      }
      return out;
    },
    { origin: WORKUA_ORIGIN, category }
  );
  return items.map((it) => ({
    ...it,
    postedAt: toDateISO(it.postedAtRaw),
    postedAtRaw: undefined,
  }));
}

/**
 * Берём из storageState только cookies/origins work.ua.
 * Полный дамп Chrome (тысячи чужих cookie) ломает CF fingerprint и тормозит context.
 */
function loadWorkUaStorageFiltered(storagePath) {
  if (!storagePath || !existsSync(storagePath)) return null;
  try {
    const raw = JSON.parse(readFileSync(storagePath, 'utf8'));
    const cookies = (raw.cookies || []).filter((c) =>
      /work\.ua/i.test(String(c.domain || ''))
    );
    const origins = (raw.origins || []).filter((o) =>
      /work\.ua/i.test(String(o.origin || ''))
    );
    const hasCf = cookies.some((c) => c.name === 'cf_clearance');
    return { cookies, origins, hasCf, totalRaw: (raw.cookies || []).length };
  } catch {
    return null;
  }
}

/** Cloudflare interstitial titles (UA / RU / EN). */
function isWorkUaCfTitle(title) {
  return /Трохи зачекайте|Один момент|Just a moment|Attention Required|Checking your browser|Bitte warten/i.test(
    String(title || '')
  );
}

/** Cloudflare challenge / пустая выдача — ждём карточки вакансий. */
async function waitWorkUaListingReady(page, { timeoutMs = 28000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const title = await page.title().catch(() => '');
    const challenged = isWorkUaCfTitle(title);
    if (!challenged) {
      const n = await page
        .locator('div.card.job-link, div.card-hover.job-link, h2 a[href*="/jobs/"]')
        .count()
        .catch(() => 0);
      if (n > 0) return { ok: true, cards: n };
      // Иногда title уже ok, а DOM ещё грузится
      const bodyHint = await page
        .locator('text=/вакансі|знайдено|jobs/i')
        .count()
        .catch(() => 0);
      if (bodyHint > 0) {
        await page.waitForTimeout(600);
        const n2 = await page
          .locator('div.card.job-link, div.card-hover.job-link, h2 a[href*="/jobs/"]')
          .count()
          .catch(() => 0);
        if (n2 > 0) return { ok: true, cards: n2 };
      }
    }
    await page.waitForTimeout(1200);
  }
  const title = await page.title().catch(() => '');
  const challenged = isWorkUaCfTitle(title);
  return { ok: false, challenged, title };
}

/**
 * Один slug Work.ua в уже открытом page (общий context на весь скан).
 * @returns {{ items: object[], error?: string }}
 */
async function fetchWorkUaSlugOnPage(page, category) {
  const slug = workUaSlug(category);
  if (!slug) return { items: [], error: 'empty-slug' };

  const meta = { source: 'WorkUa', category, deferResLog: true };
  const seen = new Set();
  const all = [];
  /** true = листинг через /jobs/?search= (CF на /jobs-slug/). */
  let useSearch = false;
  try {
    for (let pageNum = 1; pageNum <= WORKUA_MAX_PAGES; pageNum++) {
      const { categoryUrl, searchUrl } = workUaListUrls(slug, pageNum);
      const listUrl = useSearch ? searchUrl : categoryUrl;
      const nav = await tracedGoto(
        page,
        listUrl,
        { waitUntil: 'domcontentloaded', timeout: 60000 },
        { ...meta, note: `p${pageNum}${useSearch ? ' search' : ''}`, deferResLog: true }
      );
      let status = nav.status || 0;
      // CF clearance из headed Chrome: даём challenge JS доработать
      const ready = await waitWorkUaListingReady(page, {
        timeoutMs: pageNum === 1 ? 28000 : 12000,
      });
      let blocked = !ready.ok || status >= 400;

      // page 1 blocked на /jobs-slug/ → пробуем /jobs/?search=
      if (blocked && pageNum === 1 && !useSearch) {
        useSearch = true;
        const nav2 = await tracedGoto(
          page,
          searchUrl,
          { waitUntil: 'domcontentloaded', timeout: 60000 },
          { ...meta, note: 'search fallback', deferResLog: true }
        );
        const ready2 = await waitWorkUaListingReady(page, { timeoutMs: 22000 });
        if (!ready2.ok || (nav2.status || 0) >= 400) {
          nav.finish({ error: `HTTP ${status || 'CF'}`, count: 0 });
          nav2.finish({
            error: `HTTP ${nav2.status || 'CF'}${ready2.challenged ? ' challenge' : ''}`,
            count: 0,
          });
          return { items: [], error: `${slug}:CF/403` };
        }
        nav.finish({ error: `HTTP ${status || 'CF'} → search`, count: 0 });
        const items = await extractWorkUaCards(page, category);
        let added = 0;
        for (const it of items) {
          if (!it.url || seen.has(it.url)) continue;
          seen.add(it.url);
          all.push(it);
          added += 1;
        }
        nav2.finish({ count: added, note: 'page 1 search' });
        if (added === 0 || items.length < 8) break;
        continue;
      }

      // page≥2 + CF → search URL
      if (blocked && pageNum > 1 && !useSearch) {
        const navSearch = await tracedGoto(
          page,
          searchUrl,
          { waitUntil: 'domcontentloaded', timeout: 45000 },
          { ...meta, note: `p${pageNum} search after CF`, deferResLog: true }
        );
        const readyS = await waitWorkUaListingReady(page, { timeoutMs: 12000 });
        if (readyS.ok && (navSearch.status || 0) < 400) {
          nav.finish({ error: `HTTP ${status || 'CF'} → search p${pageNum}`, count: 0 });
          useSearch = true;
          const items = await extractWorkUaCards(page, category);
          let added = 0;
          for (const it of items) {
            if (!it.url || seen.has(it.url)) continue;
            seen.add(it.url);
            all.push(it);
            added += 1;
          }
          navSearch.finish({ count: added, note: `page ${pageNum} search` });
          if (added === 0 || items.length < 8) break;
          continue;
        }
        nav.finish({ error: `HTTP ${status || 'CF'}`, count: 0 });
        navSearch.finish({ error: `HTTP ${navSearch.status || 'CF'}`, count: 0 });
        break;
      }

      if (blocked) {
        nav.finish({
          error: `HTTP ${status || 'CF'}${ready.challenged ? ' challenge' : ''}`,
          count: 0,
        });
        if (pageNum === 1) return { items: [], error: `${slug}:CF/403` };
        break;
      }

      const items = await extractWorkUaCards(page, category);
      let added = 0;
      for (const it of items) {
        if (!it.url || seen.has(it.url)) continue;
        seen.add(it.url);
        all.push(it);
        added += 1;
      }
      nav.finish({ count: added, note: `page ${pageNum}` });
      if (added === 0 || items.length < 8) break;
    }
    return { items: all };
  } catch (err) {
    return { items: all, error: all.length ? undefined : `${slug}:${err?.message || err}` };
  }
}

/**
 * Work.ua: отдельный Chrome с classic --remote-debugging-port + постоянный профиль.
 * Playwright launch/channel даёт automation fingerprint → CF 403 даже с cf_clearance.
 * «Голый» chrome.exe + connectOverCDP проходит managed challenge за ~5–15с.
 */
async function fetchWorkUaCategories(categories) {
  const auth = resolvePlaywrightAuth('WorkUa', getPlaywrightCookies('WorkUa'));
  const hasAuth = Boolean(auth.storageState || auth.cookies?.length);
  const cats = (categories || []).map(String).filter(Boolean);
  if (!cats.length) return [];

  const { launchChromeClassicCDP } = await import('./playwright-launch.mjs');
  const { mkdirSync } = await import('node:fs');
  const profileDir = join(ROOT, 'data', 'auth', 'chrome-profiles', 'WorkUa');
  mkdirSync(profileDir, { recursive: true });

  // Тихий режим: ua-feeds.yml → workua_quiet_mode или WORKUA_HEADLESS=1.
  // Headless не показывает окно Chrome, но Cloudflare иногда снова отвечает 403.
  const cfgQuiet = loadConfig()?.workua_quiet_mode === true;
  const envQuiet = /^(1|true|yes)$/i.test(String(process.env.WORKUA_HEADLESS || '').trim());
  const wantHeadless = cfgQuiet || envQuiet;
  let launched = null;
  try {
    launched = await launchChromeClassicCDP({
      userDataDir: profileDir,
      port: Number(process.env.WORKUA_CDP_PORT || 9333),
      headless: wantHeadless,
      profileDirectory: 'Default',
    });
  } catch (launchErr) {
    // Без Chrome — пробуем jina (часто upstream 403)
    if (!hasAuth) {
      try {
        return await fetchWorkUaViaJina(cats);
      } catch (e) {
        throw new Error(
          `${e.message || e}. Chrome: ${launchErr.message || launchErr}`
        );
      }
    }
    throw launchErr;
  }

  const { context, close } = launched;
  // Прячем webdriver в новом документе (на всякий случай)
  await context.addInitScript(() => {
    try {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    } catch {
      /* ignore */
    }
  });

  // Подмешиваем work.ua cookies из storageState, если профиль ещё «холодный»
  const filtered = loadWorkUaStorageFiltered(auth.storageState);
  if (filtered?.cookies?.length) {
    try {
      await context.addCookies(filtered.cookies);
    } catch {
      /* ignore invalid cookie shapes */
    }
  }

  const page = context.pages().find((p) => !p.url().startsWith('devtools:')) ||
    (await context.newPage());
  const all = [];
  const slugErrors = [];

  try {
    // Прогрев: CF managed challenge на /jobs/ (обычно 5–15с)
    try {
      await page.goto(`${WORKUA_ORIGIN}/jobs/`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      });
      await waitWorkUaListingReady(page, { timeoutMs: 45000 });
    } catch {
      /* slug-запросы всё равно попробуем */
    }

    let first = true;
    for (const category of cats) {
      if (!first) await new Promise((r) => setTimeout(r, 700));
      first = false;
      const { items, error } = await fetchWorkUaSlugOnPage(page, category);
      if (items?.length) {
        all.push(...items);
      } else if (error) {
        try {
          const viaJina = await fetchWorkUaViaJina([category]);
          if (viaJina?.length) {
            all.push(...viaJina);
            continue;
          }
        } catch {
          /* jina empty/403 */
        }
        slugErrors.push(error);
      }
    }

    // Сохраняем сессию только после успешного листинга (не затирать CF-страницей)
    if (all.length) {
      try {
        await context.storageState({ path: getStorageStatePath('WorkUa') });
      } catch {
        /* ignore */
      }
    }

    if (!all.length && slugErrors.length) {
      throw new Error(
        `Work.ua: нет вакансий (${slugErrors.join('; ')}). ` +
          `CF: дождитесь прохождения challenge в окне Chrome профиля WorkUa ` +
          `(data/auth/chrome-profiles/WorkUa) или повторите скан.`
      );
    }
    const sorted = sortOffersNewestFirst(all);
    if (slugErrors.length) {
      sorted._workUaWarn = `Пропущены slug: ${slugErrors.join('; ')}`;
    }
    return sorted;
  } finally {
    try {
      await page.close();
    } catch {
      /* ignore */
    }
    if (typeof close === 'function') {
      await close();
    }
  }
}

/** Ensure categories is always string[] (YAML / UI may send a CSV string). */
function asCategoryList(value) {
  if (Array.isArray(value)) return value.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof value === 'string') {
    return value.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

/**
 * Jooble location: одна строка, CSV («Europe, Ukraine») или YAML-массив.
 * Раньше была только одна локация — вакансии с rgn=Ukraine не попадали при Europe.
 */
function asLocationList(value) {
  if (Array.isArray(value)) {
    return value.map(String).map((s) => s.trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function normalizeSources(sources = {}) {
  const out = {};
  for (const key of SOURCE_KEYS) {
    const s = sources[key] || {};
    // New sources default to enabled if listed in YAML; missing keys stay disabled unless present
    const present = Object.prototype.hasOwnProperty.call(sources, key);
    out[key] = {
      enabled: present ? s.enabled !== false : false,
      categories: asCategoryList(s.categories),
    };
    // Happy Monday: флаг свежести (updated_at) — не терять при normalize
    if (key === 'HappyMonday' && present) {
      out[key].prefer_updated_at = s.prefer_updated_at !== false;
    }
  }
  return out;
}

function loadConfig() {
  if (!existsSync(CONFIG_PATH)) {
    return {
      sources: {
        DOU: {
          enabled: true,
          categories: ['PHP', 'DevOps', 'AI/ML', 'Artificial Intelligence', 'Machine Learning'],
        },
        Djinni: { enabled: true, categories: ['PHP', 'DevOps'] },
        Jobico: {
          enabled: true,
          categories: ['PHP', 'Laravel', 'Python', 'AI Engineer', 'DevOps', 'Docker'],
        },
        RobotaUa: { enabled: true, categories: ['PHP', 'Laravel', 'DevOps'] },
        WorkUa: { enabled: true, categories: ['php', 'devops', 'docker'] },
        HappyMonday: {
          enabled: true,
          categories: ['php', 'python', 'devops', 'pidtrymka'],
        },
        LinkedIn: {
          enabled: true,
          categories: ['PHP', 'Laravel', 'DevOps Engineer remote'],
          location: 'Ukraine',
        },
        JustJoin: { enabled: true, categories: ['php', 'python', 'ai', 'devops'] },
        NoFluff: {
          enabled: true,
          categories: ['php', 'python', 'artificial-intelligence', 'devops'],
        },
        Jooble: {
          enabled: true,
          categories: ['PHP', 'Laravel', 'AI Engineer', 'DevOps Engineer'],
        },
        WeWorkRemotely: {
          enabled: true,
          categories: ['programming', 'devops', 'support'],
        },
        RemoteCo: { enabled: true, categories: ['developer', 'customer-service'] },
        Wellfound: {
          enabled: true,
          categories: ['software-engineer', 'devops-engineer', 'backend-engineer'],
        },
      },
      linkedin_location: 'Ukraine',
      jooble_location: 'Ukraine',
      body_filter: {
        positive: ['PHP', 'Laravel', 'DevOps', 'Docker', 'Kubernetes', 'AWS', 'CI/CD'],
        negative: ['Junior'],
      },
    };
  }
  const raw = yaml.load(readFileSync(CONFIG_PATH, 'utf-8')) || {};
  // If YAML has any of the legacy trio, treat unspecified new portals as enabled when keys exist
  const sources = normalizeSources(raw.sources || {});
  // Defaults for missing keys in existing configs: enable Robota/Work when file exists
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'RobotaUa')) {
    sources.RobotaUa = { enabled: true, categories: ['PHP', 'Laravel'] };
  }
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'WorkUa')) {
    sources.WorkUa = { enabled: true, categories: ['php'] };
  }
  // Happy Monday: slug'и из /jobs-feed-categories.json (php, devops, pidtrymka…)
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'HappyMonday')) {
    sources.HappyMonday = {
      enabled: true,
      prefer_updated_at: true,
      categories: [
        'php',
        'python',
        'devops',
        'fullstack-developer',
        'data-science',
        'data-analyst',
        'pidtrymka',
        'system_administrator',
      ],
    };
  } else if (raw.sources?.HappyMonday) {
    // Свежесть: updated_at (как на сайте) vs published_at — флаг из yaml / Настроек
    sources.HappyMonday.prefer_updated_at =
      raw.sources.HappyMonday.prefer_updated_at !== false;
  }
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'LinkedIn')) {
    sources.LinkedIn = {
      enabled: true,
      categories: ['PHP', 'Laravel'],
      location: raw.linkedin_location || 'Ukraine',
    };
  } else if (raw.sources?.LinkedIn) {
    sources.LinkedIn.location =
      raw.sources.LinkedIn.location || raw.linkedin_location || 'Ukraine';
  }
  // Новые EU-источники: если ключа нет в yaml — включаем с дефолтными категориями
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'JustJoin')) {
    sources.JustJoin = { enabled: true, categories: ['php', 'python', 'ai'] };
  }
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'NoFluff')) {
    sources.NoFluff = {
      enabled: true,
      categories: ['php', 'python', 'artificial-intelligence'],
    };
  }
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'Jooble')) {
    sources.Jooble = {
      enabled: true,
      categories: ['PHP', 'Laravel', 'AI Engineer'],
      location: raw.jooble_location || 'Ukraine',
    };
  } else if (raw.sources?.Jooble) {
    // Одна или несколько локаций (Europe + Ukraine) — список для scanUaFeeds
    const locs = asLocationList(
      raw.sources.Jooble.location || raw.jooble_location || 'Ukraine'
    );
    sources.Jooble.location = locs.length <= 1 ? locs[0] || 'Ukraine' : locs;
  }
  // Remote boards: если ключа нет в yaml — включаем с дефолтами
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'WeWorkRemotely')) {
    sources.WeWorkRemotely = {
      enabled: true,
      categories: ['programming', 'devops', 'support'],
    };
  }
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'RemoteCo')) {
    sources.RemoteCo = { enabled: true, categories: ['developer'] };
  }
  if (raw.sources && !Object.prototype.hasOwnProperty.call(raw.sources, 'Wellfound')) {
    sources.Wellfound = {
      enabled: true,
      categories: ['software-engineer', 'devops-engineer', 'backend-engineer'],
    };
  }
  // Ensure classic sources stay on if they were in file
  for (const key of ['DOU', 'Djinni', 'Jobico']) {
    if (raw.sources?.[key]) {
      sources[key].enabled = raw.sources[key].enabled !== false;
      sources[key].categories = asCategoryList(raw.sources[key].categories);
    }
  }
  return {
    ...raw,
    sources,
  };
}

/**
 * Persist UA feed categories / LinkedIn location into config/ua-feeds.yml.
 * Keeps body_filter and other keys intact.
 */
export function saveUaConfig(patch = {}) {
  const current = loadConfig();
  const next = { ...current };

  if (patch.linkedin_location) {
    next.linkedin_location = String(patch.linkedin_location).trim() || 'Ukraine';
  }
  if (patch.jooble_location != null) {
    // CSV / массив → в yaml одна строка или список (если >1)
    const locs = asLocationList(patch.jooble_location);
    next.jooble_location = locs.length <= 1 ? locs[0] || 'Ukraine' : locs.join(', ');
  }
  if (patch.max_posted_age_days != null) {
    const n = Number(patch.max_posted_age_days);
    next.max_posted_age_days = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 7;
  }
  if (patch.allow_undated_offers === true || patch.allow_undated_offers === false) {
    next.allow_undated_offers = patch.allow_undated_offers;
  }
  if (patch.prune_stale_pending === true || patch.prune_stale_pending === false) {
    next.prune_stale_pending = patch.prune_stale_pending;
  }
  // Расширенный HTTP-лог скана (кнопка UA + Watcher)
  if (patch.verbose_http_log === true || patch.verbose_http_log === false) {
    next.verbose_http_log = patch.verbose_http_log;
  }
  // Work.ua: тихий режим = headless Chrome без окна на рабочем столе
  if (patch.workua_quiet_mode === true || patch.workua_quiet_mode === false) {
    next.workua_quiet_mode = patch.workua_quiet_mode;
  }
  // body_filter: positive / negative — из Настроек (через запятую или с новой строки)
  if (patch.body_filter && typeof patch.body_filter === 'object') {
    const cur = next.body_filter || next.title_filter || { positive: [], negative: [] };
    const parseList = (v, fallback) => {
      if (v == null) return fallback;
      if (Array.isArray(v)) {
        return v.map((s) => String(s).trim()).filter(Boolean);
      }
      return String(v)
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    };
    next.body_filter = {
      positive: parseList(patch.body_filter.positive, cur.positive || []),
      negative: parseList(patch.body_filter.negative, cur.negative || []),
    };
    if (next.title_filter) delete next.title_filter;
  }

  next.sources = normalizeSources(current.sources || {});
  if (patch.sources && typeof patch.sources === 'object') {
    for (const key of Object.keys(patch.sources)) {
      if (!next.sources[key]) next.sources[key] = { enabled: true, categories: [] };
      const s = patch.sources[key] || {};
      if (s.enabled === false || s.enabled === true) next.sources[key].enabled = s.enabled;
      if (s.categories != null) {
        next.sources[key].categories = asCategoryList(s.categories);
      }
      // Jooble: location может быть «Europe, Ukraine» → массив в yaml
      if (s.location != null) {
        const locs = asLocationList(s.location);
        next.sources[key].location =
          locs.length <= 1 ? locs[0] || 'Ukraine' : locs;
      }
      // Happy Monday: возраст по updated_at (bump) или только published_at
      if (key === 'HappyMonday' && s.prefer_updated_at != null) {
        next.sources[key].prefer_updated_at = s.prefer_updated_at !== false;
      }
    }
  }

  // Prefer body_filter naming going forward
  if (next.title_filter && !next.body_filter) {
    next.body_filter = next.title_filter;
    delete next.title_filter;
  }

  const yamlText =
    yaml.dump(next, {
      lineWidth: 100,
      noRefs: true,
      quotingType: '"',
      forceQuotes: false,
    }) + '\n';
  writeFileSync(CONFIG_PATH, yamlText, 'utf8');
  return loadConfig();
}

/**
 * Scan all enabled UA sources from config (or overrides).
 * @param {object} [opts]
 * @param {object} [opts.sources] — override { DOU: {enabled, categories}, ... }
 * @param {boolean} [opts.applyTitleFilter=true] — apply body_filter keywords
 * @param {boolean} [opts.useConfigCategories] — keep categories from yaml (only apply enabled flags)
 */
export async function scanUaFeeds(opts = {}) {
  const config = loadConfig();
  // База всегда из yaml — иначе UI-переключатель {enabled:true} без categories
  // затирал весь source (rawCount становился 0).
  const sources = normalizeSources(config.sources || {});
  if (opts.sources) {
    for (const key of Object.keys(opts.sources)) {
      if (!sources[key]) sources[key] = { enabled: true, categories: [] };
      const ov = opts.sources[key] || {};
      if (ov.enabled === false || ov.enabled === true) sources[key].enabled = ov.enabled;
      // useConfigCategories: только enabled; категории/локация — из yaml
      if (!opts.useConfigCategories) {
        if (ov.categories != null) {
          sources[key].categories = asCategoryList(ov.categories);
        }
        if (ov.location != null) {
          sources[key].location = String(ov.location).trim();
        }
      }
    }
  }
  const applyFilter = opts.applyTitleFilter !== false;
  const offerOk = applyFilter ? buildBodyFilter(resolveBodyFilterConfig(config)) : () => true;

  const results = [];
  const errors = [];
  /** Строки лога для админки / watcher (время · источник · сообщение). */
  const logs = [];
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : null;
  // Расширенный HTTP-лог: opts.verboseHttp > yaml verbose_http_log (дефолт выкл.)
  const verboseHttp =
    opts.verboseHttp === true || opts.verboseHttp === false
      ? opts.verboseHttp
      : config.verbose_http_log === true;

  function scanLog(level, msg, meta = {}) {
    const at = new Date().toISOString();
    const time = at.slice(11, 19);
    const src = meta.source ? String(meta.source) : '';
    const cat = meta.category != null && meta.category !== '' ? String(meta.category) : '';
    const prefix = src
      ? cat
        ? `[${time}] ${src}/${cat}`
        : `[${time}] ${src}`
      : `[${time}]`;
    // Многострочный HTTP-dump: префикс только на первой строке
    const raw = String(msg);
    const line = raw.includes('\n')
      ? raw
          .split('\n')
          .map((l, i) => (i === 0 ? `${prefix} ${l}` : `         ${l}`))
          .join('\n')
      : `${prefix} ${raw}`;
    logs.push({ at, level, source: src || null, category: cat || null, message: raw, line });
    // Терминал: ошибки ярко, остальное обычным логом
    if (level === 'error') console.error('[scan-ua]', line);
    else console.log('[scan-ua]', line);
    try {
      onLog?.(line, { level, ...meta, at });
    } catch {
      /* UI callback не должен ронять скан */
    }
  }

  let rawCount = 0;
  let linkedinMeta = null;

  const jobs = [];

  if (sources.DOU?.enabled !== false) {
    for (const cat of sources.DOU?.categories || []) {
      jobs.push({ source: 'DOU', cat, fn: () => fetchDou(cat) });
    }
  }
  if (sources.Djinni?.enabled !== false) {
    for (const cat of sources.Djinni?.categories || []) {
      jobs.push({ source: 'Djinni', cat, fn: () => fetchDjinni(cat) });
    }
  }
  if (sources.Jobico?.enabled !== false) {
    for (const cat of sources.Jobico?.categories || []) {
      jobs.push({ source: 'Jobico', cat, fn: () => fetchJobico(cat) });
    }
  }
  if (sources.RobotaUa?.enabled !== false) {
    for (const cat of sources.RobotaUa?.categories || []) {
      jobs.push({ source: 'RobotaUa', cat, fn: () => fetchRobotaUa(cat) });
    }
  }
  // Happy Monday — публичный jobs-feed.json по slug категории
  if (sources.HappyMonday?.enabled !== false) {
    const hmPreferUpdated = sources.HappyMonday.prefer_updated_at !== false;
    for (const cat of sources.HappyMonday?.categories || []) {
      jobs.push({
        source: 'HappyMonday',
        cat,
        fn: () => fetchHappyMonday(cat, { preferUpdatedAt: hmPreferUpdated }),
      });
    }
  }
  // Work.ua: one Playwright session for all categories (cheaper than relaunch per slug)
  if (sources.WorkUa?.enabled !== false && (sources.WorkUa?.categories || []).length) {
    jobs.push({
      source: 'WorkUa',
      cat: (sources.WorkUa.categories || []).join(','),
      fn: () => fetchWorkUaCategories(sources.WorkUa.categories),
    });
  }
  // LinkedIn guest SERP — sortBy=DD + f_TPR по max_posted_age_days
  if (sources.LinkedIn?.enabled !== false && (sources.LinkedIn?.categories || []).length) {
    const liLocation =
      sources.LinkedIn.location ||
      config.linkedin_location ||
      process.env.LINKEDIN_LOCATION ||
      'Ukraine';
    const liMaxAge = Number(config.max_posted_age_days);
    jobs.push({
      source: 'LinkedIn',
      cat: (sources.LinkedIn.categories || []).join(','),
      fn: () =>
        fetchLinkedInKeywords(sources.LinkedIn.categories, {
          location: liLocation,
          maxPostedAgeDays: Number.isFinite(liMaxAge) ? liMaxAge : 7,
        }),
    });
  }
  // JustJoin.it — PL/EU remote-friendly IT board
  if (sources.JustJoin?.enabled !== false && (sources.JustJoin?.categories || []).length) {
    jobs.push({
      source: 'JustJoin',
      cat: (sources.JustJoin.categories || []).join(','),
      fn: () => fetchJustJoinCategories(sources.JustJoin.categories),
    });
  }
  // NoFluffJobs — salary-transparent PL board (needs system Chrome)
  if (sources.NoFluff?.enabled !== false && (sources.NoFluff?.categories || []).length) {
    jobs.push({
      source: 'NoFluff',
      cat: (sources.NoFluff.categories || []).join(','),
      fn: () => fetchNoFluffCategories(sources.NoFluff.categories),
    });
  }
  // Jooble aggregator — API key required (Cloudflare blocks HTML)
  if (sources.Jooble?.enabled !== false && (sources.Jooble?.categories || []).length) {
    // Подтянуть .env на случай CLI/diag без admin.mjs
    loadEnvFile();
    const joobleKey = String(process.env.JOOBLE_API_KEY || process.env.JOOBLE_KEY || '').trim();
    if (!joobleKey) {
      // Пустой ключ — настройка, не сбой цикла. Не кладём в errors, иначе watcher
      // каждые 5 минут рисует ✗, хотя остальные источники отработали.
      scanLog(
        'info',
        'источник выключен: в .env нет JOOBLE_API_KEY. Ключ: https://jooble.org/api/about',
        { source: 'Jooble' }
      );
    } else {
      // Несколько регионов (Europe + Ukraine): keyword × location
      const joobleLocs = asLocationList(
        sources.Jooble.location ||
          config.jooble_location ||
          process.env.JOOBLE_LOCATION ||
          'Ukraine'
      );
      if (!joobleLocs.length) joobleLocs.push('Ukraine');
      for (const loc of joobleLocs) {
        for (const cat of sources.Jooble.categories) {
          jobs.push({
            source: 'Jooble',
            // В логе видно и ключ, и регион (иначе Europe/Ukraine сливаются)
            cat: `${cat} · ${loc}`,
            fn: () => fetchJooble(cat, { location: loc }),
          });
        }
      }
    }
  }
  // We Work Remotely — RSS (без браузера)
  if (
    sources.WeWorkRemotely?.enabled !== false &&
    (sources.WeWorkRemotely?.categories || []).length
  ) {
    jobs.push({
      source: 'WeWorkRemotely',
      cat: (sources.WeWorkRemotely.categories || []).join(','),
      fn: () => fetchWeWorkRemotelyCategories(sources.WeWorkRemotely.categories),
    });
  }
  // Remote.co — Playwright (Akamai может отдать 403)
  if (sources.RemoteCo?.enabled !== false && (sources.RemoteCo?.categories || []).length) {
    jobs.push({
      source: 'RemoteCo',
      cat: (sources.RemoteCo.categories || []).join(','),
      fn: () => fetchRemoteCoCategories(sources.RemoteCo.categories),
    });
  }
  // Wellfound (AngelList) — Playwright role pages
  if (sources.Wellfound?.enabled !== false && (sources.Wellfound?.categories || []).length) {
    jobs.push({
      source: 'Wellfound',
      cat: (sources.Wellfound.categories || []).join(','),
      fn: () => fetchWellfoundCategories(sources.Wellfound.categories),
    });
  }

  // ALS: verbose + onHttp → тот же scanLog (терминал + UI callback)
  return runScanTrace(
    {
      verbose: verboseHttp,
      onHttp(block, evt) {
        const level =
          evt.error || (evt.status != null && Number(evt.status) >= 400)
            ? 'error'
            : 'http';
        scanLog(level, block, {
          source: evt.source,
          category: evt.category,
        });
      },
    },
    async () => {
      const enabledList = Object.entries(sources)
        .filter(([, s]) => s?.enabled !== false)
        .map(([k]) => k);
      scanLog(
        'info',
        `старт · источников ${enabledList.length} (${enabledList.join(', ') || 'нет'}) · задач ${jobs.length}` +
          (verboseHttp ? ' · HTTP-лог: полный' : ' · HTTP-лог: краткий')
      );

      // Мягкие ошибки (например Jooble без ключа) — тоже в терминал и лог
      for (const soft of [...errors]) {
        scanLog('error', soft.error || 'ошибка', {
          source: soft.source,
          category: soft.category,
        });
      }

      // Jooble 429 (daily limit): один раз в errors, остальные ключи/регионы пропускаем
      let joobleRateLimited = false;
      let joobleSkipped = 0;
      for (const job of jobs) {
        // После первого 429 не долбим API по каждому keyword×location (~20 ✗ в логе)
        if (job.source === 'Jooble' && joobleRateLimited) {
          joobleSkipped += 1;
          continue;
        }
        try {
          const items = await job.fn();
          if (job.source === 'LinkedIn' && items?._linkedinMeta) {
            linkedinMeta = items._linkedinMeta;
          }
          const n = Array.isArray(items) ? items.length : 0;
          rawCount += n;
          for (const item of items) {
            if (!offerOk(item)) continue;
            results.push(item);
          }
          scanLog('ok', `ok · ${n} raw`, { source: job.source, category: job.cat });
        } catch (err) {
          const message = err?.message || String(err);
          const at = new Date().toISOString();
          const isJoobleLimit =
            job.source === 'Jooble' &&
            (err?.code === 'JOOBLE_RATE_LIMIT' ||
              /429|Daily request limit/i.test(message));
          if (isJoobleLimit) {
            joobleRateLimited = true;
            // Одна запись вместо N ошибок на каждый ключ
            errors.push({
              source: 'Jooble',
              category: job.cat,
              error:
                'Daily request limit (429) — Jooble пропущен до завтра. Остальные ключи не запрашиваем.',
              at,
              soft: true,
              code: 'JOOBLE_RATE_LIMIT',
            });
            scanLog(
              'error',
              'Daily request limit (429) — дальнейшие запросы Jooble в этом скане пропущены',
              { source: 'Jooble', category: job.cat }
            );
            continue;
          }
          errors.push({
            source: job.source,
            category: job.cat,
            error: message,
            at,
          });
          scanLog('error', message, { source: job.source, category: job.cat });
        }
      }
      if (joobleSkipped > 0) {
        scanLog(
          'info',
          `Jooble: пропущено ${joobleSkipped} задач из‑за дневного лимита API`,
          { source: 'Jooble' }
        );
      }

      // Dedupe by URL within this scan
      const seen = new Set();
      const unique = [];
      for (const r of results) {
        if (seen.has(r.url)) continue;
        seen.add(r.url);
        unique.push(r);
      }

      // Только свежие по дате публикации (postedAt). Старые RSS/листинги не попадают в pipeline.
      const maxAge = Number(config.max_posted_age_days);
      const allowUndated = config.allow_undated_offers !== false;
      let ageDropped = 0;
      let fresh = unique;
      if (Number.isFinite(maxAge) && maxAge >= 0) {
        fresh = [];
        for (const o of unique) {
          if (isPostedWithinDays(o.postedAt, maxAge, { allowUndated })) {
            fresh.push(o);
          } else {
            ageDropped += 1;
          }
        }
      }

      // Свежие сверху (новые даты публикации первыми)
      fresh = sortOffersNewestFirst(fresh);

      scanLog(
        'info',
        `готово · raw ${rawCount} → filter ${fresh.length}` +
          (ageDropped ? ` · age-drop ${ageDropped}` : '') +
          (errors.length ? ` · ошибок ${errors.length}` : '')
      );

      return {
        offers: fresh,
        rawCount,
        filteredCount: fresh.length,
        ageDropped,
        maxPostedAgeDays: Number.isFinite(maxAge) ? maxAge : null,
        verboseHttpLog: verboseHttp,
        errors,
        logs,
        linkedinMeta,
        linkedinAuthed: isLinkedInAuthed(),
        configPath: CONFIG_PATH,
      };
    }
  );
}

export {
  loadConfig,
  CONFIG_PATH,
  isLinkedInAuthed,
  isPortalAuthed,
  getPortalAuthStatus,
};
