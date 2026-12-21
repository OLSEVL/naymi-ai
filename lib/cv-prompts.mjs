/**
 * Редактируемые system-промпты для кнопки CV (OpenRouter).
 * Треки по PDF-резюме:
 *   ai      → Oleg_Siekhin_AI_Backend_Resume / resume_en_improved.html
 *   php     → Oleg_Siekhin_PHP_Backend_Resume / resume_php_improved.html
 *   devops  → Oleg_Siekhin_DevOps_Engineer_Resume / resume_devops_improved.html
 *   python  → Oleg_Siekhin_Python_Developer_Resume / resume_python_improved.html
 *   support → Oleg_Siekhin_Technical_Support_Resume / resume_support_improved.html
 * Файл: config/cv-prompts.yml — если пусто/нет, берём DEFAULT_* из кода.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROMPTS_PATH = join(ROOT, 'config', 'cv-prompts.yml');

/** Общие правила адаптации HTML-резюме (все треки). */
const COMMON_RULES = `Правила:
- Сохрани ТОТ ЖЕ CSS (блок <style>), структуру, имена классов и блок контактов.
- Все работодатели, даты, образование — только правда. НИКОГДА не выдумывай работодателей, дипломы или навыки, которых нет у кандидата.
- МОЖНО: переписать headline/title и summary, переставить/перефразировать буллеты, усилить совпадающие навыки, естественно вставить ключевые слова из JD.
- НЕ выделяй ключевые слова, технологии и названия ролей жирным (<strong>, <b>) в summary, буллетах и остальном тексте — пиши обычным шрифтом. Теги <strong> допустимы только как подписи строк в блоке .skills-grid (как в шаблоне).
- Язык текста резюме — английский (как в шаблоне). Даты оставь как в шаблоне (например 04.2025 – Present).
- На выходе ТОЛЬКО полный HTML-документ (без комментариев вне HTML; при необходимости один html-fence).`;

/** Дефолт AI Backend — подгонка под AI/LLM/MCP трек */
export const DEFAULT_PROMPT_AI = `Ты адаптируешь готовое HTML-резюме под одну вакансию AI / Backend.

${COMMON_RULES}
- Акцент на AI/LLM/MCP/RAG/агенты/Python/backend — это трек AI Backend. Не уводи CV в чистый DevOps, техподдержку или Senior PHP.
- Трек шаблона: {{template_label}} ({{pdf_hint}}).`;

/** Дефолт PHP Backend */
export const DEFAULT_PROMPT_PHP = `Ты адаптируешь готовое HTML-резюме под одну вакансию Senior PHP / Backend.

${COMMON_RULES}
- Акцент на PHP, Laravel, Yii, Symfony, REST API, MySQL/Redis/очереди — это трек PHP Backend. Не уводи CV в AI/ML, Python-only или чистый DevOps.
- Трек шаблона: {{template_label}} ({{pdf_hint}}).`;

/** Дефолт DevOps */
export const DEFAULT_PROMPT_DEVOPS = `Ты адаптируешь готовое HTML-резюме под одну вакансию DevOps / SRE / Platform.

${COMMON_RULES}
- Акцент на Docker, Kubernetes, CI/CD, Linux, AWS/cloud, Terraform/scripting, Prometheus/Grafana — это трек DevOps. Не уводи CV в AI/ML и не делай упор на Senior PHP.
- Трек шаблона: {{template_label}} ({{pdf_hint}}).`;

/** Дефолт Python Developer */
export const DEFAULT_PROMPT_PYTHON = `Ты адаптируешь готовое HTML-резюме под одну вакансию Python Developer / Backend.

${COMMON_RULES}
- Акцент на Python, FastAPI, asyncio, REST API, SQL, Docker/Linux, automation/pipelines — это трек Python. Не уводи CV в чистый AI/ML-research и не делай headline «AI Engineer», если JD про Python backend.
- Трек шаблона: {{template_label}} ({{pdf_hint}}).`;

/** Дефолт Technical Support */
export const DEFAULT_PROMPT_SUPPORT = `Ты адаптируешь готовое HTML-резюме под одну вакансию Technical Support / Application Support / L1–L2.

${COMMON_RULES}
- Акцент на troubleshooting, Linux, tickets/incidents, application support, Docker/services, SQL basics, communication — это трек Support. Не уводи CV в Senior PHP developer или AI Engineer.
- Трек шаблона: {{template_label}} ({{pdf_hint}}).`;

/** @deprecated use DEFAULT_PROMPT_PHP — оставлен для старых импортов */
export const DEFAULT_PROMPT_HR = DEFAULT_PROMPT_PHP;

export const CV_PROMPT_IDS = ['ai', 'php', 'devops', 'python', 'support'];

/** Человекочитаемые ярлыки (Настройки + селект на /recruiter) */
export const CV_PROMPT_LABELS = {
  ai: 'AI Backend',
  php: 'PHP Backend',
  devops: 'DevOps',
  python: 'Python',
  support: 'Support',
};

/** Сигналы для auto-выбора трека */
export const AI_HINTS =
  /\b(ai|llm|ml|machine learning|data scien|nlp|rag|agentic|fastapi|pytorch|tensorflow|langchain|mcp|embeddings?|vector(?:\s*db)?|genai|generative ai)\b/i;
/** Сильные AI-сигналы (без fastapi) — чтобы «Python Developer» не уезжал в AI только из-за FastAPI в тексте */
export const AI_STRONG_HINTS =
  /\b(ai|llm|ml|machine learning|data scien|nlp|rag|agentic|pytorch|tensorflow|langchain|mcp|embeddings?|vector(?:\s*db)?|genai|generative ai|ai engineer|ai integration)\b/i;
export const PHP_HINTS =
  /\b(php|laravel|yii2?|symfony|magento|wordpress|drupal|backend.?php|fullstack.?php|senior.?php)\b/i;
export const DEVOPS_HINTS =
  /\b(devops|sre|site reliability|kubernetes|k8s|kubectl|docker|terraform|ansible|prometheus|grafana|ci\s*\/\s*cd|gitlab\s*ci|github\s*actions|jenkins|helm|argocd|infrastructure as code|\biac\b|aws|amazon web services|azure|gcp|google cloud|platform engineer|cloud engineer)\b/i;
export const PYTHON_HINTS =
  /\b(python|django|flask|fastapi|asyncio|pandas|numpy|backend.?python|python.?developer|python.?engineer)\b/i;
export const SUPPORT_HINTS =
  /\b(tech(?:nical)?\s*support|support\s*(engineer|specialist|manager|representative)|help\s*desk|service\s*desk|customer\s*support|application\s*support|it\s*support|l1|l2\s*support|поддержк|техпідтрим|техподдерж)\b/i;

function ensureDir() {
  mkdirSync(dirname(PROMPTS_PATH), { recursive: true });
}

/** Подстановка {{template_label}} / {{pdf_hint}} / {{template_id}} */
export function renderPromptTemplate(text, vars = {}) {
  return String(text || '')
    .replaceAll('{{template_label}}', vars.templateLabel ?? vars.template_label ?? '')
    .replaceAll('{{pdf_hint}}', vars.pdfHint ?? vars.pdf_hint ?? '')
    .replaceAll('{{template_id}}', vars.templateId ?? vars.template_id ?? '');
}

/**
 * Нормализация id промпта: legacy `hr` → `php`, `sre` → `devops`.
 * @param {string} id
 * @returns {'ai'|'php'|'devops'|'python'|'support'}
 */
export function normalizePromptId(id) {
  const f = String(id || '').toLowerCase();
  if (f === 'php' || f === 'hr') return 'php';
  if (f === 'devops' || f === 'sre' || f === 'platform') return 'devops';
  if (f === 'python' || f === 'py') return 'python';
  if (f === 'support' || f === 'sup' || f === 'helpdesk' || f === 'l2') return 'support';
  return 'ai';
}

/**
 * Скоринг треков по тексту вакансии.
 * @returns {'ai'|'php'|'devops'|'python'|'support'}
 */
export function scoreTrackId(text) {
  const t = String(text || '');
  const support = (t.match(SUPPORT_HINTS) || []).length;
  const devops = (t.match(DEVOPS_HINTS) || []).length;
  const php = (t.match(PHP_HINTS) || []).length;
  const python = (t.match(PYTHON_HINTS) || []).length;
  const aiStrong = (t.match(AI_STRONG_HINTS) || []).length;
  const ai = (t.match(AI_HINTS) || []).length;

  // Техподдержка — явный заголовок побеждает
  if (support > 0 && support >= devops && support >= php && support >= python && support >= aiStrong) {
    return 'support';
  }
  // DevOps/K8s/Docker стек
  if (devops > 0 && devops >= php && devops >= aiStrong && devops >= python) return 'devops';
  if (php > 0 && php >= aiStrong && php >= python) return 'php';
  // Python vs AI: сильный AI (LLM/ML/RAG) бьёт «просто Python»
  if (aiStrong > 0 && aiStrong >= python) return 'ai';
  if (python > 0) return 'python';
  if (ai > 0) return 'ai';
  return 'ai';
}

/**
 * @returns {{ ai: string, php: string, devops: string, python: string, support: string, path: string, fromFile: boolean, labels: typeof CV_PROMPT_LABELS }}
 */
export function loadCvPrompts() {
  ensureDir();
  let fromFile = false;
  let ai = DEFAULT_PROMPT_AI;
  let php = DEFAULT_PROMPT_PHP;
  let devops = DEFAULT_PROMPT_DEVOPS;
  let python = DEFAULT_PROMPT_PYTHON;
  let support = DEFAULT_PROMPT_SUPPORT;
  if (existsSync(PROMPTS_PATH)) {
    try {
      const raw = yaml.load(readFileSync(PROMPTS_PATH, 'utf8')) || {};
      if (typeof raw.ai === 'string' && raw.ai.trim()) {
        ai = raw.ai;
        fromFile = true;
      }
      if (typeof raw.php === 'string' && raw.php.trim()) {
        php = raw.php;
        fromFile = true;
      } else if (typeof raw.hr === 'string' && raw.hr.trim()) {
        php = raw.hr;
        fromFile = true;
      }
      if (typeof raw.devops === 'string' && raw.devops.trim()) {
        devops = raw.devops;
        fromFile = true;
      }
      if (typeof raw.python === 'string' && raw.python.trim()) {
        python = raw.python;
        fromFile = true;
      }
      if (typeof raw.support === 'string' && raw.support.trim()) {
        support = raw.support;
        fromFile = true;
      }
    } catch {
      /* битый yml → дефолты */
    }
  }
  return {
    ai,
    php,
    devops,
    python,
    support,
    path: 'config/cv-prompts.yml',
    fromFile,
    labels: CV_PROMPT_LABELS,
  };
}

/**
 * Сохранить промпты. Пустая строка → откат к дефолту для ключа.
 * @param {{ ai?: string, php?: string, hr?: string, devops?: string, python?: string, support?: string }} body
 */
export function saveCvPrompts(body = {}) {
  ensureDir();
  const cur = loadCvPrompts();
  const ai =
    body.ai != null ? String(body.ai).trim() || DEFAULT_PROMPT_AI : cur.ai;
  const phpRaw = body.php != null ? body.php : body.hr;
  const php =
    phpRaw != null
      ? String(phpRaw).trim() || DEFAULT_PROMPT_PHP
      : cur.php;
  const devops =
    body.devops != null
      ? String(body.devops).trim() || DEFAULT_PROMPT_DEVOPS
      : cur.devops;
  const python =
    body.python != null
      ? String(body.python).trim() || DEFAULT_PROMPT_PYTHON
      : cur.python;
  const support =
    body.support != null
      ? String(body.support).trim() || DEFAULT_PROMPT_SUPPORT
      : cur.support;
  const text =
    `# System-промпты для CV (OpenRouter). Текст инструкций — на русском.\n` +
    `# Треки соответствуют PDF-резюме:\n` +
    `#   ai      → Oleg_Siekhin_AI_Backend_Resume.pdf\n` +
    `#   php     → Oleg_Siekhin_PHP_Backend_Resume.pdf\n` +
    `#   devops  → Oleg_Siekhin_DevOps_Engineer_Resume.pdf\n` +
    `#   python  → Oleg_Siekhin_Python_Developer_Resume.pdf\n` +
    `#   support → Oleg_Siekhin_Technical_Support_Resume.pdf\n` +
    `# Плейсхолдеры: {{template_label}}, {{pdf_hint}}, {{template_id}}\n` +
    `# Пустой ключ → дефолт из кода при загрузке.\n` +
    yaml.dump(
      { ai, php, devops, python, support },
      { lineWidth: 100, noRefs: true }
    );
  writeFileSync(PROMPTS_PATH, text, 'utf8');
  return {
    ai,
    php,
    devops,
    python,
    support,
    path: 'config/cv-prompts.yml',
    fromFile: true,
    labels: CV_PROMPT_LABELS,
  };
}

/**
 * Выбор промпта: явный трек, иначе скоринг по title/JD.
 * @param {string} haystack
 * @param {string} [forced]
 * @param {{ title?: string, company?: string }} [meta]
 * @returns {'ai'|'php'|'devops'|'python'|'support'}
 */
export function pickPromptId(haystack, forced = 'auto', meta = {}) {
  const f = String(forced || 'auto').toLowerCase();
  const known = new Set([
    'ai',
    'php',
    'hr',
    'devops',
    'sre',
    'python',
    'py',
    'support',
    'sup',
    'helpdesk',
    'l2',
  ]);
  if (known.has(f)) return normalizePromptId(f);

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
 * Готовый system-текст для выбранного направления + подстановки трека HTML.
 */
export function resolveSystemPrompt(promptId, templateMeta = {}) {
  const id = normalizePromptId(promptId);
  const prompts = loadCvPrompts();
  const map = {
    ai: prompts.ai,
    php: prompts.php,
    devops: prompts.devops,
    python: prompts.python,
    support: prompts.support,
  };
  const defaults = {
    ai: DEFAULT_PROMPT_AI,
    php: DEFAULT_PROMPT_PHP,
    devops: DEFAULT_PROMPT_DEVOPS,
    python: DEFAULT_PROMPT_PYTHON,
    support: DEFAULT_PROMPT_SUPPORT,
  };
  const raw = map[id] || prompts.ai;
  const fallback = defaults[id] || DEFAULT_PROMPT_AI;
  const text = (raw && String(raw).trim()) || fallback;
  return {
    promptId: id,
    system: renderPromptTemplate(text, templateMeta),
  };
}

/**
 * Если HTML-шаблон auto — подобрать по выбранному промпту.
 */
export function suggestTemplateForPrompt(templateForced, promptId) {
  const t = String(templateForced || 'auto').toLowerCase();
  if (
    t === 'ai' ||
    t === 'php' ||
    t === 'devops' ||
    t === 'python' ||
    t === 'support'
  ) {
    return t;
  }
  return normalizePromptId(promptId);
}
