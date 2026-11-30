import {
  CRITERIA_KEYS,
  DEFAULT_CARD_DISPLAY,
  USER_LIBRARY_TITLES,
  ASCENDING_LIBRARY_TITLES
} from './constants.js';
import {
  normalizeSearchPart,
  splitSearchWords,
  hasWordPrefixMatch
} from './game-aliases.js';

export const pluralizeRu = (value, one, few, many) => {
  const num = Math.abs(Math.trunc(Number(value) || 0));
  const mod100 = num % 100;
  const mod10 = num % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
};

export const formatGameCount = (value) => {
  const count = Number(value) || 0;
  return `${count} ${pluralizeRu(count, 'игра', 'игры', 'игр')}`;
};

export const formatPluralGames = (n) => `${n} ${pluralizeRu(n, 'игру', 'игры', 'игр')}`;

export const formatYearsSpan = (n) => `${n} ${pluralizeRu(n, 'год', 'года', 'лет')} истории игр`;

export const formatSubmissionCount = (value) => {
  const count = Number(value) || 0;
  return `${count} ${pluralizeRu(count, 'заявка', 'заявки', 'заявок')}`;
};

export const joinRussianList = (items) => {
  if (!items || items.length === 0) return '';
  if (items.length === 1) return String(items[0]);
  if (items.length === 2) return `${items[0]} и ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} и ${items[items.length - 1]}`;
};

export const formatRegistrationDate = (rawDate) => {
  if (!rawDate) return '';
  try {
    const d = new Date(rawDate);
    if (isNaN(d.getTime())) return '';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}.${month}.${year}`;
  } catch (_) {
    return '';
  }
};

export const formatSubmissionDate = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const calcRating = (ratings) => {
  if (!ratings) return 0;
  const vals = CRITERIA_KEYS.map(k => ratings[k]).filter(v => typeof v === 'number' && !isNaN(v));
  if (!vals.length) return 0;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.round(avg * 10) / 10;
};

export const formatRating = (ratingsOrScore) => {
  const score = typeof ratingsOrScore === 'number' ? ratingsOrScore : calcRating(ratingsOrScore);
  return score > 0 ? String(Math.round(score * 10) / 10) : '-';
};

export const getSortDisplayValue = (game, sortBy = 'rating') => {
  if (sortBy === 'rating') return calcRating(game?.ratings) || '-';
  if (sortBy === 'year') return game?.year || '-';
  if (sortBy === 'playtime') return game?.playtime || '-';
  return game?.ratings?.[sortBy] ?? '-';
};

export const clampCardDisplayValue = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
};

export const normalizeCardDisplay = (display) => ({
  list: {
    x: clampCardDisplayValue(display?.list?.x, 0, 100, DEFAULT_CARD_DISPLAY.list.x),
    y: clampCardDisplayValue(display?.list?.y, 0, 100, DEFAULT_CARD_DISPLAY.list.y),
    scale: clampCardDisplayValue(display?.list?.scale, 100, 200, DEFAULT_CARD_DISPLAY.list.scale)
  },
  grid: {
    x: clampCardDisplayValue(display?.grid?.x, 0, 100, DEFAULT_CARD_DISPLAY.grid.x),
    y: clampCardDisplayValue(display?.grid?.y, 0, 100, DEFAULT_CARD_DISPLAY.grid.y),
    scale: clampCardDisplayValue(display?.grid?.scale, 100, 200, DEFAULT_CARD_DISPLAY.grid.scale)
  }
});

export const getCardDisplay = (game, view) => normalizeCardDisplay(game?.cardDisplay)[view];

export const getUserLibraryTitle = (count) => {
  const num = Math.max(0, Math.floor(Number(count) || 0));
  return USER_LIBRARY_TITLES.find(item => num >= item.min) || USER_LIBRARY_TITLES[USER_LIBRARY_TITLES.length - 1];
};

export const getUserLibraryTitleProgress = (count) => {
  const num = Math.max(0, Math.floor(Number(count) || 0));
  const currentIndex = USER_LIBRARY_TITLES.findIndex(item => num >= item.min);
  const resolvedIndex = currentIndex >= 0 ? currentIndex : USER_LIBRARY_TITLES.length - 1;
  const current = USER_LIBRARY_TITLES[resolvedIndex];
  const next = resolvedIndex > 0 ? USER_LIBRARY_TITLES[resolvedIndex - 1] : null;
  const remaining = next ? Math.max(0, next.min - num) : 0;
  const span = next ? Math.max(1, next.min - current.min) : 1;
  const percent = next ? Math.min(100, Math.max(0, Math.round(((num - current.min) / span) * 100))) : 100;
  return { count: num, current, next, remaining, percent };
};

export const formatRankRange = (index) => {
  const item = ASCENDING_LIBRARY_TITLES[index];
  const next = ASCENDING_LIBRARY_TITLES[index + 1];
  if (!item) return '';
  if (!next) return `${item.min}+`;
  if (item.min === next.min - 1) return `${item.min}`;
  return `${item.min}–${next.min - 1}`;
};

export const getEvaluationStorageKey = (userId) => `site_evaluation_system_${userId || 'guest'}`;

export const getCustomOrderKey = (profileId) => `site_games_order_${profileId || 'default'}`;

export const getDismissedSubmissionsKey = (userId) => `site_dismissed_submissions_${userId || 'anon'}`;

export const readDismissedSubmissionIds = (userId) => {
  if (!userId) return new Set();
  try {
    const raw = localStorage.getItem(getDismissedSubmissionsKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch (_) {
    return new Set();
  }
};

export const addDismissedSubmissionIds = (userId, ids) => {
  if (!userId || !ids?.length) return;
  try {
    const current = readDismissedSubmissionIds(userId);
    ids.forEach(id => { if (id) current.add(id); });
    localStorage.setItem(getDismissedSubmissionsKey(userId), JSON.stringify([...current]));
  } catch (_) { }
};

export const getOrderedGames = (games, profileId) => {
  if (!games || !games.length) return [];
  try {
    const key = getCustomOrderKey(profileId);
    const saved = localStorage.getItem(key);
    if (!saved) return [...games];
    const idOrder = JSON.parse(saved);
    if (!Array.isArray(idOrder) || !idOrder.length) return [...games];

    const orderMap = new Map();
    idOrder.forEach((id, index) => {
      orderMap.set(id, index);
    });

    return [...games].sort((a, b) => {
      const idxA = orderMap.has(a.id) ? orderMap.get(a.id) : 999999;
      const idxB = orderMap.has(b.id) ? orderMap.get(b.id) : 999999;
      return idxA - idxB;
    });
  } catch (_) {
    return [...games];
  }
};

export const filterAndSortCatalogResults = (
  rows,
  queryWords,
  normalizedQuery,
  limit = 15,
  libraryCatalogIds = null,
  libraryGameTitles = null
) => {
  if (!Array.isArray(rows) || !queryWords.length) return [];
  const matched = [];

  for (const row of rows) {
    const titleWords = splitSearchWords(row?.title);
    if (!hasWordPrefixMatch(titleWords, queryWords)) continue;
    const titleNorm = normalizeSearchPart(row?.title);
    const rank = titleNorm === normalizedQuery
      ? 0
      : titleNorm.startsWith(normalizedQuery)
        ? 1
        : titleWords[0]?.startsWith(queryWords[0])
          ? 2
          : 3;
    const inLibrary = (
      (row?.id && libraryCatalogIds?.has(row.id)) ||
      (row?.title && libraryGameTitles?.has(normalizeSearchPart(row.title)))
    ) ? 1 : 0;

    matched.push({ row, rank, inLibrary });
  }

  matched.sort((a, b) => {
    if (a.inLibrary !== b.inLibrary) return a.inLibrary - b.inLibrary;
    const aExact = a.rank === 0 ? 0 : 1;
    const bExact = b.rank === 0 ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    const yearDiff = (Number(b.row.release_year) || 0) - (Number(a.row.release_year) || 0);
    if (yearDiff !== 0) return yearDiff;
    return String(a.row.title || '').localeCompare(String(b.row.title || ''), 'ru', { sensitivity: 'base' });
  });

  return matched.slice(0, limit).map(item => item.row);
};

export const getSimilarGames = (game, games, limit = 5) => {
  const sourceGenres = new Set(game?.genres || []);
  if (!sourceGenres.size || !games) return [];

  return games
    .filter(candidate => candidate.id !== game.id)
    .map(candidate => {
      const candidateGenres = new Set(candidate.genres || []);
      const sharedGenres = [...sourceGenres].filter(genre => candidateGenres.has(genre));
      const unionSize = new Set([...sourceGenres, ...candidateGenres]).size;

      return {
        game: candidate,
        sharedGenres,
        sharedCount: sharedGenres.length,
        similarity: unionSize ? sharedGenres.length / unionSize : 0
      };
    })
    .filter(item => item.sharedCount > 0)
    .sort((a, b) => (
      b.sharedCount - a.sharedCount
      || b.similarity - a.similarity
      || calcRating(b.game.ratings) - calcRating(a.game.ratings)
      || a.game.title.localeCompare(b.game.title, 'ru')
    ))
    .slice(0, limit);
};

export const toCssUrl = (url) => {
  if (!url) return 'none';
  const safe = String(url).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `url("${safe}")`;
};

export const formatUserError = (error, fallback = 'Произошла ошибка. Попробуйте позже.') => {
  if (!error) return fallback;
  const raw = typeof error === 'string' ? error : String(error.message || '');
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  const lower = trimmed.toLowerCase();
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Ошибка сети. Проверьте подключение и попробуйте снова.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Неверный email или пароль.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Подтвердите email по ссылке из письма.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'Аккаунт с таким email уже зарегистрирован.';
  }
  if (lower.includes('password should be at least')) {
    return 'Пароль слишком короткий.';
  }
  if (lower.includes('otp_expired') || lower.includes('token has expired') || lower.includes('jwt expired')) {
    return 'Срок действия ссылки или сессии истёк. Войдите заново.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Слишком много попыток. Подождите немного и попробуйте снова.';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'Недостаточно прав для выполнения этого действия.';
  }

  // Пользовательские сообщения приложения уже сформулированы по-русски.
  if (/[А-Яа-яЁё]/.test(trimmed) && !/(postgres|postgrest|sql|constraint|violates|relation\s+")/i.test(trimmed)) {
    return trimmed;
  }

  return fallback;
};
