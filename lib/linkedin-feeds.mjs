/**
 * LinkedIn job search via Playwright.
 *
 * Auth (not guest):
 *   Put session cookie `li_at` into .env as LINKEDIN_LI_AT.
 *   How to get it:
 *     1. Log in to linkedin.com in Chrome
 *     2. F12 → Application → Cookies → https://www.linkedin.com
 *     3. Copy value of cookie named `li_at`
 *     4. Paste into .env: LINKEDIN_LI_AT=AQED...
 *   Cookie expires periodically — refresh when scans return auth walls / 0 bodies.
 *
 * Without li_at we still try guest SERP, but descriptions are almost empty.
 * With li_at we open each job page and pull the description for body_filter.
 */
import { toDateISO, sortOffersNewestFirst } from './date-utils.mjs';
import {
  getPlaywrightCookies,
  isPortalAuthed,
  reloadPortalEnv,
} from './portal-auth.mjs';
import { hasBrowserSession, resolvePlaywrightAuth } from './browser-login.mjs';
import { tracedGoto } from './scan-trace.mjs';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

/** Max job detail pages to open per scan (body enrichment). */
const MAX_DETAIL_PAGES = Number(process.env.LINKEDIN_MAX_DETAILS || 40);

/** True when LinkedIn has browser storageState or pasted cookie. */
export function isLinkedInAuthed() {
  return hasBrowserSession('LinkedIn') || isPortalAuthed('LinkedIn');
}

/** Extract jobs from schema.org ItemList JSON-LD. */
export function parseLinkedInJsonLd(html) {
  const jobs = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let json;
    try {
      json = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const lists = Array.isArray(json) ? json : [json];
    for (const node of lists) {
      if (node?.['@type'] !== 'ItemList' || !Array.isArray(node.itemListElement)) continue;
      for (const item of node.itemListElement) {
        const url = item.url || item.item?.url || '';
        const id = String(url).match(/(\d{8,})(?:\?|$)/)?.[1];
        if (!url || !id) continue;
        const desc = (item.description || item.item?.description || '').trim();
        jobs.push({
          url: String(url).split('?')[0],
          title: (item.name || item.item?.name || '').trim(),
          company: (
            item.disambiguatingDescription ||
            item.item?.disambiguatingDescription ||
            ''
          ).trim(),
          location: desc.length < 80 ? desc : '',
          body: desc.length >= 80 ? desc : '',
          summary: desc.slice(0, 1500),
          postedAt: toDateISO(item.datePosted || item.item?.datePosted || ''),
          source: 'LinkedIn',
        });
      }
    }
  }
  return jobs;
}

/** Fallback: scrape base-card blocks from HTML string (+ time[datetime] если есть). */
export function parseLinkedInCards(html) {
  const jobs = [];
  const cardRe =
    /data-entity-urn="urn:li:jobPosting:(\d+)"([\s\S]*?)(?=data-entity-urn="urn:li:jobPosting:|$)/gi;
  let m;
  while ((m = cardRe.exec(html))) {
    const chunk = m[2] || '';
    const hrefM = chunk.match(/href="(https?:\/\/[^"]+\/jobs\/view\/[^"]+)"/i);
    if (!hrefM) continue;
    const url = hrefM[1].replace(/&amp;/g, '&').split('?')[0];
    const titleM = chunk.match(/base-search-card__title[^>]*>([\s\S]*?)<\/h3>/i);
    const companyM = chunk.match(/hidden-nested-link[^>]*>([\s\S]*?)<\/a>/i);
    const title = (titleM?.[1] || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const company = (companyM?.[1] || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!title) continue;
    const timeM = chunk.match(/<time[^>]*datetime="([^"]+)"/i);
    jobs.push({
      url,
      title,
      company,
      location: '',
      body: '',
      summary: '',
      postedAt: toDateISO(timeM?.[1] || ''),
      source: 'LinkedIn',
      category: '',
    });
    if (jobs.length > 80) break;
  }
  if (!jobs.length) {
    const linkRe = /href="(https?:\/\/[^"]+\/jobs\/view\/[^"?]+-\d{8,})[^"]*"/gi;
    const seen = new Set();
    while ((m = linkRe.exec(html))) {
      const url = m[1].replace(/&amp;/g, '&');
      const id = url.match(/(\d{8,})$/)?.[1];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const slug = url.split('/jobs/view/')[1] || '';
      const atIdx = slug.lastIndexOf('-at-');
      let title = slug;
      let company = '';
      if (atIdx > 0) {
        title = slug
          .slice(0, atIdx)
          .replace(/-/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
        company = slug
          .slice(atIdx + 4)
          .replace(/-\d+$/, '')
          .replace(/-/g, ' ');
      }
      jobs.push({
        url,
        title,
        company,
        location: '',
        body: '',
        summary: '',
        postedAt: '',
        source: 'LinkedIn',
      });
    }
  }
  return jobs;
}

/** Pull plain-text job description from an open LinkedIn job page. */
async function extractJobDescription(page) {
  return page.evaluate(() => {
    const selectors = [
      '.show-more-less-html__markup',
      '.description__text',
      '.jobs-description__content',
      '.jobs-box__html-content',
      '#job-details',
      'article.jobs-description',
      '[class*="description__text"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const t = (el?.innerText || '').replace(/\s+/g, ' ').trim();
      if (t.length > 80) return t;
    }
    // Last resort: main column text (noisy but better than empty for body filter)
    const main = document.querySelector('main') || document.body;
    return (main?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 8000);
  });
}

/**
 * Open job detail pages and fill `body` for keyword filtering.
 * Prefer when LINKEDIN_LI_AT is set; still attempts guest detail pages.
 */
async function enrichJobBodies(page, jobs, { max = MAX_DETAIL_PAGES } = {}) {
  let enriched = 0;
  const limit = Math.min(jobs.length, max);
  for (let i = 0; i < limit; i++) {
    const job = jobs[i];
    if ((job.body || '').length >= 120) {
      enriched += 1;
      continue;
    }
    try {
      const resp = await page.goto(job.url, {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });
      if (!resp || resp.status() >= 400) continue;
      await page.waitForTimeout(900);
      // Expand “Show more” if present
      try {
        const btn = page.locator(
          'button.show-more-less-html__button, button:has-text("Show more"), button:has-text("Показати більше")'
        );
        if (await btn.first().isVisible({ timeout: 800 })) {
          await btn.first().click({ timeout: 1500 }).catch(() => {});
          await page.waitForTimeout(400);
        }
      } catch {
        /* ignore */
      }
      const text = await extractJobDescription(page);
      if (text && text.length > 80) {
        job.body = text.slice(0, 8000);
        job.summary = text.slice(0, 1500);
        enriched += 1;
      }
    } catch {
      /* skip one job, continue */
    }
  }
  return enriched;
}

/**
 * Fetch LinkedIn job search for several keywords (one browser).
 * @param {string[]} keywords
 * @param {object} [opts]
 * @param {string} [opts.location]
 * @param {boolean} [opts.enrichDetails=true] — open job pages for body text
 */
/**
 * SERP: sortBy=DD (date desc) + f_TPR=r{seconds} — окно свежести.
 * Без sortBy LinkedIn отдаёт relevance → старые «продвигаемые» сверху.
 */
async function openLinkedInSearch(page, keyword, location, opts = {}) {
  const maxDays = Number(opts.maxPostedAgeDays);
  // По умолчанию 7 дней (как max_posted_age_days в yaml); 30d раньше пропускало старьё
  const days =
    Number.isFinite(maxDays) && maxDays >= 0 ? Math.max(1, Math.floor(maxDays)) : 7;
  const tprSec = days * 86400;
  // start=0,25,50… — guest SERP пагинация (раньше только первый экран).
  const start = Math.max(0, Number(opts.start) || 0);
  const url =
    `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(keyword)}` +
    `&location=${encodeURIComponent(location)}` +
    `&f_TPR=r${tprSec}&sortBy=DD` +
    (start > 0 ? `&start=${start}` : '');
  const nav = await tracedGoto(
    page,
    url,
    { waitUntil: 'domcontentloaded', timeout: 60000 },
    {
      source: 'LinkedIn',
      category: keyword,
      deferResLog: true,
      note: start > 0 ? `start=${start}` : undefined,
    }
  );
  return { url, resp: nav.resp, finish: nav.finish, status: nav.status };
}

/**
 * Создать Playwright context: приоритет storageState (браузерный логин),
 * иначе pasted cookies, иначе guest.
 */
async function newLinkedInContext(browser, { preferGuest = false } = {}) {
  const base = {
    userAgent: BROWSER_UA,
    locale: 'uk-UA',
    viewport: { width: 1400, height: 900 },
  };
  if (preferGuest) {
    const context = await browser.newContext(base);
    return { context, page: await context.newPage(), via: 'guest' };
  }
  const pasted = getPlaywrightCookies('LinkedIn');
  const auth = resolvePlaywrightAuth('LinkedIn', pasted);
  if (auth.storageState) {
    const context = await browser.newContext({ ...base, storageState: auth.storageState });
    return { context, page: await context.newPage(), via: 'storageState' };
  }
  const context = await browser.newContext(base);
  if (auth.cookies?.length) await context.addCookies(auth.cookies);
  return {
    context,
    page: await context.newPage(),
    via: auth.cookies?.length ? 'paste' : 'guest',
  };
}

/**
 * Собрать карточки SERP по списку keywords.
 * Не валит весь скан на одном keyword (429/timeout) — пропускает и копит warn.
 */
/** Собрать карточки с уже открытой LinkedIn SERP (DOM → JSON-LD → HTML). */
async function extractLinkedInSerpJobs(page) {
  const html = await page.content();
  if (
    /authwall|session_redirect|login/i.test(page.url()) ||
    /authwall/i.test(html.slice(0, 5000))
  ) {
    return { jobs: [], authwall: true };
  }
  let jobs = await page.evaluate(() => {
    const out = [];
    const seen = new Set();
    const cards = document.querySelectorAll(
      'div.base-card[data-entity-urn*="jobPosting"], li.jobs-search-results__list-item, div.job-search-card'
    );
    for (const card of cards) {
      const a = card.querySelector('a[href*="/jobs/view/"]');
      if (!a) continue;
      const url = (a.href || '').split('?')[0];
      const id = url.match(/(\d{8,})(?:\/)?$/)?.[1];
      if (!url || (id && seen.has(id))) continue;
      if (id) seen.add(id);
      const title = (
        card.querySelector('.base-search-card__title, h3, .job-search-card__title')
          ?.textContent || ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      const company = (
        card.querySelector(
          '.base-search-card__subtitle a, .hidden-nested-link, .job-search-card__subtitle'
        )?.textContent || ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (!title) continue;
      const timeEl = card.querySelector('time[datetime], time');
      out.push({
        url,
        title,
        company,
        location: (
          card.querySelector('.job-search-card__location, .base-search-card__metadata')
            ?.textContent || ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80),
        body: '',
        summary: '',
        postedAt: timeEl?.getAttribute('datetime') || '',
        source: 'LinkedIn',
      });
    }
    return out;
  });
  if (!jobs.length) {
    jobs = parseLinkedInJsonLd(html);
    if (!jobs.length) jobs = parseLinkedInCards(html);
  }
  return { jobs, authwall: false };
}

async function scrapeKeywordSerps(page, keywords, location, authHintRef, serpOpts = {}) {
  const all = [];
  const kwErrors = [];
  // 2 страницы SERP (0 + 25): больше свежих без тяжёлого скролла
  const LI_SERP_PAGES = Math.max(1, Number(serpOpts.serpPages) || 2);
  let first = true;
  for (const keyword of keywords) {
    const kw = String(keyword || '').trim();
    if (!kw) continue;
    // Пауза между keywords — LinkedIn часто отвечает 429 при серии запросов подряд
    if (!first) await page.waitForTimeout(2200);
    first = false;
    const seenIds = new Set();
    let kwTotal = 0;
    try {
      for (let serp = 0; serp < LI_SERP_PAGES; serp++) {
        const start = serp * 25;
        if (serp > 0) await page.waitForTimeout(1600);
        const { resp, finish: finishNav, status: navStatus } = await openLinkedInSearch(
          page,
          kw,
          location,
          { ...serpOpts, start }
        );
        const status = navStatus || resp?.status() || 0;
        if (!resp || status >= 400) {
          finishNav?.({ error: `HTTP ${status || 'none'}`, count: 0 });
          if (serp === 0) kwErrors.push(`${kw}:HTTP ${status || 'none'}`);
          // 429 / 999 — rate limit; не бросаем уже собранные результаты
          break;
        }
        await page.waitForTimeout(serp === 0 ? 2800 : 1800);
        // Больше скролла на первой странице — подгрузка ленивых карточек
        await page.mouse.wheel(0, serp === 0 ? 3200 : 1800);
        await page.waitForTimeout(700);

        const { jobs, authwall } = await extractLinkedInSerpJobs(page);
        if (authwall) authHintRef.mode = 'authwall';
        let added = 0;
        for (const j of jobs) {
          const id = (j.url || '').match(/(\d{8,})(?:\/)?$/)?.[1] || j.url;
          if (!id || seenIds.has(id)) continue;
          seenIds.add(id);
          all.push({
            ...j,
            postedAt: toDateISO(j.postedAt || ''),
            category: kw,
            source: 'LinkedIn',
          });
          added += 1;
        }
        kwTotal += added;
        finishNav?.({ count: added, note: `start=${start}` });
        if (added === 0) break;
      }
      if (!kwTotal && !kwErrors.some((e) => e.startsWith(`${kw}:`))) {
        /* пустой SERP без HTTP-ошибки — не ошибка скана */
      }
    } catch (err) {
      const msg = String(err?.message || err);
      kwErrors.push(`${kw}:${msg.slice(0, 80)}`);
      // Redirect / net error на одном keyword — не роняем весь LinkedIn-скан
      if (/TOO_MANY_REDIRECTS|net::ERR_/i.test(msg)) {
        throw err; // caller решит: session→guest
      }
    }
  }
  return { all, kwErrors };
}

function dedupeJobs(all) {
  const seen = new Set();
  const unique = [];
  for (const j of all) {
    const id = j.url.match(/(\d{8,})(?:\?|$)/)?.[1] || j.url;
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(j);
  }
  return unique;
}

export async function fetchLinkedInKeywords(keywords, opts = {}) {
  reloadPortalEnv();
  const location = opts.location || process.env.LINKEDIN_LOCATION || 'Ukraine';
  const enrichDetails = opts.enrichDetails !== false;
  const maxDetails = Number(process.env.LINKEDIN_MAX_DETAILS || MAX_DETAIL_PAGES);
  const maxPostedAgeDays =
    opts.maxPostedAgeDays != null
      ? Number(opts.maxPostedAgeDays)
      : Number(process.env.LINKEDIN_MAX_AGE_DAYS || 7);

  // Не chromium.launch напрямую — Cursor sandbox ломает PLAYWRIGHT_BROWSERS_PATH
  const { launchChromium } = await import('./playwright-launch.mjs');
  const browser = await launchChromium();

  /**
   * Hybrid:
   *  1) SERP всегда guest — у залогиненного LinkedIn новая UI (/jobs/search-results/)
   *     без JSON-LD/карточек, парсер видит 0 → раньше зря выкидывали session.
   *  2) Описания (body) тянем через storageState / paste — тогда body_filter
   *     пропускает вакансии с PHP в тексте, а не только в title.
   */
  const hasAuth =
    hasBrowserSession('LinkedIn') || getPlaywrightCookies('LinkedIn').length > 0;
  let warn = '';
  let authVia = 'guest';

  // Guest context — только список
  let guestInfo = await newLinkedInContext(browser, { preferGuest: true });
  let authInfo = null;

  try {
    const authHintRef = { mode: 'guest' };
    const scrape = await scrapeKeywordSerps(
      guestInfo.page,
      keywords,
      location,
      authHintRef,
      { maxPostedAgeDays }
    );
    let unique = sortOffersNewestFirst(dedupeJobs(scrape.all));
    const kwErrors = scrape.kwErrors;

    if (kwErrors.length) {
      warn =
        (warn ? warn + ' ' : '') +
        `Частичные ошибки keywords: ${kwErrors.slice(0, 4).join('; ')}`;
    }

    let enriched = 0;
    let mode = 'guest';

    if (enrichDetails && unique.length && hasAuth) {
      // Закрываем guest — для detail нужен отдельный session context
      await guestInfo.context.close().catch(() => {});
      guestInfo = null;

      authInfo = await newLinkedInContext(browser);
      authVia = authInfo.via;
      const canEnrich = authInfo.via === 'storageState' || authInfo.via === 'paste';

      if (canEnrich) {
        try {
          // Быстрый probe: session открывает job page без redirect loop
          await authInfo.page.goto(unique[0].url, {
            waitUntil: 'domcontentloaded',
            timeout: 45000,
          });
          enriched = await enrichJobBodies(authInfo.page, unique, { max: maxDetails });
          mode = 'hybrid'; // guest list + session bodies
        } catch (err) {
          const msg = String(err?.message || err);
          warn =
            (warn ? warn + ' ' : '') +
            (/TOO_MANY_REDIRECTS|net::ERR_/i.test(msg)
              ? 'Session redirect на detail — тела пустые. Повторите браузерный логин.'
              : `Enrich error: ${msg.slice(0, 100)}`);
          mode = 'guest';
          authVia = 'guest';
        }
      } else {
        warn =
          (warn ? warn + ' ' : '') +
          'Нет валидной session для body — без описаний body_filter отсечёт LinkedIn.';
      }
    } else if (unique.length && !hasAuth) {
      warn =
        (warn ? warn + ' ' : '') +
        'Guest: описания пустые — body_filter отсечёт LinkedIn. Нужен браузерный логин.';
    }

    unique._linkedinMeta = {
      mode,
      authed: mode === 'hybrid',
      authVia,
      storageState: hasBrowserSession('LinkedIn'),
      enriched,
      total: unique.length,
      maxDetails,
      kwErrors: kwErrors.length ? kwErrors : undefined,
      warn: warn || undefined,
    };
    return unique;
  } finally {
    if (guestInfo) await guestInfo.context.close().catch(() => {});
    if (authInfo) await authInfo.context.close().catch(() => {});
    await browser.close();
  }
}
