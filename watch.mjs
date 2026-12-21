#!/usr/bin/env node
/**
 * Standalone continuous UA watcher (no Admin UI required).
 * Usage: npm run watch
 *
 * Env:
 *   NAYMI_WATCH_INTERVAL_MS  — default 600000 (10 min)
 *   TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID — optional notifications
 */
import { createWatcher } from './lib/watcher.mjs';

const intervalMs = Number(process.env.NAYMI_WATCH_INTERVAL_MS || 10 * 60 * 1000);
const w = createWatcher({ intervalMs, notifyTelegram: true });

console.log('Naymi UA watcher');
console.log(`Interval: ${Math.round(intervalMs / 60000)} min`);
console.log('Ctrl+C to stop\n');

w.start();

process.on('SIGINT', () => {
  w.stop();
  process.exit(0);
});
