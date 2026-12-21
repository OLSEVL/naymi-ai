/**
 * Unified career portal — один процесс Naymi Admin (:3740):
 *   Рекрутер (/recruiter) + Монитор (/monitor), оба same-origin iframe.
 * Внешний JobWatcher (:5173) больше не нужен.
 */

/**
 * @returns {string} HTML
 */
export function pagePortal() {
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Naymi Portal</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700&family=Source+Sans+3:wght@400;600&display=swap" rel="stylesheet">
<style>
:root {
  --bg: #0f1419;
  --panel: #171d25;
  --line: #2a3441;
  --text: #e8eef5;
  --muted: #8b9bb0;
  --accent: #e8a23a;
  --chip: #243041;
}
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body {
  font-family: "Source Sans 3", system-ui, sans-serif;
  color: var(--text);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}
.portal-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 18px;
  background: color-mix(in srgb, var(--panel) 94%, transparent);
  border-bottom: 1px solid var(--line);
}
.portal-brand {
  font-family: Outfit, sans-serif;
  font-weight: 700;
  font-size: 1.15rem;
  letter-spacing: -.02em;
}
.portal-brand span { color: var(--accent); }
.portal-sub { color: var(--muted); font-size: .8rem; margin-top: 2px; }
.portal-tabs { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.portal-tabs button, .portal-tabs a {
  appearance: none; border: 1px solid var(--line); cursor: pointer;
  font: 600 .88rem Outfit, sans-serif;
  padding: .5rem .9rem; border-radius: 10px;
  background: var(--chip); color: var(--text); text-decoration: none;
}
.portal-tabs button.active {
  background: var(--accent); color: #1a1208; border-color: transparent;
}
.portal-tabs a.ghost { opacity: .85; font-size: .8rem; }
.portal-frame-wrap {
  flex: 1 1 auto;
  position: relative;
  min-height: 0;
  background: #0a0e13;
}
.portal-frame-wrap iframe {
  position: absolute; inset: 0;
  width: 100%; height: 100%;
  border: 0; background: #0a0e13;
}
.portal-frame-wrap iframe.hidden { display: none; }
</style>
</head>
<body>
  <header class="portal-bar">
    <div>
      <div class="portal-brand">Naymi <span>Portal</span></div>
      <div class="portal-sub">Рекрутер + монитор · один процесс, без мостов</div>
    </div>
    <nav class="portal-tabs" role="tablist">
      <button type="button" id="tab-recruiter" class="active" data-view="recruiter" role="tab" aria-selected="true">Рекрутер</button>
      <button type="button" id="tab-monitor" data-view="monitor" role="tab" aria-selected="false">Монитор</button>
      <a class="ghost" href="/settings" target="_blank" rel="noopener">Настройки ↗</a>
    </nav>
  </header>
  <div class="portal-frame-wrap">
    <iframe id="frame-recruiter" title="Naymi Recruiter" src="/recruiter?embed=1"></iframe>
    <iframe id="frame-monitor" class="hidden" title="Naymi Monitor" src="/monitor?embed=1"></iframe>
  </div>
<script>
(function () {
  const tabs = {
    recruiter: document.getElementById('tab-recruiter'),
    monitor: document.getElementById('tab-monitor'),
  };
  const frames = {
    recruiter: document.getElementById('frame-recruiter'),
    monitor: document.getElementById('frame-monitor'),
  };

  function setView(view) {
    const next = view === 'monitor' ? 'monitor' : 'recruiter';
    history.replaceState(null, '', next === 'monitor' ? '/#monitor' : '/#recruiter');
    for (const key of Object.keys(tabs)) {
      const on = key === next;
      tabs[key].classList.toggle('active', on);
      tabs[key].setAttribute('aria-selected', on ? 'true' : 'false');
      frames[key].classList.toggle('hidden', !on);
    }
  }

  tabs.recruiter.addEventListener('click', () => setView('recruiter'));
  tabs.monitor.addEventListener('click', () => setView('monitor'));

  const hash = (location.hash || '').replace(/^#/, '');
  setView(hash === 'monitor' ? 'monitor' : 'recruiter');
  window.addEventListener('hashchange', () => {
    const h = (location.hash || '').replace(/^#/, '');
    setView(h === 'monitor' ? 'monitor' : 'recruiter');
  });
})();
</script>
</body>
</html>`;
}
