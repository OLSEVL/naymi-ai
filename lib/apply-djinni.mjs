/**
 * Автоотклик на Djinni (djinni.co): Playwright + сохранённая browser-сессия.
 *
 * Форма на странице вакансии (кандидат залогинен):
 *   button.js-inbox-toggle-reply-form «Відгукнутися на вакансію» → показывает форму
 *   form#apply_form.js-inbox-reply-form (сначала display:none, enctype=multipart)
 *   → textarea#message[name=message]  (супровідний лист = сам відгук)
 *   → select[name=cv_file_upload_id]  (CV уже в профиле Djinni — как Jobico)
 *   → button#job_apply «Надіслати відгук»
 *
 * Гостевая форма (anon_apply + email/name) — не используем: нужен логин.
 * Локальный PDF (наш tailor) — в архив/скачивание; на Djinni уходит CV профиля.
 *
 * Зависимости: data/auth/Djinni-storage.json (Admin → логин Djinni).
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

/** URL вакансии Djinni: djinni.co/jobs/{id}-… */
export function isDjinniVacancyUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return /(^|\.)djinni\.co$/i.test(u.hostname) && /\/jobs\/\d+/i.test(u.pathname);
  } catch {
    return false;
  }
}

/** Канонический URL без hash/utm/?from=… */
export function normalizeDjinniVacancyUrl(url) {
  const u = new URL(String(url || '').trim());
  u.hash = '';
  u.hostname = u.hostname.replace(/^www\./i, '');
  // трекинг / similar_jobs / ref
  [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'ref',
    'from',
    'similar_to',
  ].forEach((k) => u.searchParams.delete(k));
  return u.toString().replace(/\?$/, '');
}

/** Короткий cover letter (UA + EN fallback в профиле). */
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
    /* profile optional */
  }
  const role = String(title || '').trim() || 'цю вакансію';
  const co = String(company || '').trim();
  const coBit = co ? ` у ${co}` : '';
  const headBit = headline ? `\n\n${headline}` : '';
  return (
    `Вітаю!\n\n` +
    `Мене звати ${name}. Відгукуюся на вакансію «${role}»${coBit}. ` +
    `Резюме додаю з профілю Djinni. Буду радий обговорити деталі.` +
    headBit +
    `\n\nЗ повагою,\n${name}`
  );
}

/** Абсолютный путь к локальному PDF из cv-by-url.json. */
function resolvePdfAbs(entry) {
  if (!entry?.pdf) return null;
  const base = String(entry.pdf).replace(/^.*[\\/]/, '');
  if (!base || base.includes('..')) return null;
  const abs = join(OUTPUT_DIR, base);
  return existsSync(abs) ? abs : null;
}

/**
 * Playwright: вакансия → Відгукнутися → message + CV профиля → Надіслати.
 * @returns {{ status: 'sent'|'already'|'login'|'error', detail?: string, finalUrl?: string, resumeUsed?: string }}
 */
async function submitDjinniApplyForm({ url, coverLetter, onLog = () => {} }) {
  const auth = resolvePlaywrightAuth('Djinni');
  if (auth.via !== 'storageState') {
    throw new Error(
      'Нет сессии Djinni. Admin → Settings → браузерный логин Djinni (data/auth/Djinni-storage.json).'
    );
  }

  onLog('Playwright: запуск Chrome + Djinni storageState…');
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
    await new Promise((r) => setTimeout(r, 800));
    // Djinni иногда уводит на /updates/ (новости продукта) — один раз возвращаемся
    if (/djinni\.co\/updates/i.test(page.url())) {
      onLog('Djinni открыл /updates/ — возвращаюсь на вакансию…');
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await new Promise((r) => setTimeout(r, 600));
    }

    // Редирект на login — сессия протухла
    if (/\/login/i.test(page.url())) {
      return {
        status: 'login',
        detail:
          'Djinni требует вход. Обновите browser-сессию: Settings → Войти в браузере (Djinni).',
        finalUrl: page.url(),
      };
    }

    // Гость: кнопка «Увійти» в шапке + anon-форма
    const signIn = page.locator('a.sign-in-link, a[href*="/login"]').filter({ hasText: /Увійти|Log in|Sign in/i }).first();
    const anonField = page.locator('#apply_form input[name="anon_apply"], #apply_form #email').first();
    if ((await signIn.count()) && (await anonField.count())) {
      return {
        status: 'login',
        detail: 'Сессия Djinni не активна (гостевая форма). Settings → логин Djinni.',
        finalUrl: page.url(),
      };
    }

    // Уже откликались (после успешного apply кнопка пропадает → «Відкрити діалог»)
    const bodyText0 = await page.locator('body').innerText().catch(() => '');
    if (
      /[?&]applied=ok\b/i.test(page.url()) ||
      /ви вже відгукувались|уже откликались|you already applied|відгук надіслано|заявка вже|already applied|відправив ваш відгук|ви відгукнулись/i.test(
        bodyText0
      )
    ) {
      onLog('✓ Уже откликались на эту вакансию (Djinni)');
      return { status: 'already', detail: 'already applied', finalUrl: page.url() };
    }
    const openThread = page
      .locator('a, button')
      .filter({ hasText: /Відкрити (листування|діалог)|Open conversation|Переглянути відгук/i })
      .first();
    const applyToggleVisible = await page.locator('.js-inbox-toggle-reply-form, #job_apply').count();
    if ((await openThread.count()) && !applyToggleVisible) {
      onLog('✓ Уже есть диалог по этой вакансии (Djinni inbox)');
      return { status: 'already', detail: 'inbox thread exists', finalUrl: page.url() };
    }

    // Показать форму, если скрыта
    const form = page.locator('#apply_form, form.js-inbox-reply-form').first();
    const formVisible = await form.isVisible().catch(() => false);
    if (!formVisible) {
      const toggle = page.locator('button.js-inbox-toggle-reply-form, button:has-text("Відгукнутися")').first();
      if (!(await toggle.count())) {
        throw new Error(
          'Кнопка «Відгукнутися» не найдена (другой UI Djinni или нет доступа к отклику)'
        );
      }
      onLog('Клик «Відгукнутися на вакансію»…');
      await toggle.click();
      await new Promise((r) => setTimeout(r, 400));
    }

    await form.waitFor({ state: 'visible', timeout: 15000 });

    // Сообщение
    const message = form.locator('#message, textarea[name="message"]').first();
    await message.waitFor({ state: 'visible', timeout: 10000 });
    onLog('Заполняю повідомлення…');
    await message.fill(coverLetter);

    // CV из профиля (select cv_file_upload_id) — не file input
    let resumeUsed = '';
    const cvSelect = form.locator('select[name="cv_file_upload_id"]').first();
    if (await cvSelect.count()) {
      resumeUsed = (
        (await cvSelect.locator('option:checked').textContent().catch(() => '')) ||
        (await cvSelect.inputValue().catch(() => '')) ||
        ''
      ).trim().replace(/\s+/g, ' ');
      // Если ничего не выбрано — берём первую непустую option
      if (!resumeUsed || /не показувати|don.?t show|без резюме/i.test(resumeUsed)) {
        const opts = await cvSelect.locator('option').all();
        for (const opt of opts) {
          const val = (await opt.getAttribute('value').catch(() => '')) || '';
          const text = ((await opt.textContent().catch(() => '')) || '').trim();
          if (val && text && !/не показувати|don.?t show/i.test(text)) {
            await cvSelect.selectOption(val);
            resumeUsed = text.replace(/\s+/g, ' ');
            break;
          }
        }
      }
      onLog(
        resumeUsed
          ? `CV из профиля Djinni: ${resumeUsed.slice(0, 80)}`
          : '⚠ CV в форме не выбрано — отклик уйдёт без файла (загрузите PDF в профиль Djinni)'
      );
    } else {
      onLog('⚠ select cv_file_upload_id не найден — полагаемся на дефолт профиля');
    }

    const submit = form.locator('#job_apply, button[name="job_apply"]').first();
    if (!(await submit.count())) {
      throw new Error('Кнопка «Надіслати відгук» (#job_apply) не найдена');
    }

    onLog('Жму «Надіслати відгук»…');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null),
      submit.click(),
    ]);
    await new Promise((r) => setTimeout(r, 1200));

    const afterUrl = page.url();
    const bodyText = await page.locator('body').innerText().catch(() => '');
    // Успех: ?applied=ok · баннер «Джин відправив ваш відгук» · inbox / діалог
    const ok =
      /[?&]applied=ok\b/i.test(afterUrl) ||
      /\/my\/inbox\//i.test(afterUrl) ||
      /відправив ваш відгук|відгук надіслан|отклик отправлен|application sent|successfully applied|ваше повідомлення|your message was sent|бажаю успіху/i.test(
        bodyText
      ) ||
      (await page.locator('a, button').filter({ hasText: /Відкрити (листування|діалог)|Open conversation/i }).count()) > 0;

    if (!ok) {
      // Форма ещё на месте с ошибкой?
      const stillForm = await form.isVisible().catch(() => false);
      const errHint = stillForm
        ? ((await form.innerText().catch(() => '')) || '').slice(0, 200)
        : bodyText.slice(0, 200);
      throw new Error(
        `Не удалось подтвердить отправку Djinni. URL=${afterUrl} hint=${errHint.replace(/\s+/g, ' ')}`
      );
    }

    onLog(`✓ Отклик Djinni отправлен${resumeUsed ? ` · cv=${resumeUsed.slice(0, 60)}` : ''}`);
    return {
      status: 'sent',
      detail: 'sent',
      finalUrl: afterUrl,
      resumeUsed: resumeUsed || null,
    };
  } finally {
    await context?.close().catch(() => null);
    await browser.close().catch(() => null);
  }
}

/**
 * Полный пайплайн кнопки «Ответить» для Djinni:
 * 1) локальный CV/PDF (архив)
 * 2) отправка відгуку на djinni.co (профильное CV + message)
 */
export async function applyDjinniVacancy(opts = {}) {
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  const rawUrl = String(opts.url || '').trim();
  if (!rawUrl) throw new Error('url required');
  if (!isDjinniVacancyUrl(rawUrl)) {
    throw new Error('Автоотклик Djinni только для djinni.co/jobs/…');
  }
  if (!hasBrowserSession('Djinni')) {
    throw new Error(
      'Нет browser-сессии Djinni. Admin → Settings → логин Djinni, затем повторите.'
    );
  }

  const url = normalizeDjinniVacancyUrl(rawUrl);
  const title = opts.title != null ? String(opts.title) : '';
  const company = opts.company != null ? String(opts.company) : '';
  const template = String(opts.template || 'auto').toLowerCase();
  const prompt = String(opts.prompt || 'auto').toLowerCase();
  const regenerate = Boolean(opts.regenerate);

  // ——— 1) CV / PDF локально (на Djinni уходит CV профиля сайта) ———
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
      '⚠ Djinni: в форму відгуку уходит резюме из профиля djinni.co, не этот PDF. PDF — для архива.'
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
    onLog('⚠ Djinni apply: вложение на сайте = CV из профиля Djinni (не локальный PDF).');
  }

  // ——— 2) Отправка на Djinni ———
  const coverLetter = buildCoverLetter({
    title: title || entry?.title || '',
    company: company || entry?.company || '',
  });
  const apply = await submitDjinniApplyForm({
    url,
    coverLetter,
    onLog,
  });

  const applyMeta = {
    appliedAt: new Date().toISOString(),
    applyStatus: apply.status,
    applyPortal: 'Djinni',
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
    portal: 'Djinni',
    url: rawUrl,
    canonicalUrl: url,
    apply,
    pdf: entry?.pdf || cvResult?.pdf || null,
    html: entry?.html || cvResult?.html || null,
    regenerated: Boolean(cvResult),
    cv: cvResult,
    note:
      'Djinni uses the resume already uploaded to your Djinni profile; local PDF is for archive only.',
  };
}
