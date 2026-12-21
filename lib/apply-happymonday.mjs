/**
 * Автоотклик на Happy Monday (happymonday.ua).
 *
 * Важно: многие вакансии — только «Податися на сайті компанії» (внешний ATS).
 * Тогда status=external (как DOU replied-external).
 *
 * Если на странице есть нативный «Відгукнутися» / форма відгуку HM —
 * заполняем cover + CV (file или профиль) и отправляем.
 *
 * Зависимости: data/auth/HappyMonday-storage.json (Settings → логин HM).
 */
import { existsSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import {
  hasBrowserSession,
  resolvePlaywrightAuth,
} from './browser-login.mjs';
import { launchChromium } from './playwright-launch.mjs';
import { getCvForUrl, setCvForUrl } from './cv-store.mjs';
import { tailorCvForVacancy } from './tailor-cv.mjs';
import { getApiKey } from './openrouter.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT_DIR = join(ROOT, 'output');
const PROFILE_PATH = join(ROOT, 'config', 'profile.yml');

export function isHappyMondayVacancyUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return /(^|\.)happymonday\.ua$/i.test(u.hostname) && /\/jobs\/\d+/i.test(u.pathname);
  } catch {
    return false;
  }
}

export function normalizeHappyMondayVacancyUrl(url) {
  const u = new URL(String(url || '').trim());
  u.hash = '';
  u.hostname = u.hostname.replace(/^www\./i, '');
  ['utm_source', 'utm_medium', 'utm_campaign', 'hj', 'ref'].forEach((k) =>
    u.searchParams.delete(k)
  );
  return u.toString().replace(/\?$/, '');
}

function buildCoverLetter({ title = '', company = '' } = {}) {
  let name = 'кандидат';
  let headline = '';
  try {
    if (existsSync(PROFILE_PATH)) {
      const p = yaml.load(readFileSync(PROFILE_PATH, 'utf8')) || {};
      name = p?.candidate?.full_name || name;
      headline = p?.narrative?.headline || '';
    }
  } catch {
    /* optional */
  }
  const role = String(title || '').trim() || 'цю вакансію';
  const co = String(company || '').trim();
  const coBit = co ? ` у ${co}` : '';
  const headBit = headline ? `\n\n${headline}` : '';
  return (
    `Вітаю!\n\nМене звати ${name}. Відгукуюся на вакансію «${role}»${coBit}. ` +
    `Резюме додаю. Буду радий обговорити деталі.` +
    headBit +
    `\n\nЗ повагою,\n${name}`
  );
}

function resolvePdfAbs(entry) {
  if (!entry?.pdf) return null;
  const base = String(entry.pdf).replace(/^.*[\\/]/, '');
  if (!base || base.includes('..')) return null;
  const abs = join(OUTPUT_DIR, base);
  return existsSync(abs) ? abs : null;
}

async function submitHappyMondayApplyForm({ url, coverLetter, pdfAbs = null, onLog = () => {} }) {
  const auth = resolvePlaywrightAuth('HappyMonday');
  if (auth.via !== 'storageState') {
    throw new Error(
      'Нет сессии Happy Monday. Admin → Settings → браузерный логин Happy Monday.'
    );
  }

  onLog('Playwright: Chrome + HappyMonday storageState…');
  const browser = await launchChromium({ channel: 'chrome', headless: true });
  let context;
  try {
    context = await browser.newContext({
      storageState: auth.storageState,
      locale: 'uk-UA',
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    onLog(`Открываю ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await new Promise((r) => setTimeout(r, 1000));

    if (/\/login|my-login/i.test(page.url())) {
      return {
        status: 'login',
        detail: 'Happy Monday требует вход. Settings → логин Happy Monday.',
        finalUrl: page.url(),
      };
    }

    const body0 = await page.locator('body').innerText().catch(() => '');
    if (/ви вже відгукувались|уже откликались|відгук надіслано|already applied/i.test(body0)) {
      return { status: 'already', detail: 'already applied', finalUrl: page.url() };
    }

    // Внешний ATS — типичный кейс HM
    const external = page
      .locator('a, button')
      .filter({ hasText: /Податися на сайті компанії|Apply on company|на сайті роботодавця/i })
      .first();
    const nativeBtn = page
      .locator('a, button')
      .filter({ hasText: /^(Відгукнутися|Відгукнутись|Подати резюме|Apply|Надіслати резюме)$/i })
      .first();

    const hasNative = (await nativeBtn.count()) > 0;
    const hasExternal = (await external.count()) > 0;
    if (hasExternal && !hasNative) {
      const href = (await external.getAttribute('href').catch(() => '')) || '';
      onLog(`Внешний ATS Happy Monday: ${href || 'company site'}`);
      return {
        status: 'external',
        detail:
          'Вакансия только через сайт компании («Податися на сайті компанії»). Автоотклик HM не применим.',
        finalUrl: page.url(),
        externalUrl: href || null,
      };
    }

    if (!hasNative) {
      throw new Error(
        'На странице Happy Monday нет кнопки «Відгукнутися» (только внешний отклик или другой UI)'
      );
    }

    onLog('Клик нативной кнопки відгуку…');
    await nativeBtn.click();
    await new Promise((r) => setTimeout(r, 600));

    const ta = page.locator('textarea').first();
    if (await ta.count()) {
      onLog('Заполняю супровідний текст…');
      await ta.fill(coverLetter);
    }
    if (pdfAbs) {
      const file = page.locator('input[type="file"]').first();
      if (await file.count()) {
        onLog('Прикрепляю локальный PDF…');
        await file.setInputFiles(pdfAbs);
      }
    }

    const submit = page
      .locator('button, input[type="submit"]')
      .filter({ hasText: /Надіслати|Відправити|Відгукнутися|Submit|Send/i })
      .first();
    if (!(await submit.count())) {
      throw new Error('Кнопка отправки відгуку Happy Monday не найдена');
    }
    onLog('Жму отправку…');
    await submit.click();
    await new Promise((r) => setTimeout(r, 1500));

    const body = await page.locator('body').innerText().catch(() => '');
    const ok = /відгук надіслан|отклик отправлен|successfully|дякуємо|успіш/i.test(body);
    if (!ok) {
      throw new Error(
        `Не подтверждена отправка Happy Monday. hint=${body.slice(0, 160).replace(/\s+/g, ' ')}`
      );
    }
    onLog('✓ Отклик Happy Monday отправлен');
    return { status: 'sent', detail: 'sent', finalUrl: page.url() };
  } finally {
    await context?.close().catch(() => null);
    await browser.close().catch(() => null);
  }
}

export async function applyHappyMondayVacancy(opts = {}) {
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  const rawUrl = String(opts.url || '').trim();
  if (!rawUrl) throw new Error('url required');
  if (!isHappyMondayVacancyUrl(rawUrl)) {
    throw new Error('Автоотклик Happy Monday только для happymonday.ua/jobs/{id}');
  }
  if (!hasBrowserSession('HappyMonday')) {
    throw new Error(
      'Нет browser-сессии Happy Monday. Admin → Settings → логин Happy Monday.'
    );
  }

  const url = normalizeHappyMondayVacancyUrl(rawUrl);
  const title = opts.title != null ? String(opts.title) : '';
  const company = opts.company != null ? String(opts.company) : '';
  const template = String(opts.template || 'auto').toLowerCase();
  const prompt = String(opts.prompt || 'auto').toLowerCase();
  const regenerate = Boolean(opts.regenerate);

  let entry = getCvForUrl(rawUrl) || getCvForUrl(url);
  let pdfAbs = resolvePdfAbs(entry);
  let cvResult = null;

  if (!pdfAbs || regenerate) {
    if (!getApiKey()) {
      throw new Error('OPENROUTER_API_KEY missing in .env (нужен для генерации CV)');
    }
    onLog(
      pdfAbs
        ? 'Перегенерация локального CV/PDF…'
        : 'PDF ещё нет — генерирую через существующий CV flow…'
    );
    cvResult = await tailorCvForVacancy({
      url: rawUrl,
      title,
      company,
      template,
      prompt,
      onLog,
    });
    setCvForUrl(rawUrl, {
      pdf: cvResult.pdf,
      html: cvResult.html,
      log: cvResult.log || null,
      template: cvResult.template,
      prompt: cvResult.prompt || null,
      title: cvResult.title,
      company: cvResult.company,
      model: cvResult.model,
      usage: cvResult.usage,
      promptTokens: cvResult.promptTokens,
      completionTokens: cvResult.completionTokens,
      totalTokens: cvResult.totalTokens,
      costUsd: cvResult.costUsd,
      generationId: cvResult.generationId,
    });
    if (url !== rawUrl) {
      setCvForUrl(url, {
        pdf: cvResult.pdf,
        html: cvResult.html,
        template: cvResult.template,
        title: cvResult.title,
        company: cvResult.company,
      });
    }
    entry = getCvForUrl(rawUrl) || getCvForUrl(url);
    pdfAbs = resolvePdfAbs(entry);
  } else {
    onLog(`Использую готовый локальный PDF: ${entry.pdf}`);
  }

  const coverLetter = buildCoverLetter({
    title: title || entry?.title || '',
    company: company || entry?.company || '',
  });
  const apply = await submitHappyMondayApplyForm({
    url,
    coverLetter,
    pdfAbs,
    onLog,
  });

  const applyMeta = {
    appliedAt: new Date().toISOString(),
    applyStatus: apply.status,
    applyPortal: 'HappyMonday',
    applyDetail: apply.detail || null,
    applyFinalUrl: apply.finalUrl || null,
  };
  setCvForUrl(rawUrl, { pdf: entry?.pdf, html: entry?.html, ...applyMeta });
  if (url !== rawUrl) {
    setCvForUrl(url, { pdf: entry?.pdf, html: entry?.html, ...applyMeta });
  }

  if (apply.status === 'login' || apply.status === 'external') {
    const err = new Error(apply.detail || apply.status);
    err.code = apply.status;
    err.apply = apply;
    err.cv = cvResult || { pdf: entry?.pdf };
    throw err;
  }

  return {
    portal: 'HappyMonday',
    url: rawUrl,
    canonicalUrl: url,
    apply,
    pdf: entry?.pdf || cvResult?.pdf || null,
    html: entry?.html || cvResult?.html || null,
    regenerated: Boolean(cvResult),
    cv: cvResult,
  };
}
