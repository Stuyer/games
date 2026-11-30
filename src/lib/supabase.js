import '../../supabase-config.js';
import { createClient } from '@supabase/supabase-js';
import {
  getOrFetchSignedUrls,
  getCoverUrlSync,
  clearCoverCache
} from './cover-cache.js';
import { getEvaluationStorageKey } from './format.js';

const supabaseConfig = typeof window !== 'undefined' ? (window.SUPABASE_CONFIG || {}) : {};
export const siteSupabase = (typeof window !== 'undefined' && window.siteSupabase) ||
  (supabaseConfig.url && supabaseConfig.publishableKey
    ? createClient(supabaseConfig.url, supabaseConfig.publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
    : null);

if (typeof window !== 'undefined') {
  window.siteSupabase = siteSupabase;
}

export const ALLOWED_OTP_TYPES = new Set([
  'signup',
  'recovery',
  'email',
  'magiclink',
  'email_change'
]);

let memoryLibrariesCache = null;
try {
  if (typeof localStorage !== 'undefined' && typeof sessionStorage !== 'undefined') {
    const stored = localStorage.getItem('site_cached_libraries') || sessionStorage.getItem('site_cached_libraries');
    if (stored) memoryLibrariesCache = JSON.parse(stored);
  }
} catch (_) { }

export const getCachedLibraries = () => memoryLibrariesCache;
export const setCachedLibraries = (libraries) => {
  memoryLibrariesCache = libraries;
  try {
    const serialized = JSON.stringify(libraries);
    localStorage.setItem('site_cached_libraries', serialized);
    sessionStorage.setItem('site_cached_libraries', serialized);
  } catch (_) { }
};

const memoryProfileCache = new Map();

export const getCachedProfile = (userId) => {
  if (!userId) return null;
  if (memoryProfileCache.has(userId)) return memoryProfileCache.get(userId);
  try {
    const stored = localStorage.getItem('site_cached_profile_' + userId) || sessionStorage.getItem('site_cached_profile_' + userId);
    if (stored) {
      const parsed = JSON.parse(stored);
      memoryProfileCache.set(userId, parsed);
      return parsed;
    }
  } catch (_) { }
  return null;
};

export const setCachedProfile = (userId, data) => {
  if (!userId) return;
  memoryProfileCache.set(userId, data);
  try {
    const serialized = JSON.stringify(data);
    localStorage.setItem('site_cached_profile_' + userId, serialized);
    sessionStorage.setItem('site_cached_profile_' + userId, serialized);
  } catch (_) { }
};

export const clearLocalAuthState = () => {
  let authKeyPrefix = 'sb-';
  try {
    const projectUrl = typeof window !== 'undefined' ? window.SUPABASE_CONFIG?.url : '';
    if (projectUrl) {
      const projectRef = new URL(projectUrl).hostname.split('.')[0];
      if (projectRef) authKeyPrefix = `sb-${projectRef}-`;
    }
  } catch (_) { }

  const shouldRemoveSiteKey = (key) => (
    key === 'site_active_profile' ||
    key === 'site_cached_avatar' ||
    key === 'site_cached_libraries' ||
    key === 'site_signed_urls_cache_v1' ||
    key.startsWith('site_cached_profile_') ||
    key.startsWith('site_evaluation_system_') ||
    key.startsWith('site_games_order_') ||
    key.startsWith('site_dismissed_submissions_')
  );

  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      Object.keys(storage)
        .filter(key => key.startsWith(authKeyPrefix) || shouldRemoveSiteKey(key))
        .forEach(key => storage.removeItem(key));
    } catch (_) { }
  }
  memoryProfileCache.clear();
  memoryLibrariesCache = null;
  clearCoverCache().catch(() => { });
};

export async function loadCatalogData({ loadGames = true, skipGamesWithoutEdit = false } = {}) {
  try {
    if (window.location.pathname.endsWith('/index.html')) {
      const cleanPath = window.location.pathname.replace(/\/index\.html$/, '/') || '/';
      window.history.replaceState(null, '', cleanPath + window.location.search + window.location.hash);
    }
  } catch (_) { }

  if (!siteSupabase) throw new Error('Сервис временно недоступен.');

  const initialUrlParams = new URLSearchParams(window.location.search);
  const tokenHash = initialUrlParams.get('token_hash');
  const rawOtpType = initialUrlParams.get('type');
  const otpType = ALLOWED_OTP_TYPES.has(rawOtpType) ? rawOtpType : 'signup';
  const isRecoveryFlow = otpType === 'recovery' ||
    (typeof window !== 'undefined' && window.location.hash && window.location.hash.includes('type=recovery'));

  if (isRecoveryFlow) {
    try { sessionStorage.setItem('site_password_recovery', '1'); } catch (_) { }
  }

  if (typeof window !== 'undefined' && window.location.hash && (window.location.hash.includes('error=') || window.location.hash.includes('error_code='))) {
    try {
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const errorDesc = hashParams.get('error_description');
      const errorCode = hashParams.get('error_code');
      if (errorCode === 'otp_expired' || /expired/i.test(errorDesc || '')) {
        sessionStorage.setItem('site_auth_banner_message', 'Срок действия ссылки восстановления истёк. Запросите сброс пароля заново.');
      }
    } catch (_) { }
  }

  if (tokenHash) {
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('token_hash');
      cleanUrl.searchParams.delete('type');
      const cleanPath = cleanUrl.pathname.replace(/\/index\.html$/, '/') || '/';
      window.history.replaceState(null, '', cleanPath + (cleanUrl.search ? cleanUrl.search : '') + cleanUrl.hash);
    } catch (_) { }
    try {
      let { error: verifyError } = await siteSupabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: otpType
      });
      if (verifyError && otpType === 'signup') {
        ({ error: verifyError } = await siteSupabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: 'email'
        }));
      }
      if (verifyError) {
        console.warn('Не удалось подтвердить почту по токену:', verifyError);
      }
    } catch (verifyErr) {
      console.warn('Ошибка при проверке токена подтверждения:', verifyErr);
    }
  }

  const { data: authData, error: authError } = await siteSupabase.auth.getSession();
  if (authError) throw authError;
  const user = authData.session && authData.session.user;
  const sessionUserId = user ? user.id : null;

  if (!loadGames || (skipGamesWithoutEdit && !initialUrlParams.has('edit'))) {
    return { games: [], reviews: {}, catalogProfile: null, sessionUserId };
  }
  try { localStorage.removeItem('site_active_profile'); } catch (_) { }

  const urlParams = new URLSearchParams(window.location.search);
  const requestedUsername = urlParams.get('profile');

  let targetProfile = null;
  if (requestedUsername) {
    const { data: profile, error: profileError } = await siteSupabase.from('profiles')
      .select('id, username, display_name, avatar_path, evaluation_system')
      .eq('username', requestedUsername)
      .maybeSingle();
    if (profileError) throw profileError;
    if (profile) targetProfile = profile;
  }

  if (!targetProfile && user) {
    const { data: myProfile, error: myProfileError } = await siteSupabase.from('profiles')
      .select('id, username, display_name, avatar_path, evaluation_system')
      .eq('id', user.id)
      .maybeSingle();
    if (!myProfileError && myProfile) targetProfile = myProfile;
  }

  if (!targetProfile) {
    return { games: [], reviews: {}, catalogProfile: null, sessionUserId };
  }

  if (targetProfile.evaluation_system && typeof targetProfile.evaluation_system === 'object') {
    try {
      localStorage.setItem(getEvaluationStorageKey(targetProfile.id), JSON.stringify(targetProfile.evaluation_system));
    } catch (_) { }
  }

  const isPersonal = Boolean(user && targetProfile.id === user.id);
  if (isPersonal && urlParams.has('profile')) {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('profile');
    const cleanPath = cleanUrl.pathname.replace(/\/index\.html$/, '/') || '/';
    window.history.replaceState(null, '', cleanPath + (cleanUrl.search ? cleanUrl.search : '') + cleanUrl.hash);
  }

  const catalogOwnerId = targetProfile.id;
  const gameFields = [
    'id', 'catalog_id', 'title', 'developer', 'release_year', 'playtime_hours',
    'genres', 'ratings', 'review', 'image_path',
    'background_position_list_x', 'background_position_list_y', 'background_scale_list',
    'background_position_grid_x', 'background_position_grid_y', 'background_scale_grid'
  ];
  const loadCatalogRows = fields => siteSupabase
    .from('games')
    .select(fields.join(', '))
    .eq('owner_id', catalogOwnerId)
    .order('created_at', { ascending: true });

  let { data: rows, error } = await loadCatalogRows(gameFields);
  if (error && String(error.message || '').includes('catalog_id')) {
    ({ data: rows, error } = await loadCatalogRows(gameFields.filter(field => field !== 'catalog_id')));
  }
  if (error) throw error;
  if (!rows.length) return { games: [], reviews: {}, catalogProfile: targetProfile, sessionUserId };

  const imagePaths = rows.map(game => game.image_path).filter(Boolean);
  const imageByPath = await getOrFetchSignedUrls(siteSupabase, 'game-covers', imagePaths, 604800);
  const games = rows.map(game => {
    const playtimeHours = game.playtime_hours == null ? null : Math.round(Number(game.playtime_hours));
    const cachedMemUrl = getCoverUrlSync(game.image_path);
    return {
      id: game.id,
      catalogId: game.catalog_id || '',
      title: game.title,
      developer: game.developer,
      image: cachedMemUrl || imageByPath.get(game.image_path) || '',
      imagePath: game.image_path,
      genres: game.genres || [],
      ratings: game.ratings || {},
      year: game.release_year == null ? '' : String(game.release_year),
      playtime: playtimeHours == null ? '' : `${playtimeHours} ч.`,
      releaseYear: game.release_year == null ? '' : String(game.release_year),
      playtimeHours: playtimeHours == null ? '' : String(playtimeHours),
      review: game.review || '',
      cardDisplay: {
        list: {
          x: game.background_position_list_x,
          y: game.background_position_list_y,
          scale: game.background_scale_list
        },
        grid: {
          x: game.background_position_grid_x,
          y: game.background_position_grid_y,
          scale: game.background_scale_grid
        }
      }
    };
  });
  const reviews = Object.fromEntries(rows.map(game => [game.id, game.review || '']));
  return { games, reviews, catalogProfile: targetProfile, sessionUserId };
}
