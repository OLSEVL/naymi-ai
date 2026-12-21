/**
 * Автоотклик на Jobico (jobico.io): Playwright + сохранённая browser-сессия.
 *
 * Важно: MCP Jobico (search_jobs / get_job) — только чтение, apply API нет.
 * Отправка только через UI кандидата (как DOU через reply-form).
 *
 * Форма на странице вакансии (после клика «Apply Now»):
 *   dialog «Apply for …»
 *   → Resume: combobox (CV уже загружено в профиль Jobico — не file input!)
 *   → textarea#coverLetter[name=coverLetter]
 *   → checkbox#revealContacts «Share my profile…» (обязателен)
 *   → button «Submit Application»
 *
 * Наш сгенерированный PDF остаётся локально (как у DOU-кнопки CV).
 * На Jobico уходит резюме из профиля кандидата на сайте.
 *
 * Зависимости: data/auth/Jobico-storage.json (Admin → логин Jobico).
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

/** URL вакансии Jobico (jobico.io/…/jobs/…). */
export function isJobicoVacancyUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return /(^|\.)jobico\.io$/i.test(u.hostname) && /\/jobs\//i.test(u.pathname);
  } catch {
    return false;
  }
}

/** Канонический URL: без hash/utm, предпочитаем /en/jobs/{slug}. */
export function normalizeJobicoVacancyUrl(url) {
  const u = new URL(String(url || '').trim());
  u.hash = '';
  ['utm_source', 'utm_medium', 'utm_campaign', 'ref'].forEach((k) =>
    u.searchParams.delete(k)
  );
  // www → apex; путь без локали → /en/jobs/…
  u.hostname = u.hostname.replace(/^www\./i, '');
  if (!/^\/(en|uk|ru)\//i.test(u.pathname) && /^\/jobs\//i.test(u.pathname)) {
    u.pathname = `/en${u.pathname}`;
  }
  return u.toString().replace(/\?$/, '');
}

/** Короткий cover letter (Jobico UI на EN). */
function buildCoverLetter({ title = '', company = '' } = {}) {
  let name = 'candidate';
  let headline = '';
  try {
    if (existsSync(PROFILE_PATH)) {
      const p = yaml.load(readFileSync(PROFILE_PATH, 'utf8')) || {};
      name = p?.candidate?.full_name || name;
      headline = p?.narrative?.headline || '';
    }
  } catch {
    /* profile optional */
  }
  const role = String(title || '').trim() || 'this role';
  const co = String(company || '').trim();
  const coBit = co ? ` at ${co}` : '';
  const headBit = headline ? `\n\n${headline}` : '';
  return (
    `Hello!\n\n` +
    `My name is ${name}. I am applying for «${role}»${coBit}. ` +
    `My resume is attached in my Jobico profile. Happy to discuss details.` +
    headBit +
    `\n\nBest regards,\n${name}`
  );
}

/** Абсолютный путь к PDF из cv-by-url.json (basename в output/). */
function resolvePdfAbs(entry) {
  if (!entry?.pdf) return null;
  const base = String(entry.pdf).replace(/^.*[\\/]/, '');
  if (!base || base.includes('..')) return null;
  const abs = join(OUTPUT_DIR, base);
  return existsSync(abs) ? abs : null;
}

/**
 * Playwright: открыть вакансию Jobico → Apply Now → cover + share → Submit.
 * @returns {{ status: 'sent'|'already'|'login'|'error', detail?: string, finalUrl?: string, resumeUsed?: string }}
 */
async function submitJobicoApplyForm({ url, coverLetter, onLog = () => {} }) {
  const auth = resolvePlaywrightAuth('Jobico');
  if (auth.via !== 'storageState') {
    throw new Error(
      'Нет сессии Jobico. Admin → Settings → браузерный логин Jobico (data/auth/Jobico-storage.json).'
    );
  }

  onLog('Playwright: запуск Chrome + Jobico storageState…');
  const browser = await launchChromium({ channel: 'chrome', headless: true });
  let context;
  try {
    context = await browser.newContext({
      storageState: auth.storageState,
      locale: 'en-US',
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    onLog(`Открываю ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Редирект на login — сессия протухла
    if (/\/login/i.test(page.url()) || /sign[\s-]?in/i.test(page.url())) {
      return {
        status: 'login',
        detail:
          'Jobico требует вход. Обновите browser-сессию: Settings → Войти в браузере (Jobico).',
        finalUrl: page.url(),
      };
    }

    // Уже откликались: кнопка Applied / Application sent
    const appliedBtn = page
      .locator('button, a')
      .filter({ hasText: /^(Applied|Application sent|Already applied|Відгук надіслано|Уже откликнулись)/i })
      .first();
    if (await appliedBtn.count()) {
      onLog('✓ Уже откликались на эту вакансию (Jobico)');
      return { status: 'already', detail: 'already applied', finalUrl: page.url() };
    }

    const applyBtn = page
      .locator('button, a')
      .filter({ hasText: /^(Apply Now|Apply|Відгукнутися|Откликнуться)$/i })
      .first();
    if (!(await applyBtn.count())) {
      // Нет Apply — возможно нужен логин (гость видит Sign in to apply)
      const signIn = page
        .locator('button, a')
        .filter({ hasText: /sign in to apply|log in to apply|увійти|войти/i })
        .first();
      if (await signIn.count()) {
        return {
          status: 'login',
          detail: 'Кнопка Apply недоступна без логина Jobico.',
          finalUrl: page.url(),
        };
      }
      throw new Error(
        'Кнопка Apply Now не найдена (страница без отклика или другой UI Jobico)'
      );
    }

    onLog('Клик «Apply Now»…');
    await applyBtn.click();
    await new Promise((r) => setTimeout(r, 500));

    // Диалог Apply
    const dialog = page.locator('[role="dialog"]').filter({
      hasText: /Apply for|Відгук|Отклик/i,
    }).first();
    await dialog.waitFor({ state: 'visible', timeout: 15000 });

    // Resume combobox — только выбор из профиля (file input нет)
    const resumeCombo = dialog.locator('[role="combobox"]').first();
    let resumeUsed = '';
    if (await resumeCombo.count()) {
      resumeUsed = ((await resumeCombo.innerText().catch(() => '')) || '').trim();
      onLog(
        resumeUsed
          ? `Resume из профиля Jobico: ${resumeUsed}`
          : 'Resume combobox пуст — загрузите CV в профиль Jobico'
      );
      if (!resumeUsed) {
        throw new Error(
          'В профиле Jobico нет резюме. Загрузите PDF на jobico.io (профиль), затем повторите «Ответить».'
        );
      }
    } else {
      onLog('⚠ Resume combobox не найден — пробуем отправить без явного выбора');
    }

    const cover = dialog.locator('#coverLetter, textarea[name="coverLetter"]').first();
    await cover.waitFor({ state: 'visible', timeout: 10000 });
    onLog('Заполняю Cover letter…');
    await cover.fill(coverLetter);

    // Обязательный чекбокс «Share my profile»
    const share = dialog.locator('#revealContacts, [role="checkbox"]').first();
    if (await share.count()) {
      const checked =
        (await share.getAttribute('data-state').catch(() => '')) === 'checked' ||
        (await share.getAttribute('aria-checked').catch(() => '')) === 'true';
      if (!checked) {
        onLog('Включаю «Share my profile»…');
        await share.click();
      }
    }

    const submit = dialog
      .locator('button')
      .filter({ hasText: /Submit Application|Submit|Надіслати|Отправить/i })
      .first();
    if (!(await submit.count())) {
      throw new Error('Кнопка Submit Application не найдена');
    }

    // Disabled пока нет share — подождём enable
    await submit.waitFor({ state: 'visible', timeout: 5000 });
    const disabled = await submit.isDisabled().catch(() => false);
    if (disabled) {
      throw new Error(
        'Submit Application disabled — отметьте Share my profile (или нет резюме в профиле)'
      );
    }

    onLog('Жму «Submit Application»…');
    await submit.click();
    await new Promise((r) => setTimeout(r, 1500));

    // Успех: диалог закрылся + toast / кнопка Applied
    const dialogStill = await dialog.isVisible().catch(() => false);
    const bodyText = await page.locator('body').innerText().catch(() => '');
    const appliedAfter = await page
      .locator('button, a')
      .filter({ hasText: /^(Applied|Application sent|Already applied)/i })
      .count();
    const toastOk = /application (sent|submitted)|successfully applied|відгук надіслан|отклик отправлен/i.test(
      bodyText
    );

    if (!dialogStill || appliedAfter > 0 || toastOk) {
      onLog(`✓ Отклик Jobico отправлен${resumeUsed ? ` · resume=${resumeUsed}` : ''}`);
      return {
        status: 'sent',
        detail: 'sent',
        finalUrl: page.url(),
        resumeUsed: resumeUsed || null,
      };
    }

    // Ошибка в диалоге
    const errText = await dialog.innerText().catch(() => '');
    throw new Error(
      `Не удалось подтвердить отправку Jobico. dialog=${dialogStill} text=${errText.slice(0, 160)}`
    );
  } finally {
    await context?.close().catch(() => null);
    await browser.close().catch(() => null);
  }
}

/**
 * Полный пайплайн кнопки «Ответить» для Jobico:
 * 1) сгенерировать CV/PDF локально (если ещё нет) — для нашего трекера
 * 2) отправить отклик на jobico.io (профильне CV сайта + cover letter)
 *
 * @param {object} opts
 * @param {string} opts.url
 * @param {string} [opts.title]
 * @param {string} [opts.company]
 * @param {string} [opts.template='auto']
 * @param {string} [opts.prompt='auto']
 * @param {boolean} [opts.regenerate=false]
 * @param {function} [opts.onLog]
 */
export async function applyJobicoVacancy(opts = {}) {
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  const rawUrl = String(opts.url || '').trim();
  if (!rawUrl) throw new Error('url required');
  if (!isJobicoVacancyUrl(rawUrl)) {
    throw new Error('Автоотклик Jobico только для jobico.io/…/jobs/…');
  }
  if (!hasBrowserSession('Jobico')) {
    throw new Error(
      'Нет browser-сессии Jobico. Admin → Settings → логин Jobico, затем повторите.'
    );
  }

  const url = normalizeJobicoVacancyUrl(rawUrl);
  const title = opts.title != null ? String(opts.title) : '';
  const company = opts.company != null ? String(opts.company) : '';
  const template = String(opts.template || 'auto').toLowerCase();
  const prompt = String(opts.prompt || 'auto').toLowerCase();
  const regenerate = Boolean(opts.regenerate);

  // ——— 1) CV / PDF (локально; на Jobico уходит профиль сайта) ———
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
    onLog(
      '⚠ Jobico: в форму отклика уходит резюме из профиля jobico.io, не этот PDF. PDF — для архива/скачивания.'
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
        log: cvResult.log || null,
        template: cvResult.template,
        title: cvResult.title,
        company: cvResult.company,
      });
    }
    entry = getCvForUrl(rawUrl) || getCvForUrl(url);
    pdfAbs = resolvePdfAbs(entry);
  } else {
    onLog(`Использую готовый локальный PDF: ${entry.pdf}`);
    onLog(
      '⚠ Jobico apply: вложение на сайте = CV из профиля Jobico (не локальный PDF).'
    );
  }

  // ——— 2) Отправка на Jobico ———
  const coverLetter = buildCoverLetter({
    title: title || entry?.title || '',
    company: company || entry?.company || '',
  });
  const apply = await submitJobicoApplyForm({
    url,
    coverLetter,
    onLog,
  });

  const applyMeta = {
    appliedAt: new Date().toISOString(),
    applyStatus: apply.status,
    applyPortal: 'Jobico',
    applyDetail: apply.detail || null,
    applyFinalUrl: apply.finalUrl || null,
    applyResumeUsed: apply.resumeUsed || null,
  };
  setCvForUrl(rawUrl, {
    pdf: entry?.pdf,
    html: entry?.html,
    ...applyMeta,
  });
  if (url !== rawUrl) {
    setCvForUrl(url, { pdf: entry?.pdf, html: entry?.html, ...applyMeta });
  }

  if (apply.status === 'login') {
    const err = new Error(apply.detail || 'login required');
    err.code = 'login';
    err.apply = apply;
    err.cv = cvResult || { pdf: entry?.pdf };
    throw err;
  }

  return {
    portal: 'Jobico',
    url: rawUrl,
    canonicalUrl: url,
    apply,
    pdf: entry?.pdf || cvResult?.pdf || null,
    html: entry?.html || cvResult?.html || null,
    regenerated: Boolean(cvResult),
    cv: cvResult,
    note:
      'Jobico uses the resume already uploaded to your Jobico profile; local PDF is for archive only.',
  };
}
