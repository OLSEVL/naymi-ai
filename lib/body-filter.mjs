/**
 * Keyword filter по описанию вакансии (+ title).
 *
 * Раньше title игнорировали: на сайтах в заголовке бывает шум.
 * Но DOU/RSS часто кладёт ключевые слова (AI/ML, Computer Vision) только
 * в title, а в description — «продуктовая» вода без PHP/LLM → ложный отсев.
 * Поэтому positive/negative смотрят на title + body + techStack.
 */

/**
 * Match keyword in haystack.
 * Одиночные токены — word-boundary (Intern ≠ international).
 * Фразы / .NET / Node.js — includes.
 */
export function keywordHit(hay, keyword) {
  const k = String(keyword || '')
    .toLowerCase()
    .trim();
  if (!k || !hay) return false;
  if (/\s/.test(k) || /[^a-z0-9а-яёіїєґ]/i.test(k)) {
    return hay.includes(k);
  }
  const re = new RegExp(
    `(?:^|[^a-z0-9а-яёіїєґ_])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9а-яёіїєґ_])`,
    'i'
  );
  return re.test(hay);
}

/**
 * Текст для фильтра: title + body + techStack.
 * Title нужен: RSS DOU AI/ML часто без стека в description.
 */
export function offerBodyHaystack(offer) {
  return [
    offer?.title,
    offer?.body,
    Array.isArray(offer?.techStack) ? offer.techStack.join(' ') : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .trim();
}

/**
 * @param {object} cfg — { positive: string[], negative: string[] }
 * @returns {(offer: object) => boolean}
 */
export function buildBodyFilter(cfg) {
  const pos = (cfg?.positive || []).map((s) => String(s).toLowerCase());
  const neg = (cfg?.negative || []).map((s) => String(s).toLowerCase());
  if (!pos.length && !neg.length) return () => true;

  return (offer) => {
    const hay = offerBodyHaystack(offer);
    // Совсем пусто (нет ни title, ни body) — отбрасываем
    if (!hay || hay.length < 3) return false;
    const okPos = !pos.length || pos.some((k) => keywordHit(hay, k));
    const hitNeg = neg.some((k) => keywordHit(hay, k));
    return okPos && !hitNeg;
  };
}

/** cfg из ua-feeds.yml (body_filter); legacy title_filter — на случай старых конфигов. */
export function resolveBodyFilterConfig(config) {
  return config?.body_filter || config?.title_filter || { positive: [], negative: [] };
}
