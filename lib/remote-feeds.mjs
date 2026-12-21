/**
 * Remote / startup job boards for UA scanner:
 *   WeWorkRemotely → RSS  https://weworkremotely.com/categories/{slug}.rss
 *   RemoteCo       → Playwright HTML (Akamai часто 403 на raw fetch)
 *   Wellfound      → Playwright HTML https://wellfound.com/role/r/{slug}
 *
 * LinkedIn уже в linkedin-feeds.mjs — здесь не дублируем.
 */
import { XMLParser } from 'fast-xml-parser';
import { toDateISO, sortOffersNewestFirst } from './date-utils.mjs';
import { launchChromium } from './playwright-launch.mjs';
import { tracedFetch, tracedGoto } from './scan-trace.mjs';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const FEED_SUMMARY_LENGTH = 1500;
const FEED_BODY_LENGTH = 6000;

const xmlParser = new XMLParser({
  ignoreAttributes: true,
  isArray: (name) => name === 'item' || name === 'category',
  processEntities: true,
});

/** Ключевые слова Admin → slug RSS We Work Remotely. */
const WWR_SLUGS = {
  programming: 'remote-programming-jobs',
  'full-stack': 'remote-full-stack-programming-jobs',
  fullstack: 'remote-full-stack-programming-jobs',
  'front-end': 'remote-front-end-programming-jobs',
  frontend: 'remote-front-end-programming-jobs',
  'back-end': 'remote-back-end-programming-jobs',
  backend: 'remote-back-end-programming-jobs',
  devops: 'remote-devops-sysadmin-jobs',
  sysadmin: 'remote-devops-sysadmin-jobs',
  design: 'remote-design-jobs',
  product: 'remote-product-jobs',
  sales: 'remote-sales-and-marketing',
  marketing: 'remote-sales-and-marketing',
  'customer-support': 'remote-customer-support-jobs',
  support: 'remote-customer-support-jobs',
  all: 'remote-jobs', // → /remote-jobs.rss (не categories/)
};

/** Remote.co category path segment. */
const REMOTECO_SLUGS = {
  developer: 'developer',
  programming: 'developer',
  php: 'developer',
  python: 'developer',
  devops: 'developer',
  ai: 'developer',
  'software-development': 'software-development',
  'customer-service': 'customer-service',
  support: 'customer-service',
  design: 'design',
  marketing: 'marketing',
  sales: 'sales',
  'project-manager': 'project-manager',
  qa: 'qa',
};

/** Wellfound role slug under /role/r/{slug} (remote filter). */
const WELLFOUND_SLUGS = {
  'software-engineer': 'software-engineer',
  backend: 'backend-engineer',
  'backend-engineer': 'backend-engineer',
  frontend: 'frontend-engineer',
  'frontend-engineer': 'frontend-engineer',
  devops: 'devops-engineer',
  'devops-engineer': 'devops-engineer',
  'data-engineer': 'data-engineer',
  'data-scientist': 'data-scientist',
  'machine-learning': 'machine-learning-engineer',
  'ml-engineer': 'machine-learning-engineer',
  'ai-engineer': 'ai-engineer',
  php: 'php-developer',
  python: 'python-developer',
  support: 'customer-support',
  'customer-support': 'customer-support',
};

function stripHtml(html) {
  return String(html ?? '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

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

function normalizeLink(link, base) {
  try {
    const url = new URL(link, base);
    url.hash = '';
    return url.toString().replace(/\?$/, '');
  } catch {
    return link;
  }
}

/** Title WWR часто «Company: Role». */
function splitWwrTitle(raw) {
  const t = String(raw || '').trim();
  const m = t.match(/^([^:]+):\s*(.+)$/);
  if (m) return { company: m[1].trim(), title: m[2].trim() };
  return { company: '', title: t };
}

/**
 * We Work Remotely — официальный RSS по категориям.
 * @param {string[]} categories — slug или alias (devops, programming…)
 */
export async function fetchWeWorkRemotelyCategories(categories) {
  const all = [];
  const errors = [];
  for (const raw of categories || []) {
    const key = String(raw || '')
      .trim()
      .toLowerCase();
    if (!key) continue;
    const slug =
      WWR_SLUGS[key] ||
      (key.startsWith('remote-') ? key : `remote-${key.replace(/\s+/g, '-')}-jobs`);
    const url =
      slug === 'remote-jobs'
        ? 'https://weworkremotely.com/remote-jobs.rss'
        : `https://weworkremotely.com/categories/${encodeURIComponent(slug)}.rss`;
    const meta = { source: 'WeWorkRemotely', category: key, deferResLog: true };
    try {
      const tr = await tracedFetch(
        url,
        {
          headers: {
            'User-Agent': 'NaymiAI-RemoteFeeds/1.0',
            Accept: 'application/rss+xml, application/xml, text/xml, */*',
          },
          redirect: 'follow',
        },
        meta
      );
      if (!tr.ok) {
        tr.finish({ error: `HTTP ${tr.status}` });
        errors.push(`${key}:HTTP ${tr.status}`);
        continue;
      }
      let doc;
      try {
        doc = xmlParser.parse(tr.text);
      } catch (e) {
        tr.finish({ error: e.message });
        errors.push(`${key}:parse`);
        continue;
      }
      const items = doc?.rss?.channel?.item || [];
      const mapped = items.map((item) => {
        const link = normalizeLink(String(item.link || ''), 'https://weworkremotely.com');
        const rawTitle = String(item.title || '').trim();
        const { company, title } = splitWwrTitle(rawTitle);
        const desc = stripHtml(item.description);
        const region = String(item.region || item.category || '').trim();
        return {
          url: link,
          title: title || rawTitle,
          company: company || String(item.company || '').trim(),
          location: region || 'Remote',
          source: 'WeWorkRemotely',
          category: key,
          postedAt: toDateISO(item.pubDate),
          summary: desc.slice(0, FEED_SUMMARY_LENGTH),
          body: bodyWithoutTitle(desc, title || rawTitle).slice(0, FEED_BODY_LENGTH),
        };
      });
      tr.finish({ count: mapped.length });
      all.push(...mapped);
    } catch (e) {
      errors.push(`${key}:${e.message || e}`);
    }
  }
  if (!all.length && errors.length) {
    throw new Error(`WeWorkRemotely: ${errors.join('; ')}`);
  }
  return sortOffersNewestFirst(all);
}

/**
 * Remote.co — HTML-листинг (Akamai часто режет headless/datacenter).
 * Приоритет сессии: data/auth/RemoteCo-storage.json (Settings → Войти в браузере)
 * → иначе гостевой Chrome. При 403 — понятная ошибка.
 */
export async function fetchRemoteCoCategories(categories) {
  const { resolvePlaywrightAuth } = await import('./browser-login.mjs');
  const auth = resolvePlaywrightAuth('RemoteCo');
  const browser = await launchChromium({ channel: 'chrome' });
  const contextOpts = {
    userAgent: BROWSER_UA,
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
  };
  // Подставляем cookies/localStorage из headed-логина в профиле Oleg
  if (auth.storageState) contextOpts.storageState = auth.storageState;
  const context = await browser.newContext(contextOpts);
  const page = await context.newPage();
  const all = [];
  const slugErrors = [];
  try {
    for (const raw of categories || []) {
      const key = String(raw || '')
        .trim()
        .toLowerCase();
      if (!key) continue;
      const slug = REMOTECO_SLUGS[key] || key.replace(/[^a-z0-9-]+/gi, '-');
      const listUrl = `https://remote.co/remote-jobs/${encodeURIComponent(slug)}/`;
      const meta = { source: 'RemoteCo', category: key, deferResLog: true };
      const nav = await tracedGoto(
        page,
        listUrl,
        { waitUntil: 'domcontentloaded', timeout: 45000 },
        meta
      );
      const title = await page.title().catch(() => '');
      if (!nav.resp || nav.status >= 400 || /access denied/i.test(title)) {
        nav.finish({
          error: `HTTP ${nav.status || 'none'} / ${title.slice(0, 40)}`,
          count: 0,
        });
        slugErrors.push(
          `${slug}:blocked(${nav.status || title.slice(0, 20)}). Remote.co часто режет ботов (Akamai).`
        );
        continue;
      }
      await page.waitForTimeout(2000);
      // Подскролл — Remote.co тоже рендерит карточки лениво.
      await page.evaluate(async () => {
        for (let i = 0; i < 8; i++) {
          window.scrollBy(0, 1000);
          await new Promise((r) => setTimeout(r, 300));
        }
      });
      const items = await page.evaluate(({ cat }) => {
        const seen = new Set();
        const out = [];
        for (const a of document.querySelectorAll('a[href*="/remote-jobs/"]')) {
          const href = (a.href || '').split('?')[0];
          // Карточки вакансий, не категории
          if (!/\/remote-jobs\/[^/]+\/[^/]+\/?$/i.test(href) && !/\/job\//i.test(href)) {
            // remote.co: /remote-jobs/developer/job-title-slug/
            if (!/\/remote-jobs\/[^/]+\/.+/i.test(href.replace(/\/$/, ''))) continue;
          }
          if (seen.has(href)) continue;
          let title = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim();
          if (!title || title.length < 3 || /^(read more|view|apply)$/i.test(title)) continue;
          seen.add(href);
          let card = a.parentElement;
          for (let i = 0; i < 6 && card; i++) {
            const t = (card.innerText || '').trim();
            if (t.length >= 40 && t.length <= 900) break;
            card = card.parentElement;
          }
          const cardText = (card?.innerText || title).replace(/\s+/g, ' ').trim();
          const lines = cardText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
          const company =
            lines.find(
              (l) =>
                l !== title &&
                l.length > 1 &&
                l.length < 60 &&
                !/remote|full.?time|part.?time|\$|€|£/i.test(l)
            ) || '';
          out.push({
            url: href,
            title,
            company,
            body: cardText.slice(0, 2000),
            category: cat,
          });
        }
        return out;
      }, { cat: raw });

      const mapped = items.map((it) => ({
        url: it.url,
        title: it.title,
        company: it.company,
        location: 'Remote',
        source: 'RemoteCo',
        category: it.category,
        postedAt: '',
        summary: bodyWithoutTitle(it.body, it.title).slice(0, FEED_SUMMARY_LENGTH),
        body: bodyWithoutTitle(it.body, it.title).slice(0, FEED_BODY_LENGTH),
      }));
      nav.finish({ count: mapped.length });
      all.push(...mapped);
    }
  } finally {
    await context.close().catch(() => null);
    await browser.close().catch(() => null);
  }
  if (!all.length && slugErrors.length) {
    throw new Error(`RemoteCo: ${slugErrors.join('; ')}`);
  }
  return sortOffersNewestFirst(all);
}

/**
 * Wellfound (ex-AngelList) — Playwright по role pages.
 * URL: https://wellfound.com/role/r/{slug} (remote)
 */
export async function fetchWellfoundCategories(categories) {
  const browser = await launchChromium({ channel: 'chrome' });
  const context = await browser.newContext({
    userAgent: BROWSER_UA,
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  const all = [];
  const slugErrors = [];
  try {
    for (const raw of categories || []) {
      const key = String(raw || '')
        .trim()
        .toLowerCase();
      if (!key) continue;
      const slug =
        WELLFOUND_SLUGS[key] ||
        key
          .replace(/\s+/g, '-')
          .replace(/[^a-z0-9-]+/gi, '');
      const listUrl = `https://wellfound.com/role/r/${encodeURIComponent(slug)}`;
      const meta = { source: 'Wellfound', category: key, deferResLog: true };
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
      await page.waitForTimeout(2500);
      // Подскролл — Wellfound подгружает ленту лениво; 4 шага мало → 12.
      await page.evaluate(async () => {
        for (let i = 0; i < 12; i++) {
          window.scrollBy(0, 1000);
          await new Promise((r) => setTimeout(r, 350));
        }
      });

      const items = await page.evaluate(({ cat }) => {
        const seen = new Set();
        const out = [];
        for (const a of document.querySelectorAll('a[href*="/jobs/"]')) {
          const href = (a.href || '').split('?')[0];
          if (!/\/jobs\/\d+/.test(href) || seen.has(href)) continue;
          let title = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim();
          if (!title || title.length < 3) continue;
          seen.add(href);
          let card = a.parentElement;
          for (let i = 0; i < 8 && card; i++) {
            const t = (card.innerText || '').trim();
            if (t.length >= 40 && t.length <= 900) break;
            card = card.parentElement;
          }
          const cardText = (card?.innerText || title).replace(/\s+/g, ' ').trim();
          const lines = cardText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
          // Компания часто рядом; эвристика — строка без зарплаты/remote
          const company =
            lines.find(
              (l) =>
                l !== title &&
                l.length > 1 &&
                l.length < 70 &&
                !/\$|€|£|k\b|remote|full-time|part-time|years of exp|equity/i.test(l)
            ) || '';
          out.push({
            url: href,
            title,
            company,
            body: cardText.slice(0, 2000),
            category: cat,
          });
        }
        return out;
      }, { cat: raw });

      const mapped = items.map((it) => ({
        url: it.url,
        title: it.title,
        company: it.company,
        location: 'Remote',
        source: 'Wellfound',
        category: it.category,
        postedAt: '',
        summary: bodyWithoutTitle(it.body, it.title).slice(0, FEED_SUMMARY_LENGTH),
        body: bodyWithoutTitle(it.body, it.title).slice(0, FEED_BODY_LENGTH),
      }));
      nav.finish({ count: mapped.length });
      all.push(...mapped);
    }
  } finally {
    await context.close().catch(() => null);
    await browser.close().catch(() => null);
  }
  if (!all.length && slugErrors.length) {
    throw new Error(`Wellfound: ${slugErrors.join('; ')}`);
  }
  return sortOffersNewestFirst(all);
}
