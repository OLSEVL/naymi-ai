/**
 * Continuous UA portal watcher: scan → pipeline → live Monitor + Telegram.
 * First cycle is a silent baseline (no flood of old vacancies / TG).
 * Live лента — единственный источник UI /monitor (без отдельного JobWatcher).
 */
import { scanUaFeeds, loadConfig } from './ua-feeds.mjs';
import {
  appendOffers,
  appendScanHistory,
  listPending,
  pruneStalePending,
} from './pipeline-io.mjs';
import { isTelegramConfigured, sendTelegramMessage, formatVacancyMessage } from './telegram.mjs';

const DEFAULT_INTERVAL_MS = Number(process.env.NAYMI_WATCH_INTERVAL_MS || 10 * 60 * 1000);
/** Сколько карточек держим в оперативной ленте монитора. */
const LIVE_MAX = 180;

export function createWatcher(opts = {}) {
  const state = {
    running: false,
    baselined: false,
    intervalMs: opts.intervalMs || DEFAULT_INTERVAL_MS,
    lastRunAt: null,
    lastError: null,
    /** Последние ошибки источников скана (source/category/error/at). */
    lastScanErrors: [],
    lastAdded: 0,
    cycles: 0,
    notifyTelegram: opts.notifyTelegram !== false,
    logs: [],
    /** @type {Array<{id:string,url:string,title:string,company:string,source:string,postedAt:string,scannedAt:string,summary:string,unread:boolean}>} */
    liveJobs: [],
    _timer: null,
    _busy: false,
  };

  function log(msg, { level = 'info' } = {}) {
    const line = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
    state.logs.unshift(line);
    // Больше строк — чтобы ошибки источников не вытеснялись сразу
    if (state.logs.length > 120) state.logs.length = 120;
    if (level === 'error') console.error('[watcher]', msg);
    else console.log('[watcher]', msg);
  }

  /** Нормализовать offer → карточка ленты. */
  function toLiveJob(offer, unread) {
    const url = String(offer.url || '').trim();
    return {
      id: url,
      url,
      title: String(offer.title || '').trim(),
      company: String(offer.company || '').trim(),
      source: String(offer.source || '').trim(),
      postedAt: String(offer.postedAt || '').slice(0, 10),
      scannedAt: String(offer.scannedAt || new Date().toISOString()),
      summary: String(offer.summary || offer.body || '').slice(0, 1500),
      unread: !!unread,
    };
  }

  /**
   * Добавить/обновить вакансии в live-ленте (новые сверху).
   * @param {object[]} offers
   * @param {{ unread?: boolean }} [opts]
   */
  function pushLive(offers, { unread = false } = {}) {
    if (!offers?.length) return;
    for (const raw of offers) {
      const job = toLiveJob(raw, unread);
      if (!job.url) continue;
      state.liveJobs = state.liveJobs.filter((j) => j.id !== job.id);
      state.liveJobs.unshift(job);
    }
    if (state.liveJobs.length > LIVE_MAX) state.liveJobs.length = LIVE_MAX;
  }

  /** Первый показ: свежие pending из pipeline без флага «новое». */
  function seedFromPipeline() {
    if (state.liveJobs.length) return;
    try {
      const pending = listPending().slice(0, 60);
      pushLive(pending, { unread: false });
      if (pending.length) log(`seed monitor: ${pending.length} from pipeline`);
    } catch (err) {
      log(`seed failed: ${err.message || err}`);
    }
  }

  /** Публичный вход: ручной scan/ua тоже может пополнить ленту. */
  function ingestOffers(offers, { unread = true } = {}) {
    pushLive(offers, { unread });
  }

  function markRead(ids) {
    const set = new Set((ids || []).map(String));
    for (const job of state.liveJobs) {
      if (set.has(job.id)) job.unread = false;
    }
  }

  function markAllRead() {
    for (const job of state.liveJobs) job.unread = false;
  }

  function getMonitor() {
    const unreadCount = state.liveJobs.reduce((n, j) => n + (j.unread ? 1 : 0), 0);
    return {
      jobs: state.liveJobs,
      unreadCount,
      watcher: getStatus(),
    };
  }

  async function tick() {
    if (state._busy) {
      log('skip: previous scan still running');
      return getStatus();
    }
    state._busy = true;
    try {
      // Источники = config/ua-feeds.yml (те же enabled, что в Настройках)
      log('scan UA…');
      // Лог ошибок источников — ниже из result.errors; [scan-ua] пишет в терминал сам
      const result = await scanUaFeeds();
      // Выкинуть из очереди уже лежащие «протухшие» по дате публикации
      const cfg = loadConfig();
      const maxAge = Number(cfg.max_posted_age_days);
      if (Number.isFinite(maxAge) && maxAge >= 0 && cfg.prune_stale_pending !== false) {
        const pruned = pruneStalePending(maxAge, {
          allowUndated: cfg.allow_undated_offers !== false,
        });
        if (pruned.removed) {
          log(`pruned ${pruned.removed} stale (>${maxAge}d); kept ${pruned.kept}`);
        }
      }
      const { added, offers } = appendOffers(result.offers);
      state.lastRunAt = new Date().toISOString();
      state.lastAdded = added;
      state.cycles += 1;
      state.lastError = null;
      state.lastScanErrors = Array.isArray(result.errors) ? result.errors.slice(0, 40) : [];

      if (added) {
        const bySource = new Map();
        for (const o of offers) {
          if (!bySource.has(o.source)) bySource.set(o.source, []);
          bySource.get(o.source).push(o);
        }
        for (const [src, list] of bySource) appendScanHistory(list, `watch-${src}`);
      }

      if (result.ageDropped) {
        log(`age-filter: dropped ${result.ageDropped} older than ${result.maxPostedAgeDays}d`);
      }

      if (!state.baselined) {
        state.baselined = true;
        // Baseline: только уже отфильтрованные свежие; TG молчит
        pushLive(offers, { unread: false });
        seedFromPipeline();
        log(`baseline: ${added} fresh into pipeline (Telegram silent)`);
      } else if (added > 0) {
        pushLive(offers, { unread: true });
        log(`+${added} new`);
        if (state.notifyTelegram && isTelegramConfigured()) {
          const batch = offers.slice(0, 8);
          for (const o of batch) {
            const r = await sendTelegramMessage(formatVacancyMessage(o));
            if (!r.ok) log(`telegram error: ${r.error}`, { level: 'error' });
          }
          if (offers.length > 8) {
            await sendTelegramMessage(`…и ещё ${offers.length - 8} вакансий (см. Monitor / pipeline)`);
          }
        } else if (added && state.notifyTelegram) {
          log('telegram not configured — skip notify');
        }
      } else {
        seedFromPipeline();
        log('no new vacancies');
      }

      if (result.errors?.length) {
        for (const e of result.errors) {
          const when = e.at ? String(e.at).slice(11, 19) : '';
          const cat = e.category ? `/${e.category}` : '';
          log(
            `✗ ${e.source || '?'}${cat}: ${e.error || '?'}${when ? ' · ' + when : ''}`,
            { level: 'error' }
          );
        }
        log(`scan errors: ${result.errors.length} (см. строки ✗ выше)`);
      }
    } catch (err) {
      state.lastError = err.message || String(err);
      state.lastScanErrors = [
        { source: 'watcher', category: '', error: state.lastError, at: new Date().toISOString() },
      ];
      log(`fatal: ${state.lastError}`, { level: 'error' });
    } finally {
      state._busy = false;
    }
    return getStatus();
  }

  function start() {
    if (state.running) return getStatus();
    state.running = true;
    seedFromPipeline();
    log(`started (interval ${Math.round(state.intervalMs / 1000)}s)`);
    tick();
    state._timer = setInterval(() => {
      void tick();
    }, state.intervalMs);
    return getStatus();
  }

  function stop() {
    state.running = false;
    if (state._timer) {
      clearInterval(state._timer);
      state._timer = null;
    }
    log('stopped');
    return getStatus();
  }

  function getStatus() {
    return {
      running: state.running,
      baselined: state.baselined,
      intervalMs: state.intervalMs,
      intervalMin: Math.round(state.intervalMs / 60000),
      lastRunAt: state.lastRunAt,
      lastAdded: state.lastAdded,
      lastError: state.lastError,
      lastScanErrors: state.lastScanErrors || [],
      cycles: state.cycles,
      notifyTelegram: state.notifyTelegram,
      telegramConfigured: isTelegramConfigured(),
      busy: state._busy,
      liveCount: state.liveJobs.length,
      unreadCount: state.liveJobs.reduce((n, j) => n + (j.unread ? 1 : 0), 0),
      // Больше строк в UI — ошибки источников не теряются
      logs: state.logs.slice(0, 60),
    };
  }

  function setIntervalMs(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 60_000) throw new Error('Interval min 60s');
    state.intervalMs = n;
    if (state.running) {
      stop();
      start();
    }
    return getStatus();
  }

  return {
    start,
    stop,
    tick,
    getStatus,
    setIntervalMs,
    getMonitor,
    markRead,
    markAllRead,
    ingestOffers,
    seedFromPipeline,
    state,
  };
}
