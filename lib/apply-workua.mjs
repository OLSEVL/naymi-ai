/**
 * Автоотклик на Work.ua: Playwright + browser-сессия (часто нужен Cloudflare cf_clearance).
 *
 * UI:
 *   button «Відгукнутися» → ?modal=send-resume
 *   form: radio[name=resume] (резюме из кабинета)
 *         checkbox[name=addDescription] → textarea#description (до 1000)
 *         button «Надіслати»
 *
 * Локальный PDF (tailor) — архив; на Work.ua уходит выбранное резюме профиля
 * (или вкладка «Завантажити резюме», если профильных нет).
 *
 * Зависимости: data/auth/WorkUa-storage.json (Settings → логин Work.ua, пройти CF).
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

/** URL вакансии Work.ua: work.ua/jobs/{id}/ */
export function isWorkUaVacancyUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return /(^|\.)work\.ua$/i.test(u.hostname) && /\/jobs\/\d+/i.test(u.pathname);
  } catch {
    return false;
  }
}

/** Канонический URL без modal/utm. */
export function normalizeWorkUaVacancyUrl(url) {
  const u = new URL(String(url || '').trim());
  u.hash = '';
  u.hostname = 'www.work.ua';
  ['utm_source', 'utm_medium', 'utm_campaign', 'modal', 'ref'].forEach((k) =>
    u.searchParams.delete(k)
  );
  // нормализуем путь со слешем
  if (!u.pathname.endsWith('/')) u.pathname += '/';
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
  // Work.ua: textarea maxlength=1000
  const text =
    `Вітаю!\n\nМене звати ${name}. Відгукуюся на вакансію «${role}»${coBit}. ` +
    `Резюме додаю. Буду радий обговорити деталі.` +
    headBit +
    `\n\nЗ повагою,\n${name}`;
  return text.slice(0, 1000);
}

function resolvePdfAbs(entry) {
  if (!entry?.pdf) return null;
  const base = String(entry.pdf).replace(/^.*[\\/]/, '');
  if (!base || base.includes('..')) return null;
  const abs = join(OUTPUT_DIR, base);
  return existsSync(abs) ? abs : null;
}

/** Cloudflare / challenge на странице. */
async function isCloudflareChallenge(page) {
  const title = (await page.title().catch(() => '')) || '';
  const url = page.url();
  if (/just a moment|трохи зачекайте|один момент|checking your browser/i.test(title)) return true;
  if (/cdn-cgi\/challenge|challenges\.cloudflare/i.test(url)) return true;
  const hint = await page.locator('body').innerText().catch(() => '');
  return /перевірка надійності|cf-browser-verification|turnstile|just a moment/i.test(
    String(hint).slice(0, 600)
  );
}

/**
 * @returns {{ status: 'sent'|'already'|'login'|'cf'|'error', detail?: string, finalUrl?: string, resumeUsed?: string }}
 */
async function submitWorkUaApplyForm({ url, coverLetter, pdfAbs = null, onLog = () => {} }) {
  const auth = resolvePlaywrightAuth('WorkUa');
  if (auth.via !== 'storageState') {
    throw new Error(
      'Нет сессии Work.ua. Admin → Settings → браузерный логин Work.ua (пройти Cloudflare).'
    );
  }

  onLog('Playwright: Chrome + WorkUa storageState…');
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
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await new Promise((r) => setTimeout(r, 1200));

    if (await isCloudflareChallenge(page)) {
      return {
        status: 'cf',
        detail:
          'Cloudflare challenge на Work.ua. Settings → Войти в браузере (Work.ua), пройдите капчу, затем повторите «Ответить».',
        finalUrl: page.url(),
      };
    }

    if (/\/jobseeker\/login|\/login/i.test(page.url())) {
      return {
        status: 'login',
        detail: 'Work.ua требует вход. Settings → логин Work.ua.',
        finalUrl: page.url(),
      };
    }

    const body0 = await page.locator('body').innerText().catch(() => '');
    if (/ви вже відгукувались|уже откликались|резюме надіслано|отклик отправлен|you have already applied/i.test(body0)) {
      onLog('✓ Уже откликались (Work.ua)');
      return { status: 'already', detail: 'already applied', finalUrl: page.url() };
    }

    // Открыть модалку send-resume
    const applyBtn = page
      .locator('button, a')
      .filter({ hasText: /^(Відгукнутися|Откликнуться|Send resume|Apply)$/i })
      .first();
    if (!(await applyBtn.count())) {
      // Возможно уже ?modal=send-resume
      if (!/[?&]modal=send-resume/i.test(page.url())) {
        throw new Error('Кнопка «Відгукнутися» не найдена на Work.ua');
      }
    } else {
      onLog('Клик «Відгукнутися»…');
      await applyBtn.click();
      await new Promise((r) => setTimeout(r, 800));
    }

    // Ждём модалку / форму с radio resume
    const resumeRadio = page.locator('input[type="radio"][name="resume"]').first();
    const uploadTab = page.getByRole('button', { name: /Завантажити резюме|Upload resume/i }).first();
    try {
      await Promise.race([
        resumeRadio.waitFor({ state: 'attached', timeout: 15000 }),
        uploadTab.waitFor({ state: 'visible', timeout: 15000 }),
      ]);
    } catch {
      if (await isCloudflareChallenge(page)) {
        return {
          status: 'cf',
          detail: 'Cloudflare при открытии формы отклика Work.ua. Обновите browser-сессию.',
          finalUrl: page.url(),
        };
      }
      throw new Error('Форма send-resume не появилась (нет резюме в кабинете или другой UI)');
    }

    let resumeUsed = '';
    const radioCount = await page.locator('input[type="radio"][name="resume"]').count();
    if (radioCount > 0) {
      // Предпочитаем AI / DevOps / Backend в подписи, иначе первый
      const radios = page.locator('input[type="radio"][name="resume"]');
      let picked = false;
      for (let i = 0; i < radioCount; i++) {
        const r = radios.nth(i);
        const label = (
          (await r.evaluate((el) => {
            const lab = el.closest('label') || el.parentElement;
            return (lab && lab.innerText) || '';
          }).catch(() => '')) || ''
        ).replace(/\s+/g, ' ');
        if (/AI|DevOps|Backend|PHP|Python|engineer|інженер|програм/i.test(label)) {
          await r.check({ force: true }).catch(() => r.click({ force: true }));
          resumeUsed = label.slice(0, 120);
          picked = true;
          break;
        }
      }
      if (!picked) {
        const r0 = radios.first();
        await r0.check({ force: true }).catch(() => r0.click({ force: true }));
        resumeUsed = (
          (await r0.evaluate((el) => (el.closest('label') || el.parentElement)?.innerText || '')
            .catch(() => '')) || 'profile resume'
        )
          .replace(/\s+/g, ' ')
          .slice(0, 120);
      }
      onLog(`Резюме профиля Work.ua: ${resumeUsed.slice(0, 80)}`);
    } else if (pdfAbs && (await uploadTab.count())) {
      // Нет сохранённых — пробуем загрузить наш PDF
      onLog('Нет резюме в кабинете — вкладка «Завантажити резюме» + локальный PDF…');
      await uploadTab.click();
      await new Promise((r) => setTimeout(r, 400));
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.waitFor({ state: 'attached', timeout: 10000 });
      await fileInput.setInputFiles(pdfAbs);
      resumeUsed = pdfAbs.replace(/^.*[\\/]/, '');
      onLog(`Загружен файл: ${resumeUsed}`);
    } else {
      throw new Error(
        'На Work.ua нет сохранённого резюме. Добавьте CV в кабинете или повторите с готовым локальным PDF.'
      );
    }

    // Сопроводительный текст
    const addDesc = page.locator('input[name="addDescription"]').first();
    if (await addDesc.count()) {
      const checked = await addDesc.isChecked().catch(() => false);
      if (!checked) {
        await addDesc.check({ force: true }).catch(() => addDesc.click({ force: true }));
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    const desc = page.locator('#description, textarea[name="description"]').first();
    if (await desc.count()) {
      onLog('Заполняю супровідний текст…');
      await desc.fill(coverLetter);
    } else {
      onLog('⚠ textarea description не найдена — отправляю без письма');
    }

    const submit = page
      .locator('button[type="submit"], button')
      .filter({ hasText: /^(Надіслати|Отправить|Send)$/i })
      .first();
    if (!(await submit.count())) {
      throw new Error('Кнопка «Надіслати» не найдена');
    }

    onLog('Жму «Надіслати»…');
    await submit.click();
    await new Promise((r) => setTimeout(r, 1500));

    const afterUrl = page.url();
    const body = await page.locator('body').innerText().catch(() => '');
    const ok =
      /резюме надіслано|відгук надіслан|отклик отправлен|successfully sent|дякуємо за відгук|спасибо за отклик/i.test(
        body
      ) ||
      (await page.getByText(/надіслано|отправлено|sent/i).count()) > 0;

    // Модалка закрылась без явного текста — тоже ок, если radio пропал
    const stillModal = /modal=send-resume/i.test(afterUrl) && (await resumeRadio.count()) > 0;
    if (!ok && stillModal) {
      throw new Error(
        `Не подтверждена отправка Work.ua. URL=${afterUrl} hint=${body.slice(0, 160).replace(/\s+/g, ' ')}`
      );
    }

    onLog(`✓ Отклик Work.ua отправлен${resumeUsed ? ` · ${resumeUsed.slice(0, 50)}` : ''}`);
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

export async function applyWorkUaVacancy(opts = {}) {
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  const rawUrl = String(opts.url || '').trim();
  if (!rawUrl) throw new Error('url required');
  if (!isWorkUaVacancyUrl(rawUrl)) {
    throw new Error('Автоотклик Work.ua только для work.ua/jobs/{id}/');
  }
  if (!hasBrowserSession('WorkUa')) {
    throw new Error(
      'Нет browser-сессии Work.ua. Admin → Settings → логин Work.ua (Cloudflare), затем повторите.'
    );
  }

  const url = normalizeWorkUaVacancyUrl(rawUrl);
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
    onLog(
      '⚠ Work.ua: в відгук уходит резюме из кабинета (radio), не этот PDF — PDF для архива/fallback upload.'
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
  const apply = await submitWorkUaApplyForm({
    url,
    coverLetter,
    pdfAbs,
    onLog,
  });

  const applyMeta = {
    appliedAt: new Date().toISOString(),
    applyStatus: apply.status,
    applyPortal: 'WorkUa',
    applyDetail: apply.detail || null,
    applyFinalUrl: apply.finalUrl || null,
    applyResumeUsed: apply.resumeUsed || null,
  };
  setCvForUrl(rawUrl, { pdf: entry?.pdf, html: entry?.html, ...applyMeta });
  if (url !== rawUrl) {
    setCvForUrl(url, { pdf: entry?.pdf, html: entry?.html, ...applyMeta });
  }

  if (apply.status === 'login' || apply.status === 'cf') {
    const err = new Error(apply.detail || apply.status);
    err.code = apply.status === 'cf' ? 'login' : 'login';
    err.apply = apply;
    err.cv = cvResult || { pdf: entry?.pdf };
    throw err;
  }

  return {
    portal: 'WorkUa',
    url: rawUrl,
    canonicalUrl: url,
    apply,
    pdf: entry?.pdf || cvResult?.pdf || null,
    html: entry?.html || cvResult?.html || null,
    regenerated: Boolean(cvResult),
    cv: cvResult,
    note: 'Work.ua prefers a resume from the jobseeker cabinet; local PDF is archive/fallback upload.',
  };
}
