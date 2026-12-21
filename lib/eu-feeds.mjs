/**
 * EU / aggregator job feeds for scan:ua:
 *   JustJoin.it — Playwright HTML (category slugs: php, python, javascript, data, ai)
 *   NoFluffJobs — Playwright + system Chrome (CloudFront блокирует headless)
 *   Jooble     — официальный JSON API (JOOBLE_API_KEY); сайт за Cloudflare Turnstile
 */
import {
  toDateISO,
  postedAtFromJustJoinCard,
  sortOffersNewestFirst,
} from './date-utils.mjs';
import { launchChromium } from './playwright-launch.mjs';
import { tracedFetch, tracedGoto, traceHttp } from './scan-trace.mjs';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const FEED_SUMMARY_LENGTH = 1500;
const FEED_BODY_LENGTH = 6000;

/** JustJoin category slug → URL path (ai → ai/ml на сайте). */
const JUSTJOIN_SLUGS = {
  php: 'php',
  javascript: 'javascript',
  python: 'python',
  data: 'data',
  ai: 'ai',
  'ai/ml': 'ai',
  analytics: 'analytics',
  devops: 'devops',
  laravel: 'php',
  java: 'java',
};

/**
 * NoFluff API category (POST criteriaSearch.category).
 * Пути /pl/{slug} совпадают; artificial-intelligence → artificialIntelligence тоже ок.
 */
const NOFLUFF_API_CATEGORIES = {
  php: 'php',
  python: 'python',
  javascript: 'javascript',
  java: 'java',
  data: 'data',
  'artificial-intelligence': 'artificialIntelligence',
  artificialintelligence: 'artificialIntelligence',
  ai: 'artificialIntelligence',
  'machine-learning': 'artificialIntelligence',
  ml: 'artificialIntelligence',
  laravel: 'php',
  // DevOps-категория NoFluff (как на justjoin.it/devops)
  devops: 'devops',
};

const NOFLUFF_SEARCH_API =
  'https://nofluffjobs.com/api/search/posting?withSalaryMatch=true&pageTo=1&pageSize=50&salaryCurrency=original&salaryPeriod=original&region=pl&language=pl-PL';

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
  return b;
}

/**
 * JustJoin UI: Sort by → Publication date (иначе Default = relevance / Super offers = старые).
 */
async function selectJustJoinNewestSort(page) {
  try {
    const sortBtn = page.locator('button', { hasText: /Sort by/i }).first();
    if (!(await sortBtn.count())) return false;
    await sortBtn.click({ timeout: 4000 });
    await page.waitForTimeout(400);
    // Пункт меню «Publication date» (не путать с фильтром в сайдбаре)
    const opt = page
      .locator('[role="option"], [role="menuitem"], li, button')
      .filter({ hasText: /^Publication date$/i })
      .first();
    if (await opt.count()) {
      await opt.click({ timeout: 4000 });
      await page.waitForTimeout(1800);
      return true;
    }
    // Fallback: любой видимый текст Publication date после открытия меню
    await page.getByText('Publication date', { exact: true }).last().click({ timeout: 3000 });
    await page.waitForTimeout(1800);
    return true;
  } catch {
    return false;
  }
}

/**
 * JustJoin.it — один браузер на все категории.
 * Сортировка Publication date + оценка postedAt из «New» / «Nd left»
 * (Default sort тянет продвигаемые старые объявления).
 * @param {string[]} categories
 */
export async function fetchJustJoinCategories(categories) {
  const browser = await launchChromium();
  const context = await browser.newContext({ userAgent: BROWSER_UA, locale: 'en-US' });
  const page = await context.newPage();
  const all = [];
  const slugErrors = [];
  try {
    for (const raw of categories || []) {
      const key = String(raw || '')
        .trim()
        .toLowerCase();
      if (!key) continue;
      const slug = JUSTJOIN_SLUGS[key] || key.replace(/[^a-z0-9+/_-]+/gi, '');
      const listUrl = `https://justjoin.it/job-offers/all-locations/${slug}`;
      const meta = { source: 'JustJoin', category: key, deferResLog: true };
      const nav = await tracedGoto(
        page,
        listUrl,
        { waitUntil: 'domcontentloaded', timeout: 45000 },
        meta
      );
      if (!nav.resp || nav.status >= 400) {
        nav.finish({ error: `HTTP ${nav.status || 'none'}`, count: 0 });
        slugErrors.push(`${slug}:HTTP ${nav.status || 'none'}`);
        continue;
      }
      await page.waitForTimeout(1800);
      await selectJustJoinNewestSort(page);
      // Подскролл — JustJoin подгружает карточки лениво; без скролла мало офферов.
      await page.evaluate(async () => {
        for (let i = 0; i < 8; i++) {
          window.scrollBy(0, 1000);
          await new Promise((r) => setTimeout(r, 350));
        }
      });
      await page.waitForTimeout(600);

      const items = await page.evaluate(
        ({ cat }) => {
          const seen = new Set();
          const out = [];
          for (const a of document.querySelectorAll('a[href*="/job-offer/"]')) {
            const href = (a.href || '').split('?')[0];
            if (!href.includes('/job-offer/') || seen.has(href)) continue;
            // Title только из ссылки с видимым текстом (дубликаты-иконки без текста пропускаем)
            let title = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim();
            if (!title || title.length < 3) continue;
            seen.add(href);

            // Карточка: ближайший контейнер ограниченной высоты (не весь листинг)
            let card = a.parentElement;
            for (let i = 0; i < 6 && card; i++) {
              const t = (card.innerText || '').trim();
              // типичная карточка JJ ~ 80–600 символов; если больше — слишком высоко в DOM
              if (t.length >= 40 && t.length <= 900) break;
              card = card.parentElement;
            }
            if (!card) card = a;

            const lines = (card.innerText || '')
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean);
            const company =
              lines.find(
                (l) =>
                  l !== title &&
                  l.length > 1 &&
                  l.length < 70 &&
                  !/PLN|USD|EUR|B2B|Hybrid|Remote|Full-time|Super offer|\d+\s*d(?:ays?)?\s*left|\bNew\b|until\s+\d/i.test(
                    l
                  )
              ) || '';
            let cardText = lines.filter((l) => l !== title).join(' ').replace(/\s+/g, ' ').trim();
            // Skills из URL slug (laravel, php, genai…) — помогают body_filter
            const slugBits = href
              .split('/job-offer/')[1]
              ?.split('-')
              .filter((w) => w.length > 2 && !/^[a-f0-9]{6,}$/i.test(w))
              .slice(-8)
              .join(' ');
            const body = [cardText, slugBits].filter(Boolean).join(' ').slice(0, 2000);
            const isNew = /\bNew\b/i.test(cardText);
            // Сайт: «18 day left» / «18d left» / «18 days left»
            const leftM = cardText.match(/(\d+)\s*d(?:ays?)?\s*left/i);
            out.push({
              url: href,
              title,
              company,
              location: /Remote|Hybrid|Warszawa|Krakow|Wroclaw|Poznan/i.test(cardText)
                ? (cardText.match(/Remote|Hybrid|Warszawa|Krakow|Wroclaw|Poznan/i) || [''])[0]
                : '',
              source: 'JustJoin',
              category: cat,
              summary: body.slice(0, FEED_SUMMARY_LENGTH),
              body,
              cardText,
              isNew,
              daysLeft: leftM ? Number(leftM[1]) : null,
            });
          }
          return out;
        },
        { cat: raw }
      );

      const mapped = items
        .map((it) => {
          const postedAt = postedAtFromJustJoinCard(it.cardText || it.body || '');
          return {
            url: it.url,
            title: it.title,
            company: it.company,
            location: it.location,
            source: 'JustJoin',
            category: it.category,
            postedAt,
            isNew: !!it.isNew,
            daysLeft: it.daysLeft,
            body: bodyWithoutTitle(it.body, it.title).slice(0, FEED_BODY_LENGTH),
            summary: (it.summary || '').slice(0, FEED_SUMMARY_LENGTH),
          };
        })
        // Без даты JJ раньше проходил allow_undated и в UI выглядел «новым» по scannedAt
        .filter((it) => it.postedAt || it.isNew);

      // Newest first: New → свежий postedAt → больше daysLeft
      mapped.sort((a, b) => {
        if (!!a.isNew !== !!b.isNew) return a.isNew ? -1 : 1;
        const pa = a.postedAt || '';
        const pb = b.postedAt || '';
        if (pa && pb && pa !== pb) return pa < pb ? 1 : -1;
        if (pa && !pb) return -1;
        if (!pa && pb) return 1;
        const la = a.daysLeft;
        const lb = b.daysLeft;
        if (la != null && lb != null && la !== lb) return lb - la;
        return 0;
      });
      all.push(...mapped);
      nav.finish({ count: mapped.length });
    }
    if (!all.length && slugErrors.length) {
      throw new Error(`JustJoin: нет вакансий (${slugErrors.join('; ')})`);
    }
  } finally {
    await browser.close();
  }
  return all;
}

/**
 * URL вакансии NoFluff: предпочитаем Remote-slug из location.places.
 * @param {object} p — элемент postings[] из API
 */
function noFluffOfferUrl(p) {
  const places = p?.location?.places || [];
  const remote = places.find(
    (x) =>
      /remote|zdalnie/i.test(String(x.city || '')) ||
      /-remote$/i.test(String(x.url || ''))
  );
  const slug = remote?.url || p?.url || places[0]?.url || p?.id || '';
  if (!slug) return '';
  return `https://nofluffjobs.com/pl/job/${String(slug).replace(/^\/+/, '').toLowerCase()}`;
}

/**
 * NoFluffJobs — system Chrome (CloudFront) + официальный search API.
 * Берём posted/renewed (ms) → postedAt; сортируем newest-first; дедуп title|company
 * (API размножает одну вакансию по провинциям PL).
 * @param {string[]} categories
 */
export async function fetchNoFluffCategories(categories) {
  // channel:chrome обязателен — headless shell режется CloudFront
  const browser = await launchChromium({ channel: 'chrome' });
  const context = await browser.newContext({
    userAgent: BROWSER_UA,
    locale: 'pl-PL',
  });
  const page = await context.newPage();
  const all = [];
  const slugErrors = [];
  try {
    // Прогрев сессии / cookies — иначе API 403/401
    const warmNav = await tracedGoto(
      page,
      'https://nofluffjobs.com/pl/python',
      { waitUntil: 'domcontentloaded', timeout: 45000 },
      { source: 'NoFluff', category: 'warmup' }
    );
    await page.waitForTimeout(2000);
    const warmTitle = await page.title();
    if (
      warmNav.status >= 400 ||
      /ERROR|could not be satisfied|Just a moment/i.test(warmTitle)
    ) {
      throw new Error(`NoFluff: CloudFront/блок (${warmNav.status || warmTitle.slice(0, 40)})`);
    }

    for (const raw of categories || []) {
      const key = String(raw || '')
        .trim()
        .toLowerCase();
      if (!key) continue;
      const apiCat =
        NOFLUFF_API_CATEGORIES[key] ||
        key.replace(/[^a-z0-9-]+/gi, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());

      // Browser-context POST (cookies) — трейс вручную (не node fetch).
      // pageTo=1..NOFLUFF_MAX_PAGES: раньше только первая страница (50).
      const apiUrl = NOFLUFF_SEARCH_API;
      const NOFLUFF_MAX_PAGES = 3;
      const NOFLUFF_PAGE_SIZE = 50;
      const allPostings = [];
      let pageFail = null;
      for (let pageTo = 1; pageTo <= NOFLUFF_MAX_PAGES; pageTo++) {
        const reqBody = JSON.stringify({
          criteriaSearch: { category: [apiCat] },
          pageTo,
          pageSize: NOFLUFF_PAGE_SIZE,
        });
        const t0 = Date.now();
        traceHttp({
          phase: 'req',
          method: 'POST',
          url: apiUrl,
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: reqBody,
          source: 'NoFluff',
          category: key,
          note: `via page.evaluate · pageTo=${pageTo}`,
        });
        const payload = await page.evaluate(
          async ({ apiUrl: u, body }) => {
            try {
              const res = await fetch(u, {
                method: 'POST',
                headers: {
                  Accept: 'application/json',
                  'Content-Type': 'application/json',
                },
                credentials: 'include',
                body,
              });
              const text = await res.text();
              let json = null;
              try {
                json = JSON.parse(text);
              } catch {
                /* ignore */
              }
              return {
                status: res.status,
                text: text.slice(0, 8000),
                postings: Array.isArray(json?.postings) ? json.postings : [],
                totalCount: json?.totalCount ?? null,
                error: res.ok ? null : `HTTP ${res.status}`,
              };
            } catch (e) {
              return { status: 0, postings: [], text: '', error: String(e?.message || e) };
            }
          },
          { apiUrl, body: reqBody }
        );

        if (payload.error || payload.status >= 400) {
          traceHttp({
            phase: 'res',
            method: 'POST',
            url: apiUrl,
            status: payload.status,
            ms: Date.now() - t0,
            body: payload.text,
            error: payload.error || `HTTP ${payload.status}`,
            count: 0,
            source: 'NoFluff',
            category: key,
          });
          if (pageTo === 1) pageFail = payload.error || 'HTTP ' + payload.status;
          break;
        }

        const batch = payload.postings || [];
        allPostings.push(...batch);
        traceHttp({
          phase: 'res',
          method: 'POST',
          url: apiUrl,
          status: payload.status,
          ms: Date.now() - t0,
          body: payload.text,
          count: batch.length,
          source: 'NoFluff',
          category: key,
          note: `pageTo=${pageTo} total≈${payload.totalCount ?? '?'}`,
        });
        if (!batch.length || batch.length < NOFLUFF_PAGE_SIZE) break;
        await page.waitForTimeout(500);
      }

      if (pageFail && !allPostings.length) {
        slugErrors.push(`${apiCat}:${pageFail}`);
        await page.waitForTimeout(800);
        continue;
      }

      // Дедуп: одна роль × N провинций → одна карточка (Remote предпочтительнее)
      const byKey = new Map();
      for (const p of allPostings) {
        const title = String(p.title || '').trim();
        const company = String(p.name || '').trim();
        if (!title) continue;
        const dedupeKey = `${title.toLowerCase()}|${company.toLowerCase()}`;
        const ts = Number(p.renewed || p.posted || 0) || 0;
        const url = noFluffOfferUrl(p);
        if (!url) continue;
        const prev = byKey.get(dedupeKey);
        const isRemote = /\/job\/[^/]*remote/i.test(url) || !!p.fullyRemote;
        // Оставляем более свежий renewed; при равном — Remote URL
        if (
          !prev ||
          ts > prev._ts ||
          (ts === prev._ts && isRemote && !prev._remote)
        ) {
          const tech = Array.isArray(p.technology)
            ? p.technology.join(' ')
            : String(p.technology || '');
          const body = [tech, p.category, p.seniority, company].filter(Boolean).join(' ');
          byKey.set(dedupeKey, {
            url,
            title,
            company,
            location: p.fullyRemote
              ? 'Remote'
              : p.location?.places?.find((x) => x.city && !x.provinceOnly)?.city || '',
            source: 'NoFluff',
            category: raw,
            postedAt: toDateISO(p.renewed || p.posted),
            // «истина» публикации — для отладки/сортировки
            _postedAtOriginal: toDateISO(p.posted),
            _ts: ts,
            _remote: isRemote,
            body,
            summary: body.slice(0, FEED_SUMMARY_LENGTH),
          });
        }
      }

      const mapped = [...byKey.values()].map((it) => ({
        url: it.url,
        title: it.title,
        company: it.company,
        location: it.location,
        source: it.source,
        category: it.category,
        postedAt: it.postedAt,
        body: bodyWithoutTitle(it.body, it.title).slice(0, FEED_BODY_LENGTH),
        summary: (it.summary || '').slice(0, FEED_SUMMARY_LENGTH),
      }));

      const sorted = sortOffersNewestFirst(mapped);
      all.push(...sorted);
      // Итог по категории уже залогирован постранично выше; короткая пауза перед следующей.
      await page.waitForTimeout(900);
    }
    if (!all.length && slugErrors.length) {
      throw new Error(`NoFluff: нет вакансий (${slugErrors.join('; ')})`);
    }
  } finally {
    await browser.close();
  }
  return all;
}

/**
 * Jooble — POST https://jooble.org/api/{JOOBLE_API_KEY}
 * Ключ: https://jooble.org/api/about  → .env JOOBLE_API_KEY=...
 * @param {string} keyword
 * @param {object} [opts]
 */
export async function fetchJooble(keyword, opts = {}) {
  // На случай прямого вызова без scanUaFeeds
  try {
    const { loadEnvFile } = await import('./openrouter.mjs');
    loadEnvFile();
  } catch {
    /* optional */
  }
  const key = String(process.env.JOOBLE_API_KEY || process.env.JOOBLE_KEY || '').trim();
  if (!key) {
    throw new Error(
      'Jooble: JOOBLE_API_KEY в .env пустой. Ключ: https://jooble.org/api/about → JOOBLE_API_KEY=... (HTML закрыт Cloudflare).'
    );
  }
  const location = opts.location || process.env.JOOBLE_LOCATION || 'Ukraine';
  // 1 страница ≈ 20 вак. Раньше default=3 — при keyword×location×watcher лимит 429 за день.
  const maxPages = Math.max(1, Number(opts.maxPages) || 1);
  const url = `https://jooble.org/api/${encodeURIComponent(key)}`;
  const seen = new Set();
  const all = [];

  const mapJob = (v) => {
    const title = (v.title || v.name || '').trim();
    const desc = String(v.snippet || v.description || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const jobUrl = (v.link || v.url || '').split('&utm_')[0];
    // API отдаёт updated / pubDate / date — берём первую валидную
    const postedAt = toDateISO(v.updated || v.pubDate || v.date || v.posted || '');
    return {
      url: jobUrl,
      title,
      company: v.company || v.companyName || '',
      location: v.location || location,
      source: 'Jooble',
      category: keyword,
      postedAt,
      summary: desc.slice(0, FEED_SUMMARY_LENGTH),
      body: bodyWithoutTitle(desc, title).slice(0, FEED_BODY_LENGTH),
    };
  };

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const body = JSON.stringify({
      keywords: String(keyword || '').trim(),
      location,
      page: String(opts.page || pageNum),
    });
    // Если явно передали opts.page — одна страница (обратная совместимость)
    const meta = {
      source: 'Jooble',
      category: keyword,
      deferResLog: true,
      note: `page ${pageNum}/${maxPages}`,
    };
    const tr = await tracedFetch(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': BROWSER_UA,
        },
        body,
      },
      meta
    );
    if (!tr.ok) {
      if (pageNum === 1) {
        // 429 Daily limit — помечаем, чтобы скан остановил остальные Jooble-задачи
        const err = new Error(`Jooble HTTP ${tr.status}: ${tr.text.slice(0, 180)}`);
        if (tr.status === 429 || /Daily request limit/i.test(tr.text || '')) {
          err.code = 'JOOBLE_RATE_LIMIT';
          err.soft = true;
        }
        throw err;
      }
      tr.finish({ error: `HTTP ${tr.status}`, count: 0 });
      break;
    }
    const payload = tr.json();
    const jobs = payload.jobs || payload.elements || [];
    let added = 0;
    for (const v of jobs) {
      const mapped = mapJob(v);
      if (!mapped.url || !mapped.title || seen.has(mapped.url)) continue;
      seen.add(mapped.url);
      all.push(mapped);
      added += 1;
    }
    tr.finish({ count: added });
    if (opts.page) break; // явный single-page режим
    if (!jobs.length || added === 0) break;
  }
  // Newest first — как JustJoin/NoFluff (relevance API часто мешает старое)
  return sortOffersNewestFirst(all);
}
