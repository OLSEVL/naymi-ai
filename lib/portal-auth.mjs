/**
 * Portal session auth — paste cookies from Chrome (like LinkedIn li_at).
 *
 * How to copy for any site:
 *   1. Log in in Chrome
 *   2. F12 → Network → open any request to the site → Request Headers → Cookie
 *      OR Application → Cookies → copy values
 *   3. Paste into Admin → «Авторизация порталов» or into .env
 *
 * Env keys:
 *   LINKEDIN_LI_AT     — single LinkedIn cookie `li_at` (preferred)
 *   LINKEDIN_COOKIE    — full Cookie header (optional alternative)
 *   DJINNI_COOKIE      — full Cookie header for djinni.co
 *   DOU_COOKIE         — full Cookie header for jobs.dou.ua / dou.ua
 *   WORKUA_COOKIE      — full Cookie header for work.ua
 *   ROBOTA_COOKIE      — full Cookie header for rabota.ua / robota.ua
 *   HAPPYMONDAY_COOKIE — full Cookie header for happymonday.ua
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  hasBrowserSession,
  storageStateToCookieHeader,
  getAllBrowserSessionStatus,
  getBrowserSessionInfo,
} from './browser-login.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_PATH = join(ROOT, '.env');

/** @type {Record<string, { env: string, domain: string, label: string, hint: string }>} */
export const PORTAL_AUTH = {
  LinkedIn: {
    env: 'LINKEDIN_LI_AT',
    altEnv: 'LINKEDIN_COOKIE',
    domain: '.linkedin.com',
    label: 'LinkedIn',
    hint: 'Скопируй cookie li_at (Application → Cookies → linkedin.com → li_at)',
  },
  Djinni: {
    env: 'DJINNI_COOKIE',
    domain: '.djinni.co',
    label: 'Djinni',
    hint: 'Войди на djinni.co → F12 → Network → Cookie header целиком',
  },
  DOU: {
    env: 'DOU_COOKIE',
    domain: '.dou.ua',
    label: 'DOU',
    hint: 'Войди на jobs.dou.ua → Cookie header (или sessionid)',
  },
  WorkUa: {
    env: 'WORKUA_COOKIE',
    domain: '.work.ua',
    label: 'Work.ua',
    hint: 'Войди на work.ua → Cookie header целиком',
  },
  RobotaUa: {
    env: 'ROBOTA_COOKIE',
    domain: '.rabota.ua',
    label: 'Robota.ua',
    hint: 'Войди на rabota.ua / robota.ua → Cookie header',
  },
  Jobico: {
    env: 'JOBICO_COOKIE',
    domain: '.jobico.io',
    label: 'Jobico',
    hint: 'Лучше: Settings → Войти в браузере (Jobico). Или Cookie header с jobico.io',
  },
  RemoteCo: {
    env: 'REMOTECO_COOKIE',
    domain: '.remote.co',
    label: 'Remote.co',
    hint: 'Лучше: Settings → Войти в браузере (Remote.co) в профиле Oleg. Или Cookie header с remote.co (Akamai часто 403 без сессии)',
  },
  HappyMonday: {
    env: 'HAPPYMONDAY_COOKIE',
    domain: '.happymonday.ua',
    label: 'Happy Monday',
    hint: 'Лучше: Settings → Войти в браузере (Happy Monday). Или Cookie header с happymonday.ua',
  },
};

const ALL_ENV_KEYS = [
  'LINKEDIN_LI_AT',
  'LINKEDIN_COOKIE',
  'LINKEDIN_LOCATION',
  'LINKEDIN_MAX_DETAILS',
  'DJINNI_COOKIE',
  'DOU_COOKIE',
  'WORKUA_COOKIE',
  'ROBOTA_COOKIE',
  'JOBICO_COOKIE',
  'REMOTECO_COOKIE',
  'HAPPYMONDAY_COOKIE',
  // Jooble JSON API (не cookie) — бесплатный ключ с jooble.org/api/about
  'JOOBLE_API_KEY',
  'JOOBLE_LOCATION',
];

/** Reload portal auth vars from .env into process.env (overwrite). */
export function reloadPortalEnv() {
  if (!existsSync(ENV_PATH)) return;
  for (const raw of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (
      !ALL_ENV_KEYS.includes(key) &&
      !key.endsWith('_COOKIE') &&
      key !== 'LINKEDIN_LI_AT' &&
      key !== 'JOOBLE_API_KEY' &&
      key !== 'JOOBLE_LOCATION'
    ) {
      continue;
    }
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

function getEnv(key) {
  reloadPortalEnv();
  return String(process.env[key] || '').trim();
}

/** Status for Admin UI — browser session и/или pasted cookies (без секретов). */
export function getPortalAuthStatus() {
  reloadPortalEnv();
  const browser = getAllBrowserSessionStatus();
  const out = {};
  for (const [id, meta] of Object.entries(PORTAL_AUTH)) {
    const primary = getEnv(meta.env);
    const alt = meta.altEnv ? getEnv(meta.altEnv) : '';
    const value = primary || alt;
    const sess = browser[id] || getBrowserSessionInfo(id);
    const viaBrowser = Boolean(sess.set);
    const viaPaste = Boolean(value);
    out[id] = {
      id,
      label: meta.label,
      env: meta.env,
      hint: meta.hint,
      // Авторизован, если есть browser storageState ИЛИ pasted cookie
      set: viaBrowser || viaPaste,
      length: value.length,
      via: viaBrowser ? 'browser' : primary ? meta.env : alt ? meta.altEnv : null,
      browser: sess,
    };
  }
  return out;
}

/**
 * Cookie header string for fetch() Authorization of a portal.
 * Приоритет: browser storageState → pasted LINKEDIN_COOKIE / *_COOKIE / li_at.
 */
export function getCookieHeader(portalId) {
  const meta = PORTAL_AUTH[portalId];
  if (!meta) return '';
  // Полная сессия из браузерного логина надёжнее одной pasted cookie
  if (hasBrowserSession(portalId)) {
    const fromState = storageStateToCookieHeader(portalId);
    if (fromState) return fromState;
  }
  if (portalId === 'LinkedIn') {
    const full = getEnv('LINKEDIN_COOKIE');
    if (full) return full;
    const liAt = getEnv('LINKEDIN_LI_AT');
    return liAt ? `li_at=${liAt}` : '';
  }
  return getEnv(meta.env);
}

export function isPortalAuthed(portalId) {
  return hasBrowserSession(portalId) || Boolean(getCookieHeader(portalId));
}

/**
 * Parse `a=1; b=2` Cookie header into Playwright cookie objects.
 * @param {string} domain e.g. '.djinni.co'
 * @param {string} cookieHeader
 */
export function cookieHeaderToPlaywright(domain, cookieHeader) {
  const raw = String(cookieHeader || '').trim();
  if (!raw) return [];
  const cookies = [];
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name || !value) continue;
    cookies.push({
      name,
      value,
      domain,
      path: '/',
      httpOnly: name === 'li_at' || name.toLowerCase().includes('session'),
      secure: true,
    });
  }
  return cookies;
}

/** Playwright cookies for a portal (Work.ua / LinkedIn contexts). */
export function getPlaywrightCookies(portalId) {
  const meta = PORTAL_AUTH[portalId];
  if (!meta) return [];
  const header = getCookieHeader(portalId);
  if (!header) return [];
  // Single li_at value without "li_at="
  if (portalId === 'LinkedIn' && !header.includes('=') && !header.includes(';')) {
    return cookieHeaderToPlaywright(meta.domain, `li_at=${header}`);
  }
  if (portalId === 'LinkedIn' && header.startsWith('AQED') && !header.includes('=')) {
    return cookieHeaderToPlaywright(meta.domain, `li_at=${header}`);
  }
  return cookieHeaderToPlaywright(meta.domain, header);
}

/**
 * Upsert one or many env keys in .env and process.env.
 * @param {Record<string, string>} pairs — e.g. { DJINNI_COOKIE: '...', LINKEDIN_LI_AT: '...' }
 */
export function setPortalAuthEnv(pairs) {
  const allowed = new Set([
    ...ALL_ENV_KEYS,
    ...Object.values(PORTAL_AUTH).flatMap((m) =>
      m.altEnv ? [m.env, m.altEnv] : [m.env]
    ),
  ]);

  let text = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : '';
  const updated = [];

  for (const [key, rawVal] of Object.entries(pairs || {})) {
    if (!allowed.has(key)) continue;
    // Normalize: strip accidental wrapping quotes; keep cookie as-is otherwise
    let val = String(rawVal ?? '').trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    // Escape newlines in cookie pastes
    val = val.replace(/\r?\n/g, ' ').trim();

    const line = `${key}=${val}`;
    const re = new RegExp(`^${key}=.*$`, 'm');
    if (re.test(text)) {
      text = text.replace(re, line);
    } else {
      text = text.trimEnd() + `\n${line}\n`;
    }
    process.env[key] = val;
    updated.push(key);
  }

  if (updated.length) {
    writeFileSync(ENV_PATH, text.endsWith('\n') ? text : text + '\n', 'utf8');
  }
  // values — чтобы UI Jooble/cookies сразу показал актуальный ключ без второго GET
  return {
    ok: true,
    updated,
    status: getPortalAuthStatus(),
    values: getPortalAuthFormValues(),
  };
}

/** Values for Admin form (masked — only last 6 chars if long). */
export function getPortalAuthFormValues() {
  reloadPortalEnv();
  return {
    LINKEDIN_LI_AT: getEnv('LINKEDIN_LI_AT'),
    LINKEDIN_COOKIE: getEnv('LINKEDIN_COOKIE'),
    LINKEDIN_LOCATION: getEnv('LINKEDIN_LOCATION') || 'Ukraine',
    DJINNI_COOKIE: getEnv('DJINNI_COOKIE'),
    DOU_COOKIE: getEnv('DOU_COOKIE'),
    WORKUA_COOKIE: getEnv('WORKUA_COOKIE'),
    ROBOTA_COOKIE: getEnv('ROBOTA_COOKIE'),
    JOBICO_COOKIE: getEnv('JOBICO_COOKIE'),
    REMOTECO_COOKIE: getEnv('REMOTECO_COOKIE'),
    HAPPYMONDAY_COOKIE: getEnv('HAPPYMONDAY_COOKIE'),
    JOOBLE_API_KEY: getEnv('JOOBLE_API_KEY'),
    JOOBLE_LOCATION: getEnv('JOOBLE_LOCATION') || 'Ukraine',
  };
}
