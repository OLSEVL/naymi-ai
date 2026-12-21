/**
 * OpenRouter chat-completions client (OpenAI-compatible).
 * Docs: https://openrouter.ai/docs — POST /api/v1/chat/completions
 *
 * Env:
 *   OPENROUTER_API_KEY  — required
 *   OPENROUTER_MODEL    — optional (default anthropic/claude-sonnet-4.5)
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ENV_PATH = join(ROOT, '.env');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const MODELS_URL = 'https://openrouter.ai/api/v1/models';
const CREDITS_URL = 'https://openrouter.ai/api/v1/credits';
const KEY_URL = 'https://openrouter.ai/api/v1/key';
const DEFAULT_MODEL = 'anthropic/claude-sonnet-4.5';

/** @type {{ at: number, models: object[] } | null} */
let modelsCache = null;
const MODELS_CACHE_MS = 10 * 60 * 1000;

/** Кэш баланса — не дёргаем OpenRouter на каждый poll UI (15с). */
/** @type {{ at: number, balance: object } | null} */
let creditsCache = null;
const CREDITS_CACHE_MS = 60 * 1000;

/** Общие заголовки для REST OpenRouter (completions / credits / key). */
function authHeaders(apiKey) {
  return {
    Authorization: `Bearer ${apiKey}`,
    'HTTP-Referer': 'https://github.com/punjet/naymi-ai',
    'X-OpenRouter-Title': 'Naymi AI (OpenRouter)',
  };
}

/** Load .env from project root without adding a dotenv dependency. */
export function loadEnvFile({ overwriteOpenRouter = false } = {}) {
  if (!existsSync(ENV_PATH)) return;
  const text = readFileSync(ENV_PATH, 'utf8');
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!key) continue;
    const isOr = key.startsWith('OPENROUTER_');
    if (
      process.env[key] === undefined ||
      process.env[key] === '' ||
      (overwriteOpenRouter && isOr)
    ) {
      process.env[key] = val;
    }
  }
}

export function getApiKey() {
  loadEnvFile({ overwriteOpenRouter: true });
  return (process.env.OPENROUTER_API_KEY || '').trim();
}

export function getModel() {
  loadEnvFile({ overwriteOpenRouter: true });
  return (process.env.OPENROUTER_MODEL || DEFAULT_MODEL).trim();
}

/**
 * Convert OpenRouter per-token price string → $/1M tokens number.
 * OpenRouter uses negative prices (e.g. -1) for dynamic / router models.
 */
export function perTokenToPerMillion(priceStr) {
  const n = Number(priceStr);
  if (!Number.isFinite(n)) return null;
  if (n < 0) return null; // dynamic / not listable
  return n * 1_000_000;
}

export function formatUsdPerMillion(n) {
  if (n == null) return 'dynamic';
  if (n === 0) return 'free';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

/** Форматирование абсолютной цены генерации / баланса в USD. */
export function formatUsdAmount(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs === 0) return '$0';
  if (abs < 0.0001) return `${sign}$${abs.toExponential(2)}`;
  if (abs < 0.01) return `${sign}$${abs.toFixed(4)}`;
  if (abs < 1) return `${sign}$${abs.toFixed(4)}`;
  if (abs < 100) return `${sign}$${abs.toFixed(2)}`;
  return `${sign}$${abs.toFixed(2)}`;
}

/**
 * Достаём токены и стоимость из ответа chat/completions.
 * OpenRouter кладёт cost в usage.cost (кредиты ≈ USD).
 */
export function extractUsage(data) {
  const u = data?.usage || {};
  const prompt = Number(u.prompt_tokens) || 0;
  const completion = Number(u.completion_tokens) || 0;
  const total =
    Number(u.total_tokens) ||
    prompt + completion ||
    0;
  const costRaw = u.cost != null ? Number(u.cost) : null;
  const cost =
    costRaw != null && Number.isFinite(costRaw) ? costRaw : null;
  const reasoning =
    Number(u.completion_tokens_details?.reasoning_tokens) || 0;
  return {
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: total,
    reasoningTokens: reasoning,
    costUsd: cost,
    generationId: data?.id ? String(data.id) : null,
    model: data?.model ? String(data.model) : null,
  };
}

/**
 * Баланс аккаунта OpenRouter.
 * 1) GET /credits → remaining = total_credits − total_usage (работает и с обычным ключом).
 * 2) Fallback GET /key → limit_remaining / effective_budget.remaining_usd.
 * Результат кэшируется ~60с, чтобы не тормозить poll /api/status.
 *
 * @param {{ refresh?: boolean }} [opts]
 */
export async function getCreditsBalance({ refresh = false } = {}) {
  if (
    !refresh &&
    creditsCache &&
    Date.now() - creditsCache.at < CREDITS_CACHE_MS
  ) {
    return creditsCache.balance;
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    const empty = {
      ok: false,
      error: 'OPENROUTER_API_KEY missing',
      remainingUsd: null,
      totalCredits: null,
      totalUsage: null,
      keyUsage: null,
      limitRemaining: null,
      label: null,
      source: null,
    };
    creditsCache = { at: Date.now(), balance: empty };
    return empty;
  }

  /** @type {object} */
  let balance = {
    ok: false,
    error: null,
    remainingUsd: null,
    totalCredits: null,
    totalUsage: null,
    keyUsage: null,
    limitRemaining: null,
    label: null,
    source: null,
  };

  // Параллельно: /credits (аккаунт) + /key (лимит/usage ключа) — быстрее cold start
  const headers = authHeaders(apiKey);
  const [credSettled, keySettled] = await Promise.allSettled([
    fetch(CREDITS_URL, {
      headers,
      signal: AbortSignal.timeout(12000),
    }).then(async (credRes) => ({
      credRes,
      credJson: await credRes.json().catch(() => ({})),
    })),
    fetch(KEY_URL, {
      headers,
      signal: AbortSignal.timeout(12000),
    }).then(async (keyRes) => ({
      keyRes,
      keyJson: await keyRes.json().catch(() => ({})),
    })),
  ]);

  if (credSettled.status === 'fulfilled') {
    const { credRes, credJson } = credSettled.value;
    if (credRes.ok && credJson?.data) {
      const totalCredits = Number(credJson.data.total_credits);
      const totalUsage = Number(credJson.data.total_usage);
      const remaining =
        Number.isFinite(totalCredits) && Number.isFinite(totalUsage)
          ? totalCredits - totalUsage
          : null;
      balance = {
        ...balance,
        ok: true,
        totalCredits: Number.isFinite(totalCredits) ? totalCredits : null,
        totalUsage: Number.isFinite(totalUsage) ? totalUsage : null,
        remainingUsd: remaining,
        source: 'credits',
        error: null,
      };
    } else if (!credRes.ok) {
      balance.error =
        credJson?.error?.message || `credits HTTP ${credRes.status}`;
    }
  } else {
    balance.error = credSettled.reason?.message || String(credSettled.reason);
  }

  if (keySettled.status === 'fulfilled') {
    const { keyRes, keyJson } = keySettled.value;
    if (keyRes.ok && keyJson?.data) {
      const d = keyJson.data;
      const limitRem =
        d.limit_remaining != null && Number.isFinite(Number(d.limit_remaining))
          ? Number(d.limit_remaining)
          : d.effective_budget?.remaining_usd != null
            ? Number(d.effective_budget.remaining_usd)
            : null;
      balance.label = d.label || null;
      balance.keyUsage =
        d.usage != null && Number.isFinite(Number(d.usage))
          ? Number(d.usage)
          : null;
      balance.limitRemaining = limitRem;
      // Если /credits не сработал — показываем остаток по лимиту ключа
      if (!balance.ok && limitRem != null) {
        balance.ok = true;
        balance.remainingUsd = limitRem;
        balance.source = 'key';
        balance.error = null;
      } else if (balance.ok) {
        balance.error = null;
      }
    }
  }

  creditsCache = { at: Date.now(), balance };
  return balance;
}

/**
 * Persist OPENROUTER_MODEL into .env and process.env.
 */
export function setModel(modelId) {
  const id = String(modelId || '').trim();
  if (!id || !id.includes('/')) {
    throw new Error('Invalid model id (expected provider/model)');
  }
  loadEnvFile();
  let text = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : '';
  if (/^OPENROUTER_MODEL=/m.test(text)) {
    text = text.replace(/^OPENROUTER_MODEL=.*$/m, `OPENROUTER_MODEL=${id}`);
  } else {
    text = text.trimEnd() + `\nOPENROUTER_MODEL=${id}\n`;
  }
  writeFileSync(ENV_PATH, text, 'utf8');
  process.env.OPENROUTER_MODEL = id;
  return id;
}

/**
 * List models from OpenRouter GET /api/v1/models (cached).
 * Prefer models that support tools (needed by recruiter agent).
 */
export async function listModels({ toolsOnly = true, refresh = false } = {}) {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('OPENROUTER_API_KEY missing');

  if (!refresh && modelsCache && Date.now() - modelsCache.at < MODELS_CACHE_MS) {
    return filterModels(modelsCache.models, toolsOnly);
  }

  const res = await fetch(MODELS_URL, {
    headers: authHeaders(apiKey),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenRouter models HTTP ${res.status}`);
  }
  const raw = Array.isArray(data.data) ? data.data : [];
  modelsCache = { at: Date.now(), models: raw };
  return filterModels(raw, toolsOnly);
}

function filterModels(raw, toolsOnly) {
  let list = raw.map((m) => {
    const promptPerM = perTokenToPerMillion(m.pricing?.prompt);
    const completionPerM = perTokenToPerMillion(m.pricing?.completion);
    const params = m.supported_parameters || [];
    return {
      id: m.id,
      name: m.name || m.id,
      context_length: m.context_length || null,
      prompt_per_million: promptPerM,
      completion_per_million: completionPerM,
      prompt_label: formatUsdPerMillion(promptPerM),
      completion_label: formatUsdPerMillion(completionPerM),
      // Human label for <select>: name + prices
      label: `${m.name || m.id}  ·  in ${formatUsdPerMillion(promptPerM)} / out ${formatUsdPerMillion(completionPerM)} per 1M`,
      supports_tools: params.includes('tools'),
      modality: m.architecture?.modality || '',
    };
  });

  if (toolsOnly) {
    list = list.filter((m) => m.supports_tools);
  }
  // Skip weird batch-only ids unless explicitly selected later
  list = list.filter((m) => !String(m.id).includes(':batch'));

  list.sort((a, b) => {
    // Named models with known price first; dynamic (null) last
    const pa = a.prompt_per_million;
    const pb = b.prompt_per_million;
    if (pa == null && pb != null) return 1;
    if (pb == null && pa != null) return -1;
    if (pa != null && pb != null && pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name);
  });
  return list;
}

/**
 * Достаём «размышления» модели из ответа OpenRouter (если модель их отдаёт).
 * Источники: message.reasoning, reasoning_content, reasoning_details[].text/summary.
 * Зашифрованные куски (reasoning.encrypted) пропускаем — это не текст для UI.
 */
export function extractReasoning(message) {
  if (!message || typeof message !== 'object') return '';
  const parts = [];
  if (typeof message.reasoning === 'string' && message.reasoning.trim()) {
    parts.push(message.reasoning.trim());
  }
  if (typeof message.reasoning_content === 'string' && message.reasoning_content.trim()) {
    parts.push(message.reasoning_content.trim());
  }
  const details = message.reasoning_details;
  if (Array.isArray(details)) {
    for (const d of details) {
      if (!d || typeof d !== 'object') continue;
      if (d.type === 'reasoning.encrypted') continue;
      const t = d.text || d.summary || '';
      if (typeof t === 'string' && t.trim()) parts.push(t.trim());
    }
  }
  // Уникальные куски, склеиваем
  const uniq = [...new Set(parts.filter(Boolean))];
  return uniq.join('\n\n');
}

/**
 * One chat completion request. Supports tools (function calling).
 * @param {object} opts
 * @param {Array} opts.messages
 * @param {Array} [opts.tools]
 * @param {string} [opts.model]
 * @param {number} [opts.temperature]
 * @param {number} [opts.max_tokens]
 * @param {boolean} [opts.includeReasoning] — просить reasoning tokens (OpenRouter)
 * @param {'low'|'medium'|'high'} [opts.reasoningEffort]
 */
export async function chatCompletions({
  messages,
  tools,
  model = getModel(),
  temperature = 0.3,
  max_tokens = 16384,
  includeReasoning = true,
  reasoningEffort = null,
}) {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error(
      'OPENROUTER_API_KEY is missing. Create .env from .env.example and set your key from https://openrouter.ai/keys'
    );
  }

  const body = {
    model,
    messages,
    temperature,
    max_tokens,
  };
  if (tools?.length) body.tools = tools;
  // Просим reasoning, если модель умеет — иначе OpenRouter обычно игнорирует поле
  if (includeReasoning) {
    body.include_reasoning = true;
    const effort =
      reasoningEffort ||
      (process.env.OPENROUTER_REASONING_EFFORT || '').trim() ||
      null;
    if (effort) body.reasoning = { effort };
  }

  async function postOnce(payload) {
    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        ...authHeaders(apiKey),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }

  let { res, data } = await postOnce(body);
  // Если модель ругается на include_reasoning / reasoning — повторяем без них
  if (
    !res.ok &&
    includeReasoning &&
    /reason/i.test(String(data?.error?.message || JSON.stringify(data)))
  ) {
    const fallback = { ...body };
    delete fallback.include_reasoning;
    delete fallback.reasoning;
    ({ res, data } = await postOnce(fallback));
  }

  if (!res.ok) {
    const detail = data?.error?.message || JSON.stringify(data).slice(0, 500);
    throw new Error(`OpenRouter HTTP ${res.status}: ${detail}`);
  }
  if (!data?.choices?.[0]?.message) {
    throw new Error(`OpenRouter unexpected response: ${JSON.stringify(data).slice(0, 500)}`);
  }
  return data;
}
