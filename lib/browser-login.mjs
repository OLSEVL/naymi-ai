/**
 * Браузерный логин порталов (Playwright headed) → storageState.
 *
 * Почему не только cookie paste:
 *   LinkedIn и др. часто требуют полный набор cookies (не один li_at).
 *   Один li_at → ERR_TOO_MANY_REDIRECTS. storageState сохраняет всю сессию.
 *
 * Файлы: data/auth/{PortalId}-storage.json (gitignore).
 * CLI: npm run login:portal -- LinkedIn
 * Admin: POST /api/portal-auth/browser-login { portalId }
 */
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUTH_DIR = join(ROOT, 'data', 'auth');

/**
 * Конфиг интерактивного логина по порталу.
 * successUrlRe — URL после успешного входа (не login/checkpoint).
 * cookieNames — хотя бы одна должна появиться в jar.
 */
export const BROWSER_LOGIN_PORTALS = {
  LinkedIn: {
    label: 'LinkedIn',
    loginUrl: 'https://www.linkedin.com/login',
    homeUrl: 'https://www.linkedin.com/feed/',
    successUrlRe: /linkedin\.com\/(feed|jobs|in\/|mynetwork|messaging)/i,
    cookieNames: ['li_at'],
    domains: ['.linkedin.com', 'www.linkedin.com', 'ua.linkedin.com'],
  },
  Djinni: {
    label: 'Djinni',
    loginUrl: 'https://djinni.co/login',
    homeUrl: 'https://djinni.co/my/dashboard/',
    successUrlRe: /djinni\.co\/(my|jobs|home)/i,
    cookieNames: ['sessionid', 'csrftoken', 'dj_session'],
    domains: ['.djinni.co', 'djinni.co'],
    // «Ответить»: message + CV из профиля (select cv_file_upload_id)
    hint: 'Войдите на djinni.co (кандидат). После входа сессия → data/auth/Djinni-storage.json. Для «Ответить» нужно резюме в профиле Djinni.',
  },
  DOU: {
    label: 'DOU',
    loginUrl: 'https://dou.ua/login/',
    homeUrl: 'https://jobs.dou.ua/',
    successUrlRe: /dou\.ua\/(?!login)/i,
    cookieNames: ['sessionid', 'csrftoken', 'dou'],
    domains: ['.dou.ua', 'dou.ua', 'jobs.dou.ua'],
  },
  WorkUa: {
    label: 'Work.ua',
    // Сразу листинг с CF: пользователь проходит капчу (и опционально логин).
    // Guest без cf_clearance → 403 на /jobs-* при скане.
    loginUrl: 'https://www.work.ua/jobs-php/',
    homeUrl: 'https://www.work.ua/jobseeker/my/',
    successUrlRe: /work\.ua\/(jobseeker\/my|jobs)/i,
    cookieNames: ['cf_clearance', 'PHPSESSID', 'sid', 'auth', '__cf_bm'],
    domains: ['.work.ua', 'www.work.ua'],
    /** Успех = страница без challenge И (вакансии на экране ИЛИ логин/cf cookie). */
    captchaOrLogin: true,
    hint: 'В Chrome пройдите капчу Cloudflare и войдите как соискатель. Сессия → data/auth/WorkUa-storage.json. Нужна для скана и кнопки «Ответить».',
  },
  RobotaUa: {
    label: 'Robota.ua',
    loginUrl: 'https://robota.ua/my/login',
    homeUrl: 'https://robota.ua/my',
    successUrlRe: /robota\.ua\/(my|ua)(?!.*login)/i,
    cookieNames: ['token', 'refreshToken', 'PHPSESSID', 'auth'],
    domains: ['.robota.ua', 'robota.ua', '.rabota.ua', 'rabota.ua'],
  },
  // Jobico — автоотклик «Ответить» (Apply Now → cover + profile resume)
  Jobico: {
    label: 'Jobico',
    loginUrl: 'https://jobico.io/en/login',
    homeUrl: 'https://jobico.io/en/jobs',
    successUrlRe: /jobico\.io\/(en\/)?(jobs|messages|profile|settings|dashboard)/i,
    cookieNames: ['session', 'sessionToken', 'token', 'auth', 'next-auth.session-token', '__Secure-next-auth.session-token'],
    domains: ['.jobico.io', 'jobico.io', 'www.jobico.io'],
    hint: 'Войдите на jobico.io (кандидат). После входа сессия → data/auth/Jobico-storage.json. Для Apply нужно резюме в профиле Jobico.',
  },
  // Remote.co — Akamai часто 403 без «живой» сессии браузера (профиль Oleg)
  RemoteCo: {
    label: 'Remote.co',
    loginUrl: 'https://remote.co/login',
    homeUrl: 'https://remote.co/remote-jobs/',
    successUrlRe: /remote\.co\/(remote-jobs|my-account|account|dashboard|login)/i,
    cookieNames: ['wordpress_logged_in', 'wordpress_sec', 'PHPSESSID', 'ak_bmsc', 'bm_sv', 'bm_mi'],
    domains: ['.remote.co', 'remote.co', 'www.remote.co'],
    // Успех = либо логин, либо листинг вакансий без Access Denied (Akamai)
    captchaOrLogin: true,
    hint: 'В вашем Chrome (Oleg) откроется remote.co/login. Войдите или просто дождитесь списка вакансий без Access Denied — сессия → data/auth/RemoteCo-storage.json.',
  },
  // Happy Monday — публичный feed без ключа; сессия нужна для кабинета / будущих откликов
  HappyMonday: {
    label: 'Happy Monday',
    loginUrl: 'https://happymonday.ua/login',
    homeUrl: 'https://happymonday.ua/profile/edit',
    successUrlRe: /happymonday\.ua\/(profile|flow|jobs|cabinet|my)(?!.*login)/i,
    cookieNames: [
      'wordpress_logged_in',
      'wordpress_sec',
      'PHPSESSID',
      'hm_session',
      'wordpress_logged_in_',
    ],
    domains: ['.happymonday.ua', 'happymonday.ua', 'www.happymonday.ua'],
    hint: 'Войдите на happymonday.ua/login. После входа сессия → data/auth/HappyMonday-storage.json.',
  },
};

/** Путь к файлу storageState портала. */
export function getStorageStatePath(portalId) {
  return join(AUTH_DIR, `${portalId}-storage.json`);
}

/** Есть ли сохранённая браузерная сессия. */
export function hasBrowserSession(portalId) {
  const p = getStorageStatePath(portalId);
  if (!existsSync(p)) return false;
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'));
    return Array.isArray(raw?.cookies) && raw.cookies.length > 0;
  } catch {
    return false;
  }
}

/** Метаданные сессии для Admin UI (без секретов). */
export function getBrowserSessionInfo(portalId) {
  const path = getStorageStatePath(portalId);
  if (!existsSync(path)) {
    return { portalId, set: false, path, cookies: 0, mtime: null };
  }
  try {
    const st = statSync(path);
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    const cookies = Array.isArray(raw?.cookies) ? raw.cookies.length : 0;
    const names = (raw?.cookies || []).map((c) => c.name).slice(0, 12);
    return {
      portalId,
      set: cookies > 0,
      path,
      cookies,
      names,
      mtime: st.mtime.toISOString(),
      ageHours: Math.round((Date.now() - st.mtimeMs) / 3600000),
    };
  } catch {
    return { portalId, set: false, path, cookies: 0, mtime: null };
  }
}

/** Статус browser-сессий всех порталов. */
export function getAllBrowserSessionStatus() {
  const out = {};
  for (const id of Object.keys(BROWSER_LOGIN_PORTALS)) {
    out[id] = getBrowserSessionInfo(id);
  }
  return out;
}

/** Удалить сохранённую сессию. */
export function clearBrowserSession(portalId) {
  const p = getStorageStatePath(portalId);
  if (existsSync(p)) unlinkSync(p);
  return { ok: true, portalId };
}

/**
 * Cookie header из storageState (для fetch RSS/API).
 * Берём cookies, чьи domain совпадают с порталом.
 */
export function storageStateToCookieHeader(portalId) {
  const path = getStorageStatePath(portalId);
  if (!existsSync(path)) return '';
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return '';
  }
  const meta = BROWSER_LOGIN_PORTALS[portalId];
  const domains = meta?.domains || [];
  const parts = [];
  const seen = new Set();
  for (const c of raw.cookies || []) {
    const dom = String(c.domain || '');
    const match =
      !domains.length ||
      domains.some((d) => dom === d || dom.endsWith(d.replace(/^\./, '')) || dom.includes(d.replace(/^\./, '')));
    if (!match) continue;
    if (seen.has(c.name)) continue;
    seen.add(c.name);
    parts.push(`${c.name}=${c.value}`);
  }
  return parts.join('; ');
}

/** Playwright cookies из storageState (или null если файла нет). */
export function getStorageStateCookies(portalId) {
  const path = getStorageStatePath(portalId);
  if (!existsSync(path)) return null;
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(raw?.cookies) ? raw.cookies : null;
  } catch {
    return null;
  }
}

/**
 * Опции для browser.newContext — приоритет storageState над pasted cookies.
 * @returns {{ storageState?: string, cookies?: object[] }}
 */
export function resolvePlaywrightAuth(portalId, pastedCookies = []) {
  if (hasBrowserSession(portalId)) {
    return { storageState: getStorageStatePath(portalId), via: 'storageState' };
  }
  if (pastedCookies?.length) {
    return { cookies: pastedCookies, via: 'paste' };
  }
  return { via: 'guest' };
}

/** Блокировка: один headed-login за раз. */
let loginInFlight = null;
/** Активный Playwright context — чтобы force/cancel мог закрыть окно. */
let loginContext = null;
/** CDP Browser (если attach к живому Chrome) — close = disconnect, окна юзера живы. */
let loginBrowser = null;
/** 'disconnect' = CDP к существующему Chrome; 'close' = мы сами запустили persistent. */
let loginCloseMode = 'close';

/** Какой портал сейчас в headed-login (или null). */
export function getBrowserLoginInFlight() {
  return loginInFlight;
}

/**
 * Принудительно сбросить «залипший» логин.
 * CDP-режим: только отсоединяем Playwright — ваш Chrome с профилем Oleg не закрываем.
 * Persistent: закрываем запущенный нами context.
 */
export async function cancelBrowserLogin(reason = 'cancelled') {
  const was = loginInFlight;
  loginInFlight = null;
  const mode = loginCloseMode;
  const browser = loginBrowser;
  const ctx = loginContext;
  loginBrowser = null;
  loginContext = null;
  loginCloseMode = 'close';
  if (mode === 'disconnect') {
    // Не закрываем вкладки пользователя — только CDP-сессию
    if (browser) await browser.close().catch(() => null);
  } else if (ctx) {
    await ctx.close().catch(() => null);
  }
  return { ok: true, cancelled: was, reason: String(reason || 'cancelled'), closeMode: mode };
}

/**
 * Открыть headed Chrome, пользователь логинится вручную (2FA ок),
 * затем сохраняем полный storageState.
 *
 * @param {string} portalId
 * @param {{ timeoutMs?: number, force?: boolean }} [opts]
 */
export async function loginPortalInteractive(portalId, opts = {}) {
  const meta = BROWSER_LOGIN_PORTALS[portalId];
  if (!meta) throw new Error(`Неизвестный портал: ${portalId}`);
  if (loginInFlight) {
    // force=true — сорвать предыдущий (часто «кнопка не работает» = lock + второе нажатие)
    if (opts.force) {
      console.warn(
        `[browser-login] force: сбрасываем in-flight=${loginInFlight} → старт ${portalId}`
      );
      await cancelBrowserLogin('force-restart');
    } else {
      throw new Error(
        `Уже идёт логин: ${loginInFlight}. Дождитесь завершения или нажмите «Отменить логин» / force.`
      );
    }
  }

  const timeoutMs = Number(opts.timeoutMs || 5 * 60 * 1000);
  loginInFlight = portalId;

  mkdirSync(AUTH_DIR, { recursive: true });
  const outPath = getStorageStatePath(portalId);

  /**
   * Цель: тот же Chrome, в котором вы работаете (профиль «Oleg» = Profile 3),
   * а не пустое окно Playwright.
   *
   * Порядок:
   *   1) CDP attach к уже запущенному Chrome (channel «chrome» / порт)
   *   2) launchPersistentContext с User Data + Profile 3 (если Chrome закрыт)
   *   3) CHROME_LOGIN_FALLBACK=1 → старый пустой naymi-профиль (только escape hatch)
   */
  const {
    connectExistingChromeCDP,
    launchOlegChromePersistent,
    launchSystemChromePersistent,
    resolveSystemChromePath,
    resolveChromeUserDataDir,
    resolveChromeProfileDirectory,
    listChromeProfiles,
    isChromeProfileBusyError,
  } = await import('./playwright-launch.mjs');

  const chromePath = resolveSystemChromePath();
  if (!chromePath) {
    throw new Error(
      'Не найден chrome.exe. Ожидается C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe (или CHROME_PATH).'
    );
  }

  const realUserData = resolveChromeUserDataDir();
  const profileDirectory = resolveChromeProfileDirectory(realUserData);
  const profileMeta = listChromeProfiles(realUserData).find((p) => p.dir === profileDirectory);

  console.log(
    `[browser-login] ${portalId}: цель = профиль «${profileMeta?.name || profileMeta?.gaia || 'Oleg'}»` +
      ` (${profileDirectory})\n  chrome.exe=${chromePath}\n  userData=${realUserData || '(none)'}`
  );

  let launched = null;
  let lockHint = '';

  // 1) Живой Chrome (предпочтительно) — вкладка откроется в вашем окне
  launched = await connectExistingChromeCDP({ timeoutMs: 8000 });
  if (launched) {
    console.log(
      `[browser-login] ${portalId}: attached to existing Chrome via CDP (${launched.endpoint})`
    );
  }

  // 2) Chrome закрыт → поднимаем тот же User Data + Oleg
  if (!launched) {
    try {
      launched = await launchOlegChromePersistent({ headless: false });
    } catch (err) {
      const busy = isChromeProfileBusyError(err);
      const allowFallback = /^(1|true|yes)$/i.test(
        String(process.env.CHROME_LOGIN_FALLBACK || '')
      );
      if (busy && allowFallback) {
        const fallbackUserData = join(AUTH_DIR, 'chrome-profiles', portalId);
        mkdirSync(fallbackUserData, { recursive: true });
        console.warn(
          `[browser-login] профиль занят → CHROME_LOGIN_FALLBACK → ${fallbackUserData}`
        );
        const fb = await launchSystemChromePersistent(fallbackUserData, {
          headless: false,
          profileDirectory: 'Default',
        });
        launched = {
          browser: null,
          context: fb.context,
          executablePath: fb.executablePath,
          userDataDir: fb.userDataDir,
          profileDirectory: 'Default',
          profileSource: 'naymi-fallback',
          closeMode: 'close',
        };
        lockHint =
          `Профиль «${profileMeta?.name || 'Oleg'}» был занят — открыт запасной naymi. ` +
          `Чтобы войти в вашем Chrome: chrome://inspect → Allow remote debugging, затем снова «Войти».`;
      } else if (busy) {
        throw new Error(
          `Профиль Chrome «${profileMeta?.name || 'Oleg'}» (${profileDirectory}) уже запущен, ` +
            `но CDP-подключение не удалось.\n` +
            `Сделайте одно из:\n` +
            `  1) В вашем Chrome откройте chrome://inspect/#remote-debugging → включите ` +
            `«Allow remote debugging for this browser instance», затем снова «Войти в браузере».\n` +
            `  2) Полностью закройте Chrome (включая иконку в трее) и повторите — откроется тот же профиль Oleg.\n` +
            `  3) Escape hatch: CHROME_LOGIN_FALLBACK=1 (пустое окно, не ваш профиль).`
        );
      } else {
        throw err;
      }
    }
  }

  const {
    context,
    browser,
    executablePath,
    userDataDir,
    profileSource,
    closeMode,
    profileDirectory: launchedProfileDir = profileDirectory,
  } = launched;

  loginContext = context;
  loginBrowser = browser || null;
  loginCloseMode = closeMode || 'close';
  console.log(
    `[browser-login] ${portalId}: exe=${executablePath} source=${profileSource}` +
      ` closeMode=${loginCloseMode} dir=${launchedProfileDir} userDataDir=${userDataDir}`
  );

  // Вкладка для логина:
  // - нельзя закрыть ВСЕ pages() и потом newPage() → у persistent Chrome бывает
  //   «Failed to open a new tab» и пустое окно;
  // - сначала берём/создаём рабочую page, потом подчищаем чужие about:blank.
  let page = context.pages()[0];
  if (!page) {
    try {
      page = await context.newPage();
    } catch (e) {
      throw new Error(
        `Chrome не открыл вкладку (${e?.message || e}). Закройте окна Playwright/Jobico Chrome и повторите.`
      );
    }
  } else {
    // Доп. вкладка предпочтительнее «чужой» restored-сессии — но если newPage падает, остаёмся на page
    try {
      const fresh = await context.newPage();
      page = fresh;
    } catch {
      console.warn('[browser-login] newPage failed — используем существующую вкладку');
    }
  }
  for (const p of context.pages()) {
    if (p === page) continue;
    const u = p.url();
    if (!u || u === 'about:blank' || u.startsWith('chrome://')) {
      await p.close().catch(() => null);
    }
  }

  /**
   * Надёжный переход на loginUrl портала.
   * 1) domcontentloaded (реальный HTML)
   * 2) при провале — commit + retry
   * 3) альтернативные URL (www / без /en) для Jobico и др.
   */
  async function gotoLoginReliable(targetPage, primaryUrl) {
    const candidates = [primaryUrl];
    try {
      const u = new URL(primaryUrl);
      const hostAlt =
        u.hostname.startsWith('www.')
          ? u.hostname.slice(4)
          : `www.${u.hostname}`;
      candidates.push(`${u.protocol}//${hostAlt}${u.pathname}${u.search}`);
      // Jobico: /en/login и /login оба отдают 200
      if (/\/en\/login\/?$/i.test(u.pathname)) {
        candidates.push(`${u.origin}/login`);
        candidates.push(`${u.protocol}//${hostAlt}/login`);
      }
    } catch {
      /* ignore */
    }
    const uniq = [...new Set(candidates)];
    let lastErr = null;
    for (const url of uniq) {
      for (const waitUntil of ['domcontentloaded', 'commit']) {
        try {
          console.log(`[browser-login] goto ${url} (${waitUntil})…`);
          const resp = await targetPage.goto(url, {
            waitUntil,
            timeout: 90000,
          });
          // Дать SPA/Next дорисовать форму
          await new Promise((r) => setTimeout(r, 800));
          const now = targetPage.url();
          const title = await targetPage.title().catch(() => '');
          const st =
            resp && typeof resp.status === 'function' ? resp.status() : '?';
          console.log(
            `[browser-login] landed status=${st} url=${now} title=${title.slice(0, 60)}`
          );
          if (now && now !== 'about:blank' && !now.startsWith('chrome://')) {
            return { ok: true, url: now, title };
          }
        } catch (e) {
          lastErr = e;
          console.warn(
            `[browser-login] goto fail ${url} (${waitUntil}): ${e?.message || e}`
          );
        }
      }
    }
    // Последний шанс — homeUrl портала (не чужой work.ua)
    const home = meta.homeUrl;
    if (home && !uniq.includes(home)) {
      try {
        await targetPage.goto(home, { waitUntil: 'domcontentloaded', timeout: 60000 });
        return { ok: true, url: targetPage.url(), title: await targetPage.title().catch(() => '') };
      } catch (e) {
        lastErr = e;
      }
    }
    throw new Error(
      `Не удалось открыть страницу входа ${meta.label} (${primaryUrl}). ` +
        `Окно пустое/about:blank. ${lastErr?.message || ''}`.trim()
    );
  }

  try {
    await gotoLoginReliable(page, meta.loginUrl);
    // Если всё ещё blank — явная ошибка (раньше «молчали» и ждали 5 мин)
    if (!page.url() || page.url() === 'about:blank') {
      throw new Error(
        `${meta.label}: после goto URL всё ещё about:blank. Проверьте сеть / антивирус / DNS.`
      );
    }

    const deadline = Date.now() + timeoutMs;
    let ok = false;
    while (Date.now() < deadline) {
      // Логин отменили через cancelBrowserLogin / force
      if (loginInFlight !== portalId) {
        throw new Error(`Логин ${meta.label} отменён`);
      }
      await new Promise((r) => setTimeout(r, 1200));
      const url = page.url();
      const title = await page.title().catch(() => '');
      const cookies = await context.cookies();
      const hasCookie = meta.cookieNames.some((name) =>
        cookies.some((c) => c.name === name && String(c.value || '').length > 8)
      );
      // Любая cookie на доменах портала (Jobico next-auth имена плавают)
      const domainHit = (meta.domains || []).some((d) => {
        const needle = String(d).replace(/^\./, '').toLowerCase();
        return cookies.some(
          (c) =>
            String(c.domain || '')
              .toLowerCase()
              .includes(needle) && String(c.value || '').length > 8
        );
      });
      const urlOk = meta.successUrlRe.test(url) && !/\/login|\/checkpoint|\/authwall|\/register/i.test(url);
      const challenge = /Трохи зачекайте|Just a moment|Attention Required|доступ до сайту тимчасово заборонено/i.test(
        title
      );

      if (meta.captchaOrLogin) {
        // Work.ua / Remote.co: ждём, пока антибот отпустит и появятся карточки ИЛИ логин
        const denied = /access denied|errors\.edgesuite|akamai/i.test(title + ' ' + url);
        let jobLinks = 0;
        try {
          // Work.ua: /jobs/… · Remote.co: /remote-jobs/cat/slug/
          jobLinks = await page.locator('a[href*="/jobs/"], a[href*="/remote-jobs/"]').count();
        } catch {
          jobLinks = 0;
        }
        if (!challenge && !denied && jobLinks >= 3) {
          ok = true;
          break;
        }
        if (!challenge && !denied && urlOk && (hasCookie || cookies.length > 3)) {
          ok = true;
          break;
        }
        continue;
      }

      // Обычные порталы: URL после входа + cookies (именные ИЛИ любые на domain)
      if (
        (urlOk && (hasCookie || domainHit || cookies.length > 2)) ||
        (hasCookie && !/\/login/i.test(url))
      ) {
        ok = true;
        break;
      }
    }

    if (!ok) {
      const hint = meta.hint ? ` ${meta.hint}` : '';
      throw new Error(
        `Таймаут ${Math.round(timeoutMs / 1000)}с: не дождались входа в ${meta.label}.${hint}`
      );
    }

    // Доп. пауза — cookies успевают дописаться после редиректа/капчи
    await new Promise((r) => setTimeout(r, 1500));
    // Home — только если не captcha-листинг (иначе можем снова словить CF)
    if (!meta.captchaOrLogin) {
      try {
        await page.goto(meta.homeUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await new Promise((r) => setTimeout(r, 1000));
      } catch {
        /* home опционален */
      }
    }

    // Снимок cookies/localStorage → data/auth/{Portal}-storage.json (для скана)
    await context.storageState({ path: outPath });
    const info = getBrowserSessionInfo(portalId);
    if (!info.set) {
      throw new Error(`Файл сессии пуст для ${meta.label}`);
    }
    const cf = (info.names || []).includes('cf_clearance');
    const profileName = profileMeta?.gaia || profileMeta?.name || launchedProfileDir;
    return {
      ok: true,
      portalId,
      label: meta.label,
      path: outPath,
      cookies: info.cookies,
      names: info.names,
      executablePath,
      userDataDir,
      profileDirectory: launchedProfileDir,
      profileName,
      profileSource,
      closeMode: loginCloseMode,
      message:
        `${meta.label}: сессия сохранена (${info.cookies} cookies` +
        (cf ? ', cf_clearance ✓' : '') +
        `).\nChrome: ${executablePath}\nПрофиль: ${profileName} (${launchedProfileDir}) · ${profileSource}` +
        (loginCloseMode === 'disconnect' ? ' · ваш Chrome остаётся открытым' : '') +
        `\nUser Data: ${userDataDir}` +
        (lockHint ? `\n⚠ ${lockHint}` : '') +
        `\nСкан UA / «Ответить» возьмут storage state.`,
    };
  } finally {
    if (loginInFlight === portalId) loginInFlight = null;
    if (loginContext === context) loginContext = null;
    if (loginBrowser === browser) loginBrowser = null;
    // CDP: disconnect (окна Oleg живы). Persistent: закрыть наш Chrome.
    if (loginCloseMode === 'disconnect') {
      if (browser) await browser.close().catch(() => {});
    } else {
      await context.close().catch(() => {});
    }
    loginCloseMode = 'close';
  }
}

/** CLI entry: node lib/browser-login.mjs LinkedIn */
async function mainCli() {
  const portalId = process.argv[2] || 'LinkedIn';
  if (portalId === '--status') {
    console.log(JSON.stringify(getAllBrowserSessionStatus(), null, 2));
    return;
  }
  if (portalId === '--clear') {
    const id = process.argv[3];
    if (!id) {
      console.error('Usage: --clear PortalId');
      process.exit(1);
    }
    console.log(clearBrowserSession(id));
    return;
  }
  console.log(`Откроется браузер для входа в ${portalId}. Войдите вручную (2FA ок)…`);
  const result = await loginPortalInteractive(portalId);
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mainCli().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
