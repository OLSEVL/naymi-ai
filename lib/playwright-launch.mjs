/**
 * Надёжный запуск Playwright Chromium.
 *
 * Cursor часто выставляет PLAYWRIGHT_BROWSERS_PATH на sandbox-кэш
 * (C:\Temp\cursor-sandbox-cache\...), где браузеров нет →
 * «Executable doesn't exist … chrome-headless-shell.exe».
 * Перед launch чиним путь или падаем на системный Chrome.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** Стандартный кэш Playwright у пользователя Windows/macOS/Linux. */
function defaultBrowsersDir() {
  if (process.platform === 'win32') {
    return path.join(homedir(), 'AppData', 'Local', 'ms-playwright');
  }
  if (process.platform === 'darwin') {
    return path.join(homedir(), 'Library', 'Caches', 'ms-playwright');
  }
  return path.join(homedir(), '.cache', 'ms-playwright');
}

/**
 * Если текущий PLAYWRIGHT_BROWSERS_PATH битый (sandbox / пустой) —
 * переключаем на пользовательский ms-playwright.
 */
export function ensurePlaywrightBrowsersPath() {
  const current = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const fallback = defaultBrowsersDir();

  // Нет env — Playwright сам найдёт default.
  if (!current) return { path: fallback, fixed: false };

  // Путь есть и похож на живой кэш — не трогаем.
  if (existsSync(current) && !/cursor-sandbox-cache/i.test(current)) {
    return { path: current, fixed: false };
  }

  // Sandbox или несуществующая папка → user cache.
  process.env.PLAYWRIGHT_BROWSERS_PATH = fallback;
  return { path: fallback, fixed: true, from: current };
}

/**
 * Путь к установленному Google Chrome (не Playwright Chromium / headless-shell).
 * Cloudflare часто режет bundled Chromium — для логина/капчи нужен системный Chrome.
 * Переопределение: CHROME_PATH или GOOGLE_CHROME_BIN.
 */
export function resolveSystemChromePath() {
  const fromEnv = [process.env.CHROME_PATH, process.env.GOOGLE_CHROME_BIN]
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  const candidates =
    process.platform === 'win32'
      ? [
          ...fromEnv,
          path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(
            process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)',
            'Google',
            'Chrome',
            'Application',
            'chrome.exe'
          ),
          path.join(homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        ]
      : process.platform === 'darwin'
        ? [
            ...fromEnv,
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          ]
        : [
            ...fromEnv,
            '/usr/bin/google-chrome-stable',
            '/usr/bin/google-chrome',
            '/usr/bin/chromium-browser',
          ];
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

/**
 * Каталог User Data обычного Google Chrome пользователя (Windows/macOS/Linux).
 * Переопределение: CHROME_USER_DATA_DIR.
 */
export function resolveChromeUserDataDir() {
  const fromEnv = String(process.env.CHROME_USER_DATA_DIR || '').trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  if (process.platform === 'win32') {
    const p = path.join(homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data');
    if (existsSync(p)) return p;
  } else if (process.platform === 'darwin') {
    const p = path.join(homedir(), 'Library', 'Application Support', 'Google', 'Chrome');
    if (existsSync(p)) return p;
  } else {
    const p = path.join(homedir(), '.config', 'google-chrome');
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * Список профилей из Local State: { dir, name, gaia, email }.
 * dir = «Default» / «Profile 3» (аргумент --profile-directory).
 */
export function listChromeProfiles(userDataDir = resolveChromeUserDataDir()) {
  if (!userDataDir) return [];
  const localStatePath = path.join(userDataDir, 'Local State');
  if (!existsSync(localStatePath)) return [];
  try {
    const j = JSON.parse(readFileSync(localStatePath, 'utf8'));
    const cache = j.profile?.info_cache || {};
    return Object.entries(cache).map(([dir, meta]) => ({
      dir,
      name: String(meta?.name || '').trim(),
      gaia: String(meta?.gaia_name || '').trim(),
      email: String(meta?.user_name || meta?.gaia_id || '').trim(),
      path: path.join(userDataDir, dir),
    }));
  } catch {
    return [];
  }
}

/**
 * Найти --profile-directory по имени («Oleg S») или явному dir («Profile 3»).
 *
 * Приоритет:
 *   1) CHROME_PROFILE_DIRECTORY (Profile 3 / Default)
 *   2) CHROME_PROFILE_NAME (Oleg S) — match name / gaia
 *   3) дефолтный поиск «Oleg S» / «Oleg»
 *   4) единственный профиль в Local State
 *   5) Default
 */
export function resolveChromeProfileDirectory(userDataDir = resolveChromeUserDataDir()) {
  const fromDirEnv = String(process.env.CHROME_PROFILE_DIRECTORY || '').trim();
  if (fromDirEnv) return fromDirEnv;

  const profiles = listChromeProfiles(userDataDir);
  const fromNameEnv = String(process.env.CHROME_PROFILE_NAME || '').trim();
  const wantedNames = fromNameEnv
    ? [fromNameEnv]
    : ['Oleg S', 'Oleg'];

  for (const want of wantedNames) {
    const re = new RegExp(
      `^${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}$`,
      'i'
    );
    const hit = profiles.find(
      (p) => re.test(p.name) || re.test(p.gaia) || re.test(`${p.name} ${p.gaia}`)
    );
    if (hit) return hit.dir;
    // частичное: gaia содержит «Oleg S»
    const soft = profiles.find(
      (p) =>
        p.gaia.toLowerCase().includes(want.toLowerCase()) ||
        p.name.toLowerCase().includes(want.toLowerCase())
    );
    if (soft) return soft.dir;
  }

  if (profiles.length === 1) return profiles[0].dir;
  if (profiles.some((p) => p.dir === 'Default')) return 'Default';
  return profiles[0]?.dir || 'Default';
}

/**
 * Headed системный Google Chrome через executablePath (не channel, не bundled).
 * @param {import('playwright').LaunchOptions} [opts]
 */
export async function launchSystemChrome(opts = {}) {
  ensurePlaywrightBrowsersPath();
  const { chromium } = await import('playwright');
  const exe = resolveSystemChromePath();
  if (!exe) {
    throw new Error(
      'Google Chrome не найден. Ожидался chrome.exe (напр. C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe) или CHROME_PATH.'
    );
  }
  const { args: extraArgs, channel: _c, executablePath: _e, ...rest } = opts;
  console.log('[playwright] launchSystemChrome executablePath=', exe);
  return chromium.launch({
    headless: false,
    ...rest,
    headless: rest.headless === true ? true : false,
    executablePath: exe,
    args: [
      '--disable-blink-features=AutomationControlled',
      ...(Array.isArray(extraArgs) ? extraArgs : []),
    ],
  });
}

/**
 * Headed Chrome + постоянный профиль (launchPersistentContext).
 * Важно: browser.newContext() после launch() = чистый профиль → CF капча снова.
 * По умолчанию — обычный User Data пользователя (Default).
 * Если профиль занят (Chrome уже открыт) — fallback на data/auth/chrome-profiles/{id}.
 *
 * @param {string} userDataDir
 * @param {import('playwright').LaunchPersistentContextOptions & { profileDirectory?: string }} [opts]
 * @returns {Promise<{ context: import('playwright').BrowserContext, executablePath: string, userDataDir: string, profileSource: string }>}
 */
export async function launchSystemChromePersistent(userDataDir, opts = {}) {
  ensurePlaywrightBrowsersPath();
  const { chromium } = await import('playwright');
  const exe = resolveSystemChromePath();
  if (!exe) {
    throw new Error(
      'Google Chrome не найден (chrome.exe). Установите Chrome или задайте CHROME_PATH.'
    );
  }
  if (!userDataDir) {
    throw new Error('userDataDir обязателен для persistent Chrome');
  }

  const {
    args: extraArgs,
    channel: _c,
    executablePath: _e,
    profileDirectory = 'Default',
    ...rest
  } = opts;

  const launch = (dir, profileSource) => {
    console.log(
      `[playwright] persistent Chrome\n  exe: ${exe}\n  userDataDir: ${dir}\n  profile: ${profileDirectory}\n  source: ${profileSource}`
    );
    return chromium.launchPersistentContext(dir, {
      headless: false,
      viewport: { width: 1280, height: 900 },
      locale: 'uk-UA',
      ...rest,
      headless: rest.headless === true ? true : false,
      executablePath: exe,
      args: [
        '--disable-blink-features=AutomationControlled',
        `--profile-directory=${profileDirectory}`,
        ...(Array.isArray(extraArgs) ? extraArgs : []),
      ],
    }).then((context) => ({
      context,
      executablePath: exe,
      userDataDir: dir,
      profileSource,
    }));
  };

  try {
    return await launch(userDataDir, 'user-default');
  } catch (err) {
    if (isChromeProfileBusyError(err)) {
      throw Object.assign(
        new Error(
          `Профиль Chrome занят или сразу закрылся (закройте ВСЕ окна Google Chrome, включая фоновые в трее, и повторите).\n` +
            `exe: ${exe}\nuserDataDir: ${userDataDir}\n${String(err?.message || err).slice(0, 500)}`
        ),
        { code: 'CHROME_PROFILE_IN_USE', exe, userDataDir, cause: err }
      );
    }
    throw err;
  }
}

/**
 * Chrome не отдал CDP: профиль занят / «Target page… has been closed» сразу после launch.
 * В логах часто: «профиль уже используется другим процессом».
 */
export function isChromeProfileBusyError(err) {
  const msg = String(err?.message || err);
  const logs = String(err?.stack || '');
  const blob = `${msg}\n${logs}`;
  return (
    err?.code === 'CHROME_PROFILE_IN_USE' ||
    /ProcessSingleton|SingletonLock|user data directory is already in use/i.test(blob) ||
    /profile.*(in use|appears to be in use|is in use)/i.test(blob) ||
    /уже используется|занят другим процессом|cannot be opened/i.test(blob) ||
    // Playwright: Chrome вышел сразу после launch из‑за lock профиля
    (/Target page, context or browser has been closed/i.test(blob) &&
      /launchPersistentContext|<launched>|user-data-dir/i.test(blob))
  );
}

/**
 * Список CDP endpoint’ов для attach к уже запущенному Chrome.
 * Приоритет: CHROME_CDP_URL → порты → channel «chrome» (Playwright 1.5x+).
 *
 * Channel «chrome» работает, если в chrome://inspect включён
 * «Allow remote debugging for this browser instance».
 */
export function resolveChromeCdpEndpoints() {
  const fromEnv = String(process.env.CHROME_CDP_URL || '').trim();
  const ports = String(process.env.CHROME_CDP_PORTS || '9222,9223,9333')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const list = [];
  if (fromEnv) list.push(fromEnv);
  // Chrome 144+: ws из DevToolsActivePort (HTTP /json/version → 404)
  const ws = readDevToolsActivePortWs();
  if (ws) list.push(ws);
  for (const p of ports) {
    list.push(`http://127.0.0.1:${p}/`);
  }
  // Channel name — attach к системному Chrome с remote debugging
  list.push('chrome');
  return [...new Set(list)];
}

/**
 * Подключиться к УЖЕ открытому Google Chrome пользователя (профиль Oleg и т.п.).
 * browser.close() после этого только отсоединяет Playwright — окна Chrome остаются.
 *
 * @returns {Promise<null | {
 *   browser: import('playwright').Browser,
 *   context: import('playwright').BrowserContext,
 *   executablePath: string|null,
 *   userDataDir: string|null,
 *   profileDirectory: string,
 *   profileSource: 'cdp-attach',
 *   closeMode: 'disconnect',
 *   endpoint: string,
 * }>}
 */
export async function connectExistingChromeCDP(opts = {}) {
  ensurePlaywrightBrowsersPath();
  const { chromium } = await import('playwright');
  const endpoints = resolveChromeCdpEndpoints();
  const timeout = Number(opts.timeoutMs || 8000);
  const errors = [];

  for (const endpoint of endpoints) {
    try {
      console.log(`[playwright] CDP try ${endpoint}…`);
      const browser = await chromium.connectOverCDP({
        endpointURL: endpoint,
        timeout,
        // Не трогаем настройки ежедневного Chrome (focus/media emulation)
        noDefaults: true,
      });
      const context = browser.contexts()[0];
      if (!context) {
        await browser.close().catch(() => null);
        errors.push(`${endpoint}:no-context`);
        continue;
      }
      const userDataDir = resolveChromeUserDataDir();
      const profileDirectory = resolveChromeProfileDirectory(userDataDir);
      console.log(
        `[playwright] CDP attached via ${endpoint} · pages=${context.pages().length} · profile=${profileDirectory}`
      );
      return {
        browser,
        context,
        executablePath: resolveSystemChromePath(),
        userDataDir,
        profileDirectory,
        profileSource: 'cdp-attach',
        closeMode: 'disconnect',
        endpoint,
      };
    } catch (e) {
      errors.push(`${endpoint}:${String(e?.message || e).slice(0, 120)}`);
    }
  }
  console.warn(`[playwright] CDP attach failed:\n  - ${errors.join('\n  - ')}`);
  return null;
}

/**
 * Запуск Chrome с профилем Oleg (Profile 3): channel/chrome.exe + userDataDir.
 * Если профиль занят — null (вызывающий код сделает CDP или ошибку), без тихого fallback.
 *
 * @returns {Promise<{
 *   browser: null,
 *   context: import('playwright').BrowserContext,
 *   executablePath: string,
 *   userDataDir: string,
 *   profileDirectory: string,
 *   profileSource: 'user-oleg',
 *   closeMode: 'close',
 * }>}
 */
export async function launchOlegChromePersistent(opts = {}) {
  const userDataDir = resolveChromeUserDataDir();
  if (!userDataDir) {
    throw new Error(
      'Не найден Chrome User Data (%LOCALAPPDATA%\\Google\\Chrome\\User Data). Задайте CHROME_USER_DATA_DIR.'
    );
  }
  const profileDirectory = resolveChromeProfileDirectory(userDataDir);
  const profiles = listChromeProfiles(userDataDir);
  const meta = profiles.find((p) => p.dir === profileDirectory);
  console.log(
    `[playwright] Oleg/user profile → dir=${profileDirectory}` +
      (meta ? ` name=«${meta.name}» gaia=«${meta.gaia}» email=${meta.email}` : '')
  );
  const launched = await launchSystemChromePersistent(userDataDir, {
    headless: false,
    profileDirectory,
    ...opts,
  });
  return {
    browser: null,
    context: launched.context,
    executablePath: launched.executablePath,
    userDataDir: launched.userDataDir,
    profileDirectory,
    profileSource: 'user-oleg',
    closeMode: 'close',
  };
}

/**
 * Читает DevToolsActivePort (Chrome 144+ chrome://inspect remote debugging)
 * и возвращает ws:// endpoint. Без HTTP /json/version — там 404.
 * @param {string} [userDataDir]
 * @returns {string|null}
 */
export function readDevToolsActivePortWs(userDataDir = resolveChromeUserDataDir()) {
  if (!userDataDir) return null;
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  if (!existsSync(portFile)) return null;
  try {
    const lines = readFileSync(portFile, 'utf8')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const port = parseInt(lines[0], 10);
    const wsPath = lines[1] || '/devtools/browser';
    if (!port || port < 1 || port > 65535) return null;
    return `ws://127.0.0.1:${port}${wsPath.startsWith('/') ? wsPath : `/${wsPath}`}`;
  } catch {
    return null;
  }
}

/**
 * Classic CDP: spawn системный chrome.exe с --remote-debugging-port + user-data-dir,
 * затем Playwright connectOverCDP(http://127.0.0.1:PORT).
 *
 * Важно для Cloudflare (Work.ua):
 *   launchPersistentContext / chromium.launch(channel) → automation fingerprint → CF 403.
 *   «Голый» chrome.exe + connectOverCDP → CF managed challenge проходит за ~5–15с.
 *
 * @param {object} [opts]
 * @param {string} opts.userDataDir — профиль (напр. data/auth/chrome-profiles/WorkUa)
 * @param {number} [opts.port=9333]
 * @param {boolean} [opts.headless=false]
 * @param {string} [opts.profileDirectory='Default']
 * @param {number} [opts.readyTimeoutMs=20000]
 * @returns {Promise<{
 *   browser: import('playwright').Browser,
 *   context: import('playwright').BrowserContext,
 *   port: number,
 *   userDataDir: string,
 *   chromePid: number|null,
 *   profileSource: 'classic-cdp',
 *   closeMode: 'close-chrome',
 *   close: () => Promise<void>,
 * }>}
 */
/** PID процесса, который слушает TCP-порт (Windows netstat / Linux ss). */
async function findListenerPidOnPort(port) {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const execFileAsync = promisify(execFile);
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(
        'netstat',
        ['-ano', '-p', 'TCP'],
        { windowsHide: true, maxBuffer: 2 * 1024 * 1024 }
      );
      const re = new RegExp(
        String.raw`^\s*TCP\s+\S+:${port}\s+\S+\s+LISTENING\s+(\d+)`,
        'im'
      );
      const m = String(stdout).match(re);
      return m ? Number(m[1]) : null;
    }
    const { stdout } = await execFileAsync('ss', ['-lptn', `sport = :${port}`]);
    const m = String(stdout).match(/pid=(\d+)/);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

/** Убить процесс (и дерево на Windows), держащий debugging-port. */
async function killPidTree(pid) {
  if (!pid || pid <= 0) return;
  try {
    if (process.platform === 'win32') {
      const { execFile } = await import('node:child_process');
      const { promisify } = await import('node:util');
      await promisify(execFile)('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
      }).catch(() => null);
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    /* ignore */
  }
}

export async function launchChromeClassicCDP(opts = {}) {
  ensurePlaywrightBrowsersPath();
  const { chromium } = await import('playwright');
  const { spawn } = await import('node:child_process');
  const { mkdirSync } = await import('node:fs');

  const exe = resolveSystemChromePath();
  if (!exe) {
    throw new Error(
      'Google Chrome не найден (chrome.exe). Установите Chrome или задайте CHROME_PATH.'
    );
  }
  const userDataDir = String(opts.userDataDir || '').trim();
  if (!userDataDir) throw new Error('launchChromeClassicCDP: userDataDir обязателен');
  mkdirSync(userDataDir, { recursive: true });

  const port = Number(opts.port || process.env.WORKUA_CDP_PORT || 9333);
  const headless = opts.headless === true;
  const profileDirectory = String(opts.profileDirectory || 'Default');
  const readyTimeoutMs = Number(opts.readyTimeoutMs || 20000);

  // Живой classic CDP на порту → reuse; иначе убиваем зомби и поднимаем новый.
  let reused = false;
  try {
    const probe = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(1500),
    });
    if (probe.ok) reused = true;
  } catch {
    reused = false;
  }

  let chromePid = null;
  if (!reused) {
    const stalePid = await findListenerPidOnPort(port);
    if (stalePid) {
      console.warn(
        `[playwright] classic CDP: порт ${port} занят pid=${stalePid} без /json/version — убиваем`
      );
      await killPidTree(stalePid);
      await new Promise((r) => setTimeout(r, 500));
    }

    console.log(
      `[playwright] classic CDP spawn\n  exe: ${exe}\n  userDataDir: ${userDataDir}\n  port: ${port}\n  headless: ${headless}`
    );
    const args = [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      `--profile-directory=${profileDirectory}`,
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
    ];
    if (headless) args.push('--headless=new');
    args.push('about:blank');

    const child = spawn(exe, args, {
      stdio: 'ignore',
      detached: true,
      windowsHide: headless,
    });
    child.unref();
    chromePid = child.pid || null;

    const start = Date.now();
    let ready = false;
    while (Date.now() - start < readyTimeoutMs) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/version`, {
          signal: AbortSignal.timeout(1000),
        });
        if (r.ok) {
          ready = true;
          // Реальный listener pid (child.pid на Windows иногда wrapper)
          chromePid = (await findListenerPidOnPort(port)) || chromePid;
          break;
        }
      } catch {
        /* retry */
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    if (!ready) {
      await killPidTree(chromePid);
      const again = await findListenerPidOnPort(port);
      if (again) await killPidTree(again);
      throw new Error(
        `Chrome classic CDP не поднялся на порту ${port} за ${readyTimeoutMs}ms`
      );
    }
  } else {
    chromePid = await findListenerPidOnPort(port);
    console.log(
      `[playwright] classic CDP reuse http://127.0.0.1:${port}/ pid=${chromePid || '?'}`
    );
  }

  const browser = await chromium.connectOverCDP({
    endpointURL: `http://127.0.0.1:${port}`,
    timeout: 30000,
  });
  const context = browser.contexts()[0];
  if (!context) {
    await browser.close().catch(() => null);
    throw new Error('classic CDP: нет browser context');
  }

  const close = async () => {
    try {
      await browser.close();
    } catch {
      /* ignore */
    }
    // Всегда гасим Chrome на нашем порту — иначе следующий скан зависает на зомби
    const pid = chromePid || (await findListenerPidOnPort(port));
    if (pid) {
      await killPidTree(pid);
      await new Promise((r) => setTimeout(r, 400));
    }
  };

  return {
    browser,
    context,
    port,
    userDataDir,
    chromePid,
    profileSource: 'classic-cdp',
    closeMode: 'close-chrome',
    close,
  };
}

/**
 * @param {import('playwright').LaunchOptions} [opts]
 * @returns {Promise<import('playwright').Browser>}
 */
export async function launchChromium(opts = {}) {
  ensurePlaywrightBrowsersPath();
  const { chromium } = await import('playwright');

  try {
    return await chromium.launch({ headless: true, ...opts });
  } catch (err) {
    const msg = String(err?.message || err);
    // Bundled binary отсутствует — пробуем установленный Chrome пользователя.
    if (/Executable doesn't exist|browserType\.launch/i.test(msg)) {
      try {
        const exe = resolveSystemChromePath();
        if (exe) {
          return await chromium.launch({
            headless: true,
            ...opts,
            executablePath: exe,
          });
        }
        return await chromium.launch({
          headless: true,
          channel: 'chrome',
          ...opts,
        });
      } catch {
        // Пробрасываем исходную ошибку с подсказкой.
        const hint =
          '\nПодсказка: в PowerShell выполните:\n' +
          '  cd d:\\rezume\\naymi-ai\n' +
          '  $env:PLAYWRIGHT_BROWSERS_PATH = "$env:USERPROFILE\\AppData\\Local\\ms-playwright"\n' +
          '  npx playwright install chromium\n' +
          '  npm run admin';
        err.message = msg + hint;
        throw err;
      }
    }
    throw err;
  }
}
