/**
 * Автоотклик на DOU (jobs.dou.ua): Playwright + сохранённая browser-сессия.
 *
 * Форма на странице вакансии:
 *   form[name=reply-form]#replied-id  (изначально class «replied __hidden»)
 *   → клик «Откликнуться на вакансию» раскрывает форму
 *   → textarea#reply_descr (name=descr)
 *   → input#reply_file[name=user_cv]  (PDF)
 *   → button.replied-btn.send «Отправить»
 *
 * Внешний ATS (a.replied-external) — не поддерживаем: отклик уходит с DOU на сайт компании.
 * Уже откликнулись (class «sent» / текст) — возвращаем status=already.
 *
 * Зависимости: data/auth/DOU-storage.json (Admin → логин DOU).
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

/** URL вакансии DOU (jobs.dou.ua/…/vacancies/…). */
export function isDouVacancyUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return /(^|\.)jobs\.dou\.ua$/i.test(u.hostname) && /\/vacancies\//i.test(u.pathname);
  } catch {
    return false;
  }
}

/** Канонический URL без utm/?sent/# (для store и навигации). */
export function normalizeDouVacancyUrl(url) {
  const u = new URL(String(url || '').trim());
  u.hash = '';
  // убираем tracking/sent — форма живёт на «чистом» URL вакансии
  ['utm_source', 'utm_medium', 'utm_campaign', 'sent'].forEach((k) => u.searchParams.delete(k));
  return u.toString().replace(/\?$/, '');
}

/** Короткий сопроводительный текст из profile.yml + title/company. */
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
  const role = String(title || '').trim() || 'эту роль';
  const co = String(company || '').trim();
  const coBit = co ? ` в ${co}` : '';
  const headBit = headline ? `\n\n${headline}` : '';
  return (
    `Здравствуйте!\n\n` +
    `Меня зовут ${name}. Откликаюсь на вакансию «${role}»${coBit}. ` +
    `Резюме во вложении (PDF). Буду рад обсудить детали.` +
    headBit +
    `\n\nС уважением,\n${name}`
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
 * Playwright: открыть вакансию DOU → заполнить форму → Отправить.
 * @returns {{ status: 'sent'|'already'|'external'|'error', detail?: string, finalUrl?: string }}
 */
async function submitDouReplyForm({ url, pdfAbs, coverLetter, onLog = () => {} }) {
  const auth = resolvePlaywrightAuth('DOU');
  if (auth.via !== 'storageState') {
    throw new Error(
      'Нет сессии DOU. Admin → Settings → браузерный логин DOU (data/auth/DOU-storage.json).'
    );
  }

  onLog('Playwright: запуск Chrome + DOU storageState…');
  const browser = await launchChromium({ channel: 'chrome', headless: true });
  let context;
  try {
    context = await browser.newContext({
      storageState: auth.storageState,
      locale: 'ru-RU',
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    onLog(`Открываю ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Внешний ATS — форма reply-form отсутствует, есть ссылка на сторонний сайт
    const external = page.locator('a.replied-external').first();
    if (await external.count()) {
      const href = await external.getAttribute('href').catch(() => '');
      onLog(`✗ Внешний отклик (не форма DOU): ${href || 'replied-external'}`);
      return {
        status: 'external',
        detail: `Вакансия ведёт на внешний ATS (${href || 'replied-external'}). Автоотправка DOU недоступна.`,
        finalUrl: page.url(),
      };
    }

    // Уже откликались: только явные маркеры (не «Отклики на вакансии» в меню).
    // Раньше getByText(/Вы откликнулись/) давал ложные already на всей странице.
    const form = page.locator('form[name="reply-form"], #replied-id').first();
    const formClass = (await form.getAttribute('class').catch(() => '')) || '';
    const alreadyBanner = page.locator('a.old-vacancyfeedback').first();
    const sentInForm = form.locator('.text strong, .text').filter({
      hasText: /Вы уже откликались|Вы откликнулись на эту вакансию/i,
    });
    const isAlready =
      /\bsent\b/i.test(formClass) ||
      (await alreadyBanner.count()) > 0 ||
      (await sentInForm.count()) > 0;
    if (isAlready) {
      onLog(
        `✓ Уже откликались на эту вакансию (DOU) · class=${formClass.trim() || '—'}`
      );
      return { status: 'already', detail: 'already applied', finalUrl: page.url() };
    }

    if (!(await form.count())) {
      throw new Error('Форма отклика DOU не найдена (нужен логин или страница без reply-form)');
    }

    // Раскрыть скрытую форму («Откликнуться на вакансию»)
    if (/__hidden/i.test(formClass) || !(await form.locator('#reply_descr').isVisible().catch(() => false))) {
      const openBtn = page
        .locator('a')
        .filter({ hasText: /Откликнуться на вакансию|Відгукнутися/i })
        .first();
      if (await openBtn.count()) {
        onLog('Клик «Откликнуться на вакансию»…');
        await openBtn.click();
        // короткая пауза на раскрытие формы (без deprecated waitForTimeout)
        await new Promise((r) => setTimeout(r, 400));
      } else {
        // запасной путь: снять __hidden через evaluate
        await form.evaluate((el) => el.classList.remove('__hidden'));
      }
    }

    const descr = page.locator('#reply_descr, textarea[name="descr"]').first();
    const file = page.locator('#reply_file, input[name="user_cv"]').first();
    const sendBtn = page.locator('button.replied-btn.send, form[name="reply-form"] button.send').first();

    await descr.waitFor({ state: 'visible', timeout: 15000 });
    onLog('Заполняю сопроводительный текст…');
    await descr.fill(coverLetter);

    onLog(`Прикрепляю PDF: ${pdfAbs}`);
    await file.setInputFiles(pdfAbs);

    onLog('Жму «Отправить»…');
    await Promise.all([
      page.waitForLoadState('domcontentloaded', { timeout: 45000 }).catch(() => null),
      sendBtn.click(),
    ]);
    // DOU редиректит на ?sent#replied-id или ставит class sent
    await new Promise((r) => setTimeout(r, 1200));

    const afterUrl = page.url();
    const afterClass = (await form.getAttribute('class').catch(() => '')) || '';
    const successText = await page.getByText(/Вы откликнулись на эту вакансию/i).count();
    const ok =
      /[?&]sent\b/i.test(afterUrl) ||
      /sent/i.test(afterClass) ||
      successText > 0 ||
      /#replied-id/i.test(afterUrl);

    if (!ok) {
      // Иногда форма перерисовывается — перечитаем body
      const body = await page.locator('body').innerText().catch(() => '');
      if (/Вы откликнулись|отклик отправлен|відгук надіслан/i.test(body)) {
        onLog('✓ Отклик отправлен (по тексту страницы)');
        return { status: 'sent', detail: 'sent (body text)', finalUrl: afterUrl };
      }
      throw new Error(
        `Не удалось подтвердить отправку. URL=${afterUrl} class=${afterClass.slice(0, 80)}`
      );
    }

    onLog(`✓ Отклик отправлен: ${afterUrl}`);
    return { status: 'sent', detail: 'sent', finalUrl: afterUrl };
  } finally {
    await context?.close().catch(() => null);
    await browser.close().catch(() => null);
  }
}

/**
 * Полный пайплайн кнопки «Ответить» (только DOU):
 * 1) сгенерировать CV/PDF (если ещё нет или regenerate)
 * 2) отправить отклик на jobs.dou.ua с вложением PDF
 *
 * @param {object} opts
 * @param {string} opts.url
 * @param {string} [opts.title]
 * @param {string} [opts.company]
 * @param {string} [opts.template='auto']
 * @param {string} [opts.prompt='auto']
 * @param {boolean} [opts.regenerate=false] — всегда пересобрать PDF
 * @param {function} [opts.onLog]
 */
export async function applyDouVacancy(opts = {}) {
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  const rawUrl = String(opts.url || '').trim();
  if (!rawUrl) throw new Error('url required');
  if (!isDouVacancyUrl(rawUrl)) {
    throw new Error('Автоотклик пока только для DOU (jobs.dou.ua/…/vacancies/…)');
  }
  if (!hasBrowserSession('DOU')) {
    throw new Error(
      'Нет browser-сессии DOU. Зайдите в Admin → Settings → логин DOU, затем повторите.'
    );
  }

  const url = normalizeDouVacancyUrl(rawUrl);
  const title = opts.title != null ? String(opts.title) : '';
  const company = opts.company != null ? String(opts.company) : '';
  const template = String(opts.template || 'auto').toLowerCase();
  const prompt = String(opts.prompt || 'auto').toLowerCase();
  const regenerate = Boolean(opts.regenerate);

  // ——— 1) CV / PDF ———
  let entry = getCvForUrl(rawUrl) || getCvForUrl(url);
  let pdfAbs = resolvePdfAbs(entry);
  let cvResult = null;

  if (!pdfAbs || regenerate) {
    if (!getApiKey()) {
      throw new Error('OPENROUTER_API_KEY missing in .env (нужен для генерации CV)');
    }
    onLog(
      pdfAbs
        ? 'Перегенерация CV/PDF…'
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
    // Сохраняем в store (как кнопка CV)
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
    // дублируем ключ без utm — чтобы найти PDF и по каноническому URL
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
    onLog(`Использую готовый PDF: ${entry.pdf}`);
  }

  if (!pdfAbs) {
    throw new Error('PDF не найден на диске после генерации');
  }

  // ——— 2) Отправка на DOU ———
  const coverLetter = buildCoverLetter({
    title: title || entry?.title || '',
    company: company || entry?.company || '',
  });
  const apply = await submitDouReplyForm({
    url,
    pdfAbs,
    coverLetter,
    onLog,
  });

  const applyMeta = {
    appliedAt: new Date().toISOString(),
    applyStatus: apply.status,
    applyPortal: 'DOU',
    applyDetail: apply.detail || null,
    applyFinalUrl: apply.finalUrl || null,
  };
  // Пишем метку отклика в store (не затирая pdf/html)
  setCvForUrl(rawUrl, {
    pdf: entry?.pdf,
    html: entry?.html,
    ...applyMeta,
  });
  if (url !== rawUrl) {
    setCvForUrl(url, { pdf: entry?.pdf, html: entry?.html, ...applyMeta });
  }

  if (apply.status === 'external') {
    const err = new Error(apply.detail || 'external ATS');
    err.code = 'external';
    err.apply = apply;
    err.cv = cvResult || { pdf: entry?.pdf };
    throw err;
  }

  return {
    portal: 'DOU',
    url: rawUrl,
    canonicalUrl: url,
    apply,
    pdf: entry?.pdf || cvResult?.pdf || null,
    html: entry?.html || cvResult?.html || null,
    regenerated: Boolean(cvResult),
    cv: cvResult,
  };
}
