/**
 * Собирает ATS CV HTML из cv.md + templates/cv-template.html (язык EN, без JD).
 * Usage: node scripts/build-cv-html.mjs [output.html]
 */
import { readFile, writeFile, mkdir } from 'fs/promises';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = resolve(process.argv[2] || resolve(root, 'output', 'cv-oleg-siekhin.html'));

const esc = (s) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function job({ company, period, role, location, bullets }) {
  const lis = bullets.map((b) => `<li>${b}</li>`).join('\n        ');
  return `
    <div class="job avoid-break">
      <div class="job-header">
        <span class="job-company">${esc(company)}</span>
        <span class="job-period">${esc(period)}</span>
      </div>
      <div class="job-role">${esc(role)}${location ? ` <span class="job-location">· ${esc(location)}</span>` : ''}</div>
      <ul>
        ${lis}
      </ul>
    </div>`;
}

function project({ title, badge, desc, tech }) {
  return `
    <div class="project avoid-break">
      <div><span class="project-title">${esc(title)}</span>${badge ? `<span class="project-badge">${esc(badge)}</span>` : ''}</div>
      <div class="project-desc">${esc(desc)}</div>
      ${tech ? `<div class="project-tech">${esc(tech)}</div>` : ''}
    </div>`;
}

const competencies = [
  'MCP servers & AI agents',
  'RAG / embeddings / vector DBs',
  'LLM multi-provider (OpenAI, Anthropic, Gemini)',
  'Python / FastAPI',
  'PHP Laravel / Yii2 / Symfony',
  'REST API & OpenAPI',
  'Docker / Linux',
  'ERP / CRM / SQL integrations',
]
  .map((t) => `<span class="competency-tag">${esc(t)}</span>`)
  .join('\n      ');

const experience = [
  job({
    company: 'LEMAN',
    period: '04.2025 – Present',
    role: 'AI Engineer',
    bullets: [
      'Analyzed internal processes and prioritized high-ROI AI automation across sales, procurement, production, and warehouse',
      'Integrated LLM providers (OpenAI, Anthropic, Gemini) and evaluated local models (Llama, Qwen, Mistral, DeepSeek) for on-prem use',
      'Designed MCP servers so ChatGPT/Claude could securely query ERP, CRM, databases, files, and internal APIs',
      'Built AI agents with tool/function calling for managers, technologists, procurement, and leadership',
      'Implemented RAG over documentation, tech cards, and internal knowledge bases (embeddings + vector store)',
      'Connected AI to REST APIs, SQL, and n8n-style workflows; enforced access control for corporate AI data',
      '<strong>Stack:</strong> Python, FastAPI, MCP, RAG, Qdrant/pgvector, LangChain/LangGraph, PyTorch, Ollama/vLLM, Docker, PostgreSQL/MS SQL',
    ],
  }),
  job({
    company: 'Qualium Systems',
    period: '03.2024 – 03.2025',
    role: 'PHP / AI Backend Developer',
    location: 'qualium-systems.com',
    bullets: [
      'Integrated OpenAI / ChatGPT APIs into Laravel for assistants, text generation, and content drafting',
      'Built prompt templates and lightweight RAG over product docs (embeddings + Postgres)',
      'Exposed LLM features via REST APIs with auth, rate limits, and usage logging (Swagger/OpenAPI)',
      'Yii2/Laravel delivery plus Redis, queues, Horizon (async LLM jobs), Docker/Linux',
      '<strong>Stack:</strong> PHP 7–8, Laravel, Yii2, OpenAI API, RAG, Redis, Horizon, Docker',
    ],
  }),
  job({
    company: 'Brander',
    period: '11.2022 – 02.2024',
    role: 'PHP Developer (LLM integrations)',
    location: 'branderstudio.com',
    bullets: [
      'Shipped GPT/OpenAI API hooks in Yii2 for content generation, SEO drafts, and chat widgets',
      'Prompt flows with timeouts, retries, and safe fallbacks for production stability',
      'Modernized Yii2 backends and REST APIs; AI-assisted admin/frontend UX',
      '<strong>Stack:</strong> PHP 7, Yii2, OpenAI / GPT API, REST, Linux',
    ],
  }),
  job({
    company: 'OxTech',
    period: '03.2022 – 11.2022',
    role: 'Full-Stack PHP Developer',
    bullets: [
      'Developed backend and frontend features; delivered REST APIs with Swagger',
      '<strong>Stack:</strong> PHP 7, Symfony 4, Docker, Linux, Swagger',
    ],
  }),
  job({
    company: 'Wizardsdev',
    period: '02.2021 – 02.2022',
    role: 'Backend PHP Developer',
    bullets: [
      'Built Symfony REST APIs and a Laravel mailing project',
      '<strong>Stack:</strong> PHP 7, Symfony, Laravel, MySQL, Docker, GitLab',
    ],
  }),
  job({
    company: 'Intertelecom',
    period: '10.2016 – 03.2021',
    role: 'PHP Developer',
    location: 'telecom / billing',
    bullets: [
      'Owned backend of multiple internal and customer-facing PHP services (Yii2, Laravel)',
      'Integrated payment systems and billing APIs; optimized and profiled high-availability services',
      '<strong>Stack:</strong> PHP 5/7, Laravel, Yii2, MySQL/MariaDB, PostgreSQL, Docker',
    ],
  }),
  job({
    company: 'Teletrade',
    period: '10.2012 – 10.2016',
    role: 'Full-Stack Developer',
    bullets: [
      'Delivered company web projects end-to-end (Yii, CMS, custom PHP); Linux admin and basic SEO',
      '<strong>Stack:</strong> Yii, Joomla, WordPress, PHP/MySQL, JavaScript, HTML/CSS',
    ],
  }),
  job({
    company: 'Citrus Discount',
    period: '01.2011 – 10.2012',
    role: 'PHP / Web Developer',
    bullets: [
      'Built and maintained Bitrix / Zend sites for e-commerce and discount platforms',
      'Optimized MySQL queries, ran data migrations, and hardened services against DDoS',
      '<strong>Stack:</strong> PHP, Bitrix, Zend, MySQL',
    ],
  }),
  job({
    company: 'WEB-studio',
    period: '07.2010 – 12.2011',
    role: 'Full-Stack Developer',
    bullets: [
      'Developed and supported client websites on Joomla, WordPress, and custom PHP/MySQL',
      'Handled ongoing feature work, bugfixes, and content-site maintenance',
      '<strong>Stack:</strong> PHP, Joomla, WordPress, MySQL',
    ],
  }),
  job({
    company: 'jcsystem.de',
    period: '09.2008 – 06.2010',
    role: 'CMS / Web Developer',
    bullets: [
      'Implemented and customized CMS solutions (Joomla / WordPress) and custom CMS modules',
      'Performed basic SEO setup and ongoing site support for client projects',
      '<strong>Stack:</strong> PHP, Joomla, WordPress, SEO',
    ],
  }),
  job({
    company: 'Intercom',
    period: '09.2005 – 09.2008',
    role: 'System Administrator / PHP Developer',
    bullets: [
      'Administered Linux, FreeBSD, and Windows servers (mail, DNS, VPN)',
      'Built and supported small PHP sites alongside DevOps-leaning infrastructure work',
      '<strong>Stack:</strong> Linux, FreeBSD, Windows Server, PHP, mail/DNS/VPN',
    ],
  }),
].join('\n');

const projects = [
  project({
    title: 'LEMAN — Corporate AI platform (MCP / RAG / agents)',
    badge: 'AI',
    desc: 'Internal MCP servers, multi-LLM agents, and RAG over ERP/CRM/docs — from PoC to production workflows.',
    tech: 'Python · FastAPI · MCP · RAG · LangChain · PyTorch · Qdrant/pgvector · Docker',
  }),
  project({
    title: 'Qualium — Laravel / Yii2 APIs & high-load',
    badge: 'Backend',
    desc: 'REST APIs with OpenAPI, Redis queues and Laravel Horizon for production high-load scenarios.',
    tech: 'PHP · Laravel · Yii2 · Redis · Horizon · Docker',
  }),
  project({
    title: 'Intertelecom — Billing & payments services',
    badge: 'Telecom',
    desc: 'Owned multiple PHP backends; payment/billing API integrations in a high-availability telecom domain.',
    tech: 'PHP · Laravel · Yii2 · MySQL · PostgreSQL',
  }),
].join('\n');

const education = `
    <div class="edu-item">
      <div class="edu-header">
        <div class="edu-title"><span class="edu-org">Odessa State Economic University</span> — Finance</div>
        <span class="edu-year">Odesa</span>
      </div>
    </div>
    <div class="edu-item">
      <div class="edu-header">
        <div class="edu-title"><span class="edu-org">Ukrainian State Academy of Telecommunications (A.S. Popov)</span> — TKS</div>
        <span class="edu-year">Odesa</span>
      </div>
    </div>`;

const skills = `
    <div class="skills-grid">
      <div class="skill-item"><span class="skill-category">AI / LLM:</span> OpenAI, Anthropic, Gemini; Ollama/Llama/Qwen/Mistral/DeepSeek; MCP; agents; RAG; LangChain/LangGraph; PyTorch; LoRA/QLoRA</div>
      <div class="skill-item"><span class="skill-category">Languages:</span> Python, PHP 7–8, JavaScript, SQL, HTML, CSS</div>
      <div class="skill-item"><span class="skill-category">Frameworks:</span> FastAPI, Laravel, Yii 1/2, Symfony 4+</div>
      <div class="skill-item"><span class="skill-category">Data:</span> PostgreSQL, MS SQL, MySQL, MariaDB, Redis, Qdrant/pgvector</div>
      <div class="skill-item"><span class="skill-category">Infra:</span> Linux, Docker, Git, AWS basics, n8n, OAuth, ERP/CRM/WMS integrations</div>
      <div class="skill-item"><span class="skill-category">English:</span> Pre-Intermediate (can interview in English)</div>
    </div>`;

const summary =
  'Backend and AI engineer with 15+ years of commercial experience. Recently focused on embedding LLMs into internal business processes: MCP servers, AI agents, RAG over corporate knowledge, and integrations with ERP/CRM/SQL/APIs. Strong foundation in PHP (Laravel, Yii2, Symfony), REST APIs, high-load optimization, Docker/Linux. Looking for remote or hybrid roles in AI Engineering / Backend where AI delivery meets solid production engineering.';

let html = await readFile(resolve(root, 'templates', 'cv-template.html'), 'utf-8');
const map = {
  LANG: 'en',
  PAGE_WIDTH: '210mm',
  NAME: 'Oleg Siekhin',
  EMAIL: 'sehin.oleg@gmail.com',
  LINKEDIN_URL: 'https://www.linkedin.com/in/oleg-siekhin-35a68a10b/',
  LINKEDIN_DISPLAY: 'linkedin.com/in/oleg-siekhin-35a68a10b',
  PORTFOLIO_URL: 'tel:+380990252108',
  PORTFOLIO_DISPLAY: '+380 99 025 21 08',
  LOCATION: 'Odesa, Ukraine · Remote / hybrid',
  SECTION_SUMMARY: 'Professional Summary',
  SUMMARY_TEXT: summary,
  SECTION_COMPETENCIES: 'Core Competencies',
  COMPETENCIES: competencies,
  SECTION_EXPERIENCE: 'Work Experience',
  EXPERIENCE: experience,
  SECTION_PROJECTS: 'Projects',
  PROJECTS: projects,
  SECTION_EDUCATION: 'Education',
  EDUCATION: education,
  SECTION_CERTIFICATIONS: 'Languages',
  CERTIFICATIONS: `<div class="cert-item"><span class="cert-title">English — Pre-Intermediate (interview-ready)</span><span class="cert-year">UA / RU — native</span></div>`,
  SECTION_SKILLS: 'Skills',
  SKILLS: skills,
};

for (const [k, v] of Object.entries(map)) {
  html = html.split(`{{${k}}}`).join(v);
}

await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, html, 'utf-8');
console.log('HTML:', outPath);
