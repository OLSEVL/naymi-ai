/**
 * Minimal Telegram Bot API helper for vacancy notifications.
 * Env: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
 *
 * Always re-reads project .env on each call so Admin picks up keys
 * without a full process restart after you edit .env.
 */
import { existsSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ENV_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');

/** Pull TELEGRAM_* (and anything else) from .env into process.env — file wins. */
function reloadEnvFromFile() {
  if (!existsSync(ENV_PATH)) return;
  for (const raw of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!key) continue;
    // Always apply TELEGRAM_* from disk; other keys only if unset
    if (key.startsWith('TELEGRAM_') || process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = val;
    }
  }
}

export function getTelegramConfig() {
  reloadEnvFromFile();
  return {
    token: (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
    chatId: (process.env.TELEGRAM_CHAT_ID || '').trim(),
  };
}

export function isTelegramConfigured() {
  const { token, chatId } = getTelegramConfig();
  return Boolean(token && chatId);
}

/**
 * Send a plain-text (Markdown-friendly) message.
 * @returns {{ ok: boolean, error?: string, result?: object }}
 */
export async function sendTelegramMessage(text) {
  const { token, chatId } = getTelegramConfig();
  if (!token || !chatId) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing in .env' };
  }
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: String(text).slice(0, 4000),
      disable_web_page_preview: false,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.description || `HTTP ${res.status}` };
  }
  return { ok: true, result: data.result };
}

/** Format one vacancy for Telegram. */
export function formatVacancyMessage(o) {
  const posted = o.postedAt || '—';
  const scanned = o.scannedAt || '';
  const company = o.company || '—';
  const source = o.source || '';
  const dates = scanned
    ? `скан ${scanned} · опубл. ${posted}`
    : `опубл. ${posted}`;
  return (
    `🆕 ${o.title || 'Вакансия'}\n` +
    `📍 ${company}${o.location ? ' · ' + o.location : ''}\n` +
    `📅 ${dates} · ${source}\n` +
    `${o.url}`
  );
}
