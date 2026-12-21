/**
 * Normalize various portal date formats to YYYY-MM-DD (local calendar day).
 */

const UA_MONTHS = {
  січня: 1,
  лютого: 2,
  березня: 3,
  квітня: 4,
  травня: 5,
  червня: 6,
  липня: 7,
  серпня: 8,
  вересня: 9,
  жовтня: 10,
  листопада: 11,
  грудня: 12,
};

/** @returns {string} YYYY-MM-DD or '' */
export function toDateISO(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  const ms = Date.parse(s);
  if (!Number.isNaN(ms)) return new Date(ms).toISOString().slice(0, 10);

  // Work.ua: "вакансія від 7 жовтня 2026"
  const ua = s.match(/(\d{1,2})\s+([а-яіїєґ]+)\s+(\d{4})/i);
  if (ua) {
    const day = Number(ua[1]);
    const month = UA_MONTHS[ua[2].toLowerCase()];
    const year = Number(ua[3]);
    if (month && day && year) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return '';
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/** YYYY-MM-DD минус N календарных дней (UTC). */
export function isoDaysAgo(days, now = new Date()) {
  const n = Number(days);
  if (!Number.isFinite(n) || n < 0) return todayISO();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - Math.floor(n));
  return d.toISOString().slice(0, 10);
}

/** DD.MM.YYYY / DD/MM/YYYY → YYYY-MM-DD (год 2 цифры → 20xx). */
export function dmyToISO(day, month, year) {
  const d = Number(day);
  const m = Number(month);
  let y = Number(year);
  if (!d || !m || !y) return '';
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Оценка даты публикации по «осталось N дней» (срок жизни объявления ≈ listingDays).
 * Ненадёжно, если реальный срок ≠ listingDays (JustJoin бывает 18/30/60).
 * @returns {string} YYYY-MM-DD или ''
 */
export function postedAtFromDaysLeft(daysLeft, { listingDays = 30 } = {}) {
  const left = Number(daysLeft);
  if (!Number.isFinite(left) || left < 0) return '';
  const life = Number(listingDays) > 0 ? Number(listingDays) : 30;
  const age = Math.max(0, life - left);
  return isoDaysAgo(age);
}

/**
 * published ≈ until − daysLeft (оба с карточки JustJoin).
 * «18 day left (until 17.11.2026)» → 2026-10-30, без допущения «срок всегда 30».
 */
export function postedAtFromUntilAndLeft(untilISO, daysLeft) {
  const until = toDateISO(untilISO);
  const left = Number(daysLeft);
  if (!until || !Number.isFinite(left) || left < 0) return '';
  const ms = Date.parse(`${until}T00:00:00.000Z`);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  d.setUTCDate(d.getUTCDate() - Math.floor(left));
  return d.toISOString().slice(0, 10);
}

/** JustJoin / общий: «18d left» | «18 day left» | «18 days left». */
const DAYS_LEFT_RE = /(\d+)\s*d(?:ays?)?\s*left/i;
/** «(until 17.11.2026)» рядом с days left. */
const UNTIL_RE = /until\s+(\d{1,2})[./](\d{1,2})[./](\d{2,4})/i;
/** «Published: 30.10.2026» на detail / иногда на карточке. */
const PUBLISHED_RE = /Published[:\s]+(\d{1,2})[./](\d{1,2})[./](\d{2,4})/i;

/**
 * JustJoin: дата публикации с карточки/detail.
 * Приоритет: Published: ДД.ММ.ГГГГ → New → until−daysLeft.
 * Важно: сайт пишет «18 day left», не только «18d left».
 * Оценку «возраст ≈ 30−left» НЕ используем по умолчанию — срок на JJ бывает 18/30/60.
 * @returns {string} YYYY-MM-DD или ''
 */
export function postedAtFromJustJoinCard(cardText, opts = {}) {
  const t = String(cardText || '');
  const pub = t.match(PUBLISHED_RE);
  if (pub) {
    const iso = dmyToISO(pub[1], pub[2], pub[3]);
    if (iso) return iso;
  }
  if (/\bNew\b/i.test(t)) return todayISO();

  const leftM = t.match(DAYS_LEFT_RE);
  const untilM = t.match(UNTIL_RE);
  if (leftM && untilM) {
    const untilIso = dmyToISO(untilM[1], untilM[2], untilM[3]);
    const fromUntil = postedAtFromUntilAndLeft(untilIso, leftM[1]);
    if (fromUntil) return fromUntil;
  }
  // Явный opt-in на старую эвристику (тесты / отладка)
  if (leftM && opts.guessListingDays) {
    return postedAtFromDaysLeft(leftM[1], {
      listingDays: opts.listingDays > 0 ? opts.listingDays : 30,
    });
  }
  return '';
}

/**
 * NoFluff: бейдж NOWA/NEW → сегодня; «zostało N dni» → оценка возраста.
 * @returns {string} YYYY-MM-DD или ''
 */
export function postedAtFromNoFluffText(text, { listingDays = 30 } = {}) {
  const t = String(text || '');
  if (/\bNOWA\b|\bNEW\b/i.test(t)) return todayISO();
  const m = t.match(/zostało\s+(\d+)\s*dn/i) || t.match(DAYS_LEFT_RE);
  if (!m) return '';
  return postedAtFromDaysLeft(m[1], { listingDays });
}

/**
 * Сортировка офферов: свежий postedAt сверху, без даты — в конец.
 * @param {Array<{ postedAt?: string, isNew?: boolean }>} items
 */
export function sortOffersNewestFirst(items) {
  return [...items].sort((a, b) => {
    if (!!a.isNew !== !!b.isNew) return a.isNew ? -1 : 1;
    const pa = a.postedAt || '';
    const pb = b.postedAt || '';
    if (pa && pb && pa !== pb) return pa < pb ? 1 : -1;
    if (pa && !pb) return -1;
    if (!pa && pb) return 1;
    return 0;
  });
}

/**
 * Сколько календарных дней прошло с YYYY-MM-DD (UTC-полночь для стабильности).
 * @returns {number|null} null если дата пустая/битая
 */
export function daysSinceISO(isoDate, now = new Date()) {
  const d = toDateISO(isoDate);
  if (!d) return null;
  const then = Date.parse(`${d}T00:00:00.000Z`);
  if (Number.isNaN(then)) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.floor((today - then) / 86400000);
}

/**
 * Свежесть вакансии по postedAt.
 * @param {string} postedAt YYYY-MM-DD или сырой текст даты
 * @param {number} maxDays макс. возраст в днях (0 = только сегодня)
 * @param {{ allowUndated?: boolean }} [opts] allowUndated=true → без даты пропускаем
 */
export function isPostedWithinDays(postedAt, maxDays, opts = {}) {
  const allowUndated = opts.allowUndated !== false;
  if (maxDays == null || maxDays < 0 || !Number.isFinite(Number(maxDays))) {
    return true; // фильтр выключен
  }
  const age = daysSinceISO(postedAt);
  if (age == null) return allowUndated;
  return age <= Number(maxDays);
}

/** Локальные дата+время скана: YYYY-MM-DD HH:MM:SS (сортируется лексикографически). */
export function nowLocalDateTime() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` +
    ` ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  );
}
