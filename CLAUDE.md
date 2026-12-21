# Naymi AI

Портал поиска вакансий: скан фидов → очередь `data/pipeline.md` → CV/PDF под JD.

## Запуск

```bash
npm run admin   # http://localhost:3740
```

## Что осталось в продукте

- **Admin / Monitor / Settings** — очередь, Watcher, Telegram, скан UA, логин порталов
- **Кнопка CV** — OpenRouter + шаблоны AI/PHP → PDF (`lib/tailor-cv.mjs`)
- **Сканеры** — `scan-ua.mjs`, `lib/ua-feeds.mjs`, `lib/eu-feeds.mjs`

## Что убрано

Режимы Claude/Cursor (`modes/oferta.md` и вся папка `modes/`), agent-recruiter CLI, batch/tracker/patterns/followup, cursor-inbox handoff.

Оценка вакансии A–F больше не часть продукта — только скан, очередь и резюме под JD.
