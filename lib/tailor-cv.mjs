/**
 * Подгонка резюме под конкретную вакансию.
 *
 * Базовые шаблоны (HTML → PDF, как Oleg_Siekhin_*_Resume.pdf):
 *   - output/resume_en_improved.html       → AI / Backend track
 *   - output/resume_php_improved.html      → PHP / Backend track
 *   - output/resume_devops_improved.html   → DevOps track
 *   - output/resume_python_improved.html   → Python Developer track
 *   - output/resume_support_improved.html  → Technical Support track
 *
 * Выбор шаблона: auto по keywords в title+JD, либо явно ai|php|devops|python|support.
 * LLM (OpenRouter) переписывает headline/summary/skills/bullets под JD
 * без выдуманных фактов, затем Playwright генерирует PDF.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import {
  chatCompletions,
  getApiKey,
  getModel,
  extractReasoning,
  extractUsage,
  formatUsdAmount,
} from './openrouter.mjs';
import {
  pickPromptId,
  resolveSystemPrompt,
  suggestTemplateForPrompt,
  scoreTrackId,
  AI_HINTS,
  PHP_HINTS,
  DEVOPS_HINTS,
  PYTHON_HINTS,
  SUPPORT_HINTS,
} from './cv-prompts.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUTPUT_DIR = join(ROOT, 'output');

/** HTML-источники PDF-шаблонов: AI / PHP / DevOps / Python / Support */
export const CV_TEMPLATES = {
  ai: {
    id: 'ai',
    label: 'AI Backend',
    htmlRel: 'output/resume_en_improved.html',
    pdfHint: 'Oleg_Siekhin_AI_Backend_Resume.pdf',
  },
  php: {
    id: 'php',
    label: 'PHP Backend',
    htmlRel: 'output/resume_php_improved.html',
    pdfHint: 'Oleg_Siekhin_PHP_Backend_Resume.pdf',
  },
  devops: {
    id: 'devops',
    label: 'DevOps',
    htmlRel: 'output/resume_devops_improved.html',
    pdfHint: 'Oleg_Siekhin_DevOps_Engineer_Resume.pdf',
  },
  python: {
    id: 'python',
    label: 'Python',
    htmlRel: 'output/resume_python_improved.html',
    pdfHint: 'Oleg_Siekhin_Python_Developer_Resume.pdf',
  },
  support: {
    id: 'support',
    label: 'Support',
    htmlRel: 'output/resume_support_improved.html',
    pdfHint: 'Oleg_Siekhin_Technical_Support_Resume.pdf',
  },
};

/**
 * Выбор HTML-трека: явный id, иначе скоринг.
 * Title/company важнее тела JD (на сайтах много шума: cookie, "AI" в футере…).
 * @param {string} haystack  полный текст (title+company+JD)
 * @param {string} [forced]
 * @param {{ title?: string, company?: string }} [meta]
 */
export function pickTemplateId(haystack, forced = 'auto', meta = {}) {
  const f = String(forced || 'auto').toLowerCase();
  if (
    f === 'ai' ||
    f === 'php' ||
    f === 'devops' ||
    f === 'python' ||
    f === 'support'
  ) {
    return f;
  }

  const titleBlob = `${meta.title || ''} ${meta.company || ''}`.trim();
  if (titleBlob) {
    const hasSignal =
      SUPPORT_HINTS.test(titleBlob) ||
      DEVOPS_HINTS.test(titleBlob) ||
      PHP_HINTS.test(titleBlob) ||
      PYTHON_HINTS.test(titleBlob) ||
      AI_HINTS.test(titleBlob);
    if (hasSignal) return scoreTrackId(titleBlob);
  }

  return scoreTrackId(haystack);
}

/**
 * ASCII-slug для имён PDF/HTML: кириллица в Content-Disposition ломала Node HTTP (500).
 * Оставляем только a-z0-9; иначе fallback «role».
 */
function slugPart(s, max = 40) {
  return (
    String(s || 'role')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max) || 'role'
  );
}

function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}

/** Скачивание JD: HTML → plain text для промпта */
async function fetchJdText(url, maxChars = 14000) {
  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, text: '', error: 'URL required' };
  }
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; NaymiAI/1.0; +https://github.com/punjet/naymi-ai)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(45000),
    });
    const raw = await res.text();
    const cleaned = raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      ok: res.ok,
      status: res.status,
      text: cleaned.slice(0, maxChars),
      truncated: cleaned.length > maxChars,
    };
  } catch (e) {
    return { ok: false, text: '', error: e.message };
  }
}

/** Достаём HTML из ответа модели (```html … ``` или сырой <!DOCTYPE) */
function extractHtml(content) {
  const s = String(content || '').trim();
  const fenced = s.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const doc = s.match(/<!DOCTYPE html[\s\S]*<\/html>/i);
  if (doc) return doc[0].trim();
  const htmlTag = s.match(/<html[\s\S]*<\/html>/i);
  if (htmlTag) return htmlTag[0].trim();
  return null;
}

/**
 * Убираем жирное выделение ключевых слов (<strong>/<b>) из текста резюме.
 * Подписи строк в .skills-grid оставляем как в шаблоне (это не keyword-highlight).
 */
export function stripCvKeywordBold(html) {
  const MARK = '<!--NAYMI_SKILLS_GRID_';
  const saved = [];
  let out = String(html || '').replace(
    /<div\s+class=["']skills-grid["'][^>]*>[\s\S]*?<\/div>/gi,
    (block) => {
      const i = saved.length;
      saved.push(block);
      return `${MARK}${i}-->`;
    }
  );
  // Снимаем вложенные <strong>/<b> (несколько проходов на случай вложенности)
  for (let n = 0; n < 4; n += 1) {
    const next = out.replace(/<(strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, '$2');
    if (next === out) break;
    out = next;
  }
  for (let i = 0; i < saved.length; i += 1) {
    out = out.replace(`${MARK}${i}-->`, saved[i]);
  }
  return out;
}

function assertCvHtml(html) {
  if (!html || html.length < 800) throw new Error('LLM returned empty/short HTML');
  if (!/<article[\s\S]*class=["']page["']/i.test(html) && !/<h1[\s\S]*Oleg/i.test(html)) {
    throw new Error('Tailored HTML missing expected CV structure');
  }
  if (!/<style[\s\S]*?<\/style>/i.test(html)) {
    throw new Error('Tailored HTML missing <style> block — refusing broken layout');
  }
  return html;
}

/**
 * Один вызов LLM: вернуть полный HTML CV на базе шаблона под JD.
 * Также забираем usage + полный request/response для файла *.or.json рядом с PDF.
 * @returns {{ html: string, reasoning: string, usage: object, llmExchange: object }}
 */
async function rewriteCvHtml({
  baseHtml,
  jdText,
  title,
  company,
  templateId,
  promptId,
  onLog,
}) {
  const tpl = CV_TEMPLATES[templateId];
  const model = getModel();
  const temperature = 0.25;
  const max_tokens = 16384;
  const includeReasoning = true;

  // System из config/cv-prompts.yml (ai|php) + плейсхолдеры трека HTML
  const { system, promptId: resolvedPrompt } = resolveSystemPrompt(promptId || 'ai', {
    templateLabel: tpl.label,
    pdfHint: tpl.pdfHint,
    templateId,
  });

  // User-сообщение тоже на русском (JD и HTML-шаблон остаются как есть)
  const user = `Должность: ${title || '—'}
Компания: ${company || '—'}
HTML-шаблон: ${templateId}
Трек промпта: ${resolvedPrompt}

=== ОПИСАНИЕ ВАКАНСИИ (JD) ===
${jdText || '(тела JD нет — адаптируй только по должности/компании)'}

=== БАЗОВОЕ HTML-РЕЗЮМЕ ===
${baseHtml}`;

  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];

  // То, что реально уходит в OpenRouter (для аудита в админке)
  const requestPayload = {
    model,
    messages,
    temperature,
    max_tokens,
    include_reasoning: includeReasoning,
  };

  onLog?.(
    `🤖 OpenRouter ${model} · промпт ${resolvedPrompt} · HTML ${tpl.label}…`
  );
  const data = await chatCompletions({
    messages,
    temperature,
    max_tokens,
    includeReasoning,
    model,
  });

  // Токены/цена генерации — для таблицы PDF в Admin
  const usage = extractUsage(data);
  onLog?.(
    `📊 токены: ${usage.totalTokens} (in ${usage.promptTokens} / out ${usage.completionTokens}` +
      (usage.reasoningTokens ? ` · reasoning ${usage.reasoningTokens}` : '') +
      `) · цена ${formatUsdAmount(usage.costUsd)}`
  );

  const msg = data.choices[0].message || {};
  const reasoning = extractReasoning(msg);
  if (reasoning) {
    onLog?.('💭 РАЗМЫШЛЕНИЯ:');
    onLog?.(reasoning.slice(0, 8000));
    onLog?.('── конец размышлений ──');
  } else {
    onLog?.(
      'ℹ️ Модель не вернула reasoning tokens (обычный ответ). Шаги пайплайна всё равно в логе.'
    );
  }

  const content = msg.content || '';
  // Полный обмен для *.or.json (system + user + сырой ответ API)
  const llmExchange = {
    createdAt: new Date().toISOString(),
    promptId: resolvedPrompt,
    request: requestPayload,
    response: data,
    usage,
  };
  // После ответа модели снимаем <strong>/<b> с ключевых слов (skills-grid labels сохраняем)
  const html = stripCvKeywordBold(assertCvHtml(extractHtml(content)));
  return {
    html,
    reasoning,
    usage,
    llmExchange,
    promptId: resolvedPrompt,
  };
}

/** HTML → PDF через generate-pdf.mjs (Playwright) */
function generatePdf(htmlPath, pdfPath) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['generate-pdf.mjs', htmlPath, pdfPath, '--format=a4'],
      { cwd: ROOT, env: process.env, shell: false }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

/**
 * Полный цикл: fetch JD → pick prompt/template → LLM tailor → write HTML → PDF.
 * @param {{
 *   url: string,
 *   title?: string,
 *   company?: string,
 *   template?: 'auto'|'ai'|'php'|'devops',
 *   prompt?: 'auto'|'ai'|'php'|'devops',
 *   onLog?: (line: string) => void
 * }} opts
 */
export async function tailorCvForVacancy(opts = {}) {
  const url = String(opts.url || '').trim();
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  if (!url) throw new Error('url is required');
  if (!getApiKey()) throw new Error('OPENROUTER_API_KEY missing in .env');

  if (!existsSync(OUTPUT_DIR)) mkdirSync(OUTPUT_DIR, { recursive: true });

  onLog(`📥 скачиваю JD: ${url}`);
  const jd = await fetchJdText(url);
  onLog(
    jd.ok
      ? `   JD ok · ${jd.text.length} chars${jd.truncated ? ' (обрезано)' : ''}`
      : `   JD fail: ${jd.error || jd.status} — работаю по title`
  );

  const haystack = [opts.title, opts.company, jd.text].filter(Boolean).join('\n');
  // Промпт AI|PHP|DevOps (из настроек) — явно или auto по JD
  const promptId = pickPromptId(haystack, opts.prompt || 'auto', {
    title: opts.title,
    company: opts.company,
  });
  onLog(`🧭 промпт: ${promptId}${opts.prompt && opts.prompt !== 'auto' ? ' (ручной)' : ' (auto)'}`);

  // HTML-шаблон: явный ai|php|devops, иначе подсказываем по промпту
  let templateForced = opts.template || 'auto';
  if (String(templateForced).toLowerCase() === 'auto') {
    templateForced = suggestTemplateForPrompt('auto', promptId);
  }
  const templateId = pickTemplateId(haystack, templateForced, {
    title: opts.title,
    company: opts.company,
  });
  const tpl = CV_TEMPLATES[templateId];
  onLog(`📄 шаблон HTML: ${tpl.label} (${tpl.htmlRel})`);
  const basePath = join(ROOT, tpl.htmlRel);
  if (!existsSync(basePath)) {
    throw new Error(`Template HTML missing: ${tpl.htmlRel}`);
  }
  const baseHtml = readFileSync(basePath, 'utf8');

  const { html: tailored, reasoning, usage, llmExchange } = await rewriteCvHtml({
    baseHtml,
    jdText: jd.ok ? jd.text : `Fetch failed (${jd.error || jd.status}). Title: ${opts.title}`,
    title: opts.title,
    company: opts.company,
    templateId,
    promptId,
    onLog,
  });
  onLog(`✏️ HTML готов · ${tailored.length} chars`);

  // Имя файла: компания или кусок роли, чтобы не было «cv-…-company-…»
  const companySlug = slugPart(opts.company || opts.title || 'role', 28);
  const roleSlug = slugPart(opts.title || 'role', 36);
  const stamp = todayStamp();
  const baseName = `cv-${templateId}-${companySlug}-${roleSlug}-${stamp}`;
  const htmlName = `${baseName}.html`;
  const pdfName = `${baseName}.pdf`;
  // Полный лог OpenRouter рядом с PDF (не в cv-by-url.json — слишком большой)
  const logName = `${baseName}.or.json`;
  const htmlPath = join(OUTPUT_DIR, htmlName);
  const pdfPath = join(OUTPUT_DIR, pdfName);
  const logPath = join(OUTPUT_DIR, logName);

  writeFileSync(htmlPath, tailored, 'utf8');
  onLog(`💾 ${htmlName}`);

  // Сохраняем запрос (system+user) + параметры + полный ответ модели
  const logDoc = {
    ...llmExchange,
    url,
    title: opts.title || null,
    company: opts.company || null,
    prompt: promptId,
    template: templateId,
    templateLabel: tpl.label,
    pdf: pdfName,
    html: htmlName,
  };
  writeFileSync(logPath, JSON.stringify(logDoc, null, 2) + '\n', 'utf8');
  onLog(`🧾 лог OpenRouter → ${logName}`);

  onLog('🖨 Playwright → PDF…');

  const pdfResult = await generatePdf(htmlPath, pdfPath);
  if (pdfResult.code !== 0 || !existsSync(pdfPath)) {
    throw new Error(
      `PDF generation failed: ${(pdfResult.stderr || pdfResult.stdout || '').slice(-1500)}`
    );
  }
  onLog((pdfResult.stdout || '').trim().split('\n').slice(-4).join('\n'));

  return {
    ok: true,
    prompt: promptId,
    template: templateId,
    templateLabel: tpl.label,
    model: usage?.model || getModel(),
    jdFetched: Boolean(jd.ok),
    jdChars: (jd.text || '').length,
    html: htmlName,
    pdf: pdfName,
    log: logName,
    htmlPath,
    pdfPath,
    logPath,
    url,
    title: opts.title || null,
    company: opts.company || null,
    hasReasoning: Boolean(reasoning),
    // Учёт OpenRouter — пишется в data/cv-by-url.json рядом с PDF
    usage: usage || null,
    promptTokens: usage?.promptTokens ?? null,
    completionTokens: usage?.completionTokens ?? null,
    totalTokens: usage?.totalTokens ?? null,
    costUsd: usage?.costUsd ?? null,
    generationId: usage?.generationId ?? null,
  };
}
