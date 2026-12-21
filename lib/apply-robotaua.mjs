/**
 * Автоотклик на Robota.ua (robota.ua / rabota.ua): Playwright + browser-сессия.
 *
 * UI:
 *   vacancy page → «Відгукнутись» → /company…/vacancy{id}/apply?newApply=true
 *   → radio резюме из кабинета (або #inputFile)
 *   → опционально «Додати супровідний лист»
 *   → «Продовжити» → /thanks-for-apply («Відгук успішно відправлений!»)
 *   Также есть «Відгукнутись в 1 клік» на карточке — быстрее, без письма.
 *
 * Локальный PDF — архив / fallback upload через #inputFile.
 * Зависимости: data/auth/RobotaUa-storage.json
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

/** robota.ua|rabota.ua …/vacancy{id} */
export function isRobotaUaVacancyUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return /(^|\.)(robota|rabota)\.ua$/i.test(u.hostname) && /\/vacancy\d+/i.test(u.pathname);
  } catch {
    return false;
  }
}

export function normalizeRobotaUaVacancyUrl(url) {
  const u = new URL(String(url || '').trim());
  u.hash = '';
  // канон: robota.ua без /ua/ префикса и без apply/thanks
  u.hostname = u.hostname.replace(/^www\./i, '').replace(/rabota\.ua$/i, 'robota.ua');
  u.pathname = u.pathname
    .replace(/^\/ua\//i, '/')
    .replace(/\/(apply|thanks-for-apply).*$/i, '');
  if (!u.pathname.endsWith('/')) {
    // vacancy URLs обычно без trailing slash — оставим как есть после strip
  }
  ['utm_source', 'utm_medium', 'utm_campaign', 'ref', 'cre', 'pos', 'newApply'].forEach((k) =>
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

async function submitRobotaUaApplyForm({ url, coverLetter, pdfAbs = null, onLog = () => {} }) {
  const auth = resolvePlaywrightAuth('RobotaUa');
  if (auth.via !== 'storageState') {
    throw new Error(
      'Нет сессии Robota.ua. Admin → Settings → браузерный логин Robota.ua.'
    );
  }

  onLog('Playwright: Chrome + RobotaUa storageState…');
  const browser = await launchChromium({ channel: 'chrome', headless: true });
  let context;
  try {
    context = await browser.newContext({
      storageState: auth.storageState,
      locale: 'uk-UA',
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    const applyUrl = url.replace(/\/?$/, '') + '/apply?newApply=true';
    onLog(`Открываю ${applyUrl}`);
    await page.goto(applyUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await new Promise((r) => setTimeout(r, 1000));

    if (/\/login|\/my\/login/i.test(page.url())) {
      return {
        status: 'login',
        detail: 'Robota.ua требует вход. Settings → логин Robota.ua.',
        finalUrl: page.url(),
      };
    }

    // Уже откликались → иногда сразу thanks или текст на vacancy
    if (/thanks-for-apply/i.test(page.url())) {
      onLog('✓ Уже на thanks-for-apply (повтор / already)');
      return { status: 'already', detail: 'thanks page', finalUrl: page.url() };
    }
    const body0 = await page.locator('body').innerText().catch(() => '');
    if (/ви вже відгукувались|уже откликались|відгук вже|already applied/i.test(body0)) {
      return { status: 'already', detail: 'already applied', finalUrl: page.url() };
    }

    // Нет radio и нет file — чаще всего протухшая сессия / редирект на логин-форму SPA
    const radios = page.locator('input[type="radio"]');
    let n = await radios.count();
    if (n === 0) {
      await new Promise((r) => setTimeout(r, 1500));
      n = await radios.count();
    }
    const bodyLogin = await page.locator('body').innerText().catch(() => '');
    if (
      n === 0 &&
      (/увійти|войти|log in|sign in|телефон|пароль/i.test(bodyLogin.slice(0, 800)) ||
        !(await page.locator('#inputFile, input[type="file"]').count()))
    ) {
      return {
        status: 'login',
        detail:
          'Сессия Robota.ua не активна (нет списка резюме). Settings → Войти в браузере (Robota.ua).',
        finalUrl: page.url(),
      };
    }

    // Выбор резюме (AI / DevOps предпочтительно)
    let resumeUsed = '';
    if (n > 0) {
      let picked = false;
      for (let i = 0; i < n; i++) {
        const r = radios.nth(i);
        const label = (
          (await r.evaluate((el) => {
            let p = el.parentElement;
            for (let d = 0; d < 5 && p; d++, p = p.parentElement) {
              const t = (p.innerText || '').trim();
              if (t && t.length < 200) return t;
            }
            return '';
          }).catch(() => '')) || ''
        ).replace(/\s+/g, ' ');
        if (/AI Engineer|Devops|DevOps|Backend|PHP|Python/i.test(label)) {
          await r.check({ force: true }).catch(() => r.click({ force: true }));
          resumeUsed = label.slice(0, 100);
          picked = true;
          break;
        }
      }
      if (!picked) {
        await radios.first().check({ force: true }).catch(() => radios.first().click({ force: true }));
        resumeUsed = 'profile resume #1';
      }
      onLog(`Резюме Robota: ${resumeUsed.slice(0, 80)}`);
    } else if (pdfAbs) {
      onLog('Нет radio — загружаю локальный PDF в #inputFile…');
      const file = page.locator('#inputFile, input[type="file"]').first();
      await file.setInputFiles(pdfAbs);
      resumeUsed = pdfAbs.replace(/^.*[\\/]/, '');
    } else {
      throw new Error('На Robota.ua нет резюме в кабинете и нет локального PDF');
    }

    // Супровідний лист — клик по тексту/чекбоксу, затем textarea если появится
    const coverToggle = page.getByText(/Додати супровідний лист|Add cover letter/i).first();
    if (await coverToggle.count()) {
      await coverToggle.click().catch(() => null);
      await new Promise((r) => setTimeout(r, 400));
    }
    const ta = page.locator('textarea').first();
    if (await ta.count()) {
      onLog('Заполняю супровідний лист…');
      await ta.fill(coverLetter);
    } else {
      onLog('⚠ Cover letter UI не раскрылся — отправка без письма (как «1 клік»)');
    }

    const cont = page
      .locator('button')
      .filter({ hasText: /^(Продовжити|Continue|Надіслати|Відгукнутись|Отправить)$/i })
      .first();
    if (!(await cont.count())) {
      throw new Error('Кнопка «Продовжити» / отправки не найдена');
    }

    onLog(`Жму «${((await cont.innerText().catch(() => '')) || 'Продовжити').trim()}»…`);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null),
      cont.click(),
    ]);
    await new Promise((r) => setTimeout(r, 1000));

    const afterUrl = page.url();
    const body = await page.locator('body').innerText().catch(() => '');
    const ok =
      /thanks-for-apply/i.test(afterUrl) ||
      /відгук успішно|отклик успешно|successfully (sent|applied)|дякуємо за відгук/i.test(body);

    if (!ok) {
      throw new Error(
        `Не подтверждена отправка Robota. URL=${afterUrl} hint=${body.slice(0, 160).replace(/\s+/g, ' ')}`
      );
    }

    onLog('✓ Отклик Robota.ua отправлен');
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

export async function applyRobotaUaVacancy(opts = {}) {
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  const rawUrl = String(opts.url || '').trim();
  if (!rawUrl) throw new Error('url required');
  if (!isRobotaUaVacancyUrl(rawUrl)) {
    throw new Error('Автоотклик Robota только для robota.ua|rabota.ua …/vacancy{id}');
  }
  if (!hasBrowserSession('RobotaUa')) {
    throw new Error(
      'Нет browser-сессии Robota.ua. Admin → Settings → логин Robota.ua, затем повторите.'
    );
  }

  const url = normalizeRobotaUaVacancyUrl(rawUrl);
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
    onLog('⚠ Robota: в відгук уходит резюме из кабинета (radio); PDF — архив/fallback.');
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
  const apply = await submitRobotaUaApplyForm({
    url,
    coverLetter,
    pdfAbs,
    onLog,
  });

  const applyMeta = {
    appliedAt: new Date().toISOString(),
    applyStatus: apply.status,
    applyPortal: 'RobotaUa',
    applyDetail: apply.detail || null,
    applyFinalUrl: apply.finalUrl || null,
    applyResumeUsed: apply.resumeUsed || null,
  };
  setCvForUrl(rawUrl, { pdf: entry?.pdf, html: entry?.html, ...applyMeta });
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
    portal: 'RobotaUa',
    url: rawUrl,
    canonicalUrl: url,
    apply,
    pdf: entry?.pdf || cvResult?.pdf || null,
    html: entry?.html || cvResult?.html || null,
    regenerated: Boolean(cvResult),
    cv: cvResult,
  };
}
