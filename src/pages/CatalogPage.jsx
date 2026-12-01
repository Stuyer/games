import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { RATING_INFO, SEARCH_SUGGESTIONS } from '../lib/constants.js';
import { getOrFetchSignedUrls } from '../lib/cover-cache.js';
import { GENRES, GENRE_ALIAS_INDEX } from '../lib/genres.js';
import { getGameSearchData, hasWordPrefixMatch, normalizeSearchPart } from '../lib/game-aliases.js';
import {
  calcRating,
  formatGameCount,
  formatSubmissionCount,
  getCustomOrderKey,
  getOrderedGames
} from '../lib/format.js';
import { getCachedProfile, siteSupabase } from '../lib/supabase.js';
import { useConfirmDialog, useInert, useScrollLock } from '../lib/ui-a11y.jsx';
import { AuthModal } from '../components/AuthModal.jsx';
import { Card } from '../components/Card.jsx';
import { CommentsDrawer } from '../components/CommentsDrawer.jsx';
import { GameModal } from '../components/GameModal.jsx';
import { GamePage } from '../components/GamePage.jsx';
import { InfoFormattedText } from '../components/InfoFormattedText.jsx';
import { LibraryDrawer } from '../components/LibraryDrawer.jsx';
import { ProfilePopover } from '../components/ProfilePopover.jsx';
import { SortDock } from '../components/SortDock.jsx';

const CompareModal = lazy(() => import('../components/CompareModal.jsx'));
const RouletteModal = lazy(() => import('../components/RouletteModal.jsx'));

const getUntransformedRect = (element) => {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  const transform = style.transform || style.webkitTransform;

  if (!transform || transform === 'none') {
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    };
  }

  try {
    const matrix = new DOMMatrix(transform);
    return {
      left: rect.left - matrix.m41,
      top: rect.top - matrix.m42,
      width: rect.width,
      height: rect.height
    };
  } catch (_) {
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    };
  }
};

export const CatalogPage = ({
  initialGames = [],
  initialReviews = {},
  initialCatalogProfile = null,
  initialSessionUserId = null
}) => {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('theme') || 'light'; } catch (_) { return 'light'; }
  });
  const [view, setView] = useState(() => {
    try { return localStorage.getItem('view') || 'grid'; } catch (_) { return 'grid'; }
  });
  const [sessionUserId, setSessionUserId] = useState(initialSessionUserId);
  const [isSignedIn, setIsSignedIn] = useState(Boolean(initialSessionUserId));
  const [currentUser, setCurrentUser] = useState(null);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState(() => {
    try {
      return localStorage.getItem('site_cached_avatar') || sessionStorage.getItem('site_cached_avatar') || '';
    } catch (_) { return ''; }
  });
  const [isModerator, setIsModerator] = useState(() => {
    try {
      if (initialSessionUserId) {
        const cached = getCachedProfile(initialSessionUserId);
        return Boolean(cached?.is_moderator);
      }
    } catch (_) { }
    return false;
  });
  const [moderationCount, setModerationCount] = useState(0);
  const [authModalOpen, setAuthModalOpen] = useState(() => {
    try { return sessionStorage.getItem('site_password_recovery') === '1'; } catch (_) { return false; }
  });
  const [authModalTab, setAuthModalTab] = useState(() => {
    try { return sessionStorage.getItem('site_password_recovery') === '1' ? 'reset-password' : 'signin'; } catch (_) { return 'signin'; }
  });
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 640px)').matches);
  const [gamePage, setGamePage] = useState(() => {
    if (!window.matchMedia('(max-width: 640px)').matches) return null;
    const gameId = new URLSearchParams(window.location.search).get('game');
    return initialGames.find(g => g.id === gameId) || null;
  });
  const [search, setSearch] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('search') || '';
    } catch (_) {
      return '';
    }
  });
  const [debouncedSearch, setDebouncedSearch] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('search') || '';
    } catch (_) {
      return '';
    }
  });

  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('search');
      if (q && q !== search) {
        setSearch(q);
        setDebouncedSearch(q);
      }
    } catch (_) { }
  }, []);

  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedGenres, setSelectedGenres] = useState([]);
  const [excludedGenres, setExcludedGenres] = useState([]);
  const [sortBy, setSortBy] = useState('rating');
  const [selectedGames, setSelectedGames] = useState([]);
  const [compareMode, setCompareMode] = useState(false);
  const [modalGame, setModalGame] = useState(null);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [rouletteOpen, setRouletteOpen] = useState(false);
  const [showGenrePanel, setShowGenrePanel] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [speedDialOpen, setSpeedDialOpen] = useState(false);
  const [ratingInfoOpen, setRatingInfoOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [libraryDrawerOpen, setLibraryDrawerOpen] = useState(false);
  const [commentsDrawerOpen, setCommentsDrawerOpen] = useState(false);
  const [controlsCompact, setControlsCompact] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareToast, setShareToast] = useState(false);
  const searchInputRef = useRef(null);
  const searchWrapperRef = useRef(null);
  const ratingInfoRef = useRef(null);
  const profileRef = useRef(null);
  const headerRef = useRef(null);
  const genrePanelRef = useRef(null);
  const speedDialItemsRef = useRef(null);
  const shareTimeoutRef = useRef(null);
  const shareToastTimeoutRef = useRef(null);
  const [focusedCardId, setFocusedCardId] = useState(null);
  const { alert: showAlert, confirmModal, isConfirmOpen } = useConfirmDialog();

  useInert(genrePanelRef, !showGenrePanel);
  useInert(speedDialItemsRef, !speedDialOpen);

  useEffect(() => () => {
    if (shareTimeoutRef.current) clearTimeout(shareTimeoutRef.current);
    if (shareToastTimeoutRef.current) clearTimeout(shareToastTimeoutRef.current);
  }, []);

  const catalogProfile = initialCatalogProfile;
  const reviewsMap = initialReviews;

  const [gamesList, setGamesList] = useState(() => {
    const profileId = catalogProfile?.id || initialSessionUserId;
    return getOrderedGames(initialGames, profileId);
  });
  const gamesListRef = useRef(gamesList);
  gamesListRef.current = gamesList;

  useEffect(() => {
    const profileId = catalogProfile?.id || currentUser?.id;
    setGamesList(getOrderedGames(initialGames, profileId));
  }, [initialGames, catalogProfile, currentUser]);

  const [isReorderMode, setIsReorderMode] = useState(false);
  const [draggedGameId, setDraggedGameId] = useState(null);
  const [draggedRating, setDraggedRating] = useState(null);
  const isDraggingCardRef = useRef(false);
  const dragStartRef = useRef({ startX: 0, startY: 0, gameId: null, rating: null, cardWrap: null, cardContent: null, initialRect: null });
  const reorderInitialListRef = useRef(null);
  const dragInitialListRef = useRef(null);
  const dragCloneRef = useRef(null);
  const dragCleanupTimerRef = useRef(null);
  const dragMoveFrameRef = useRef(0);
  const dragMovePointerRef = useRef({ clientX: 0, clientY: 0 });
  const activeMoveHandlerRef = useRef(null);
  const activeUpHandlerRef = useRef(null);
  const lastSwapTimeRef = useRef(0);

  const activeView = isMobile ? 'list' : view;
  const requestedProfile = new URLSearchParams(window.location.search).get('profile');
  const isExternalCatalog = Boolean(
    requestedProfile &&
    catalogProfile &&
    (!currentUser || currentUser.id !== catalogProfile.id)
  );
  const canEditCatalog = Boolean(currentUser && catalogProfile && currentUser.id === catalogProfile.id);
  const searchSuggestionsOpen = searchFocused && !search.trim();

  const copyTextToClipboard = async (text) => {
    if (navigator?.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // fallback below
      }
    }
    try {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-9999px';
      textArea.style.top = '-9999px';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      const successful = document.execCommand('copy');
      document.body.removeChild(textArea);
      return successful;
    } catch (err) {
      console.error('Copy fallback failed', err);
      return false;
    }
  };

  const handleShareLibrary = async () => {
    const count = gamesList.length;
    const countStr = formatGameCount(count);
    let title = 'Zvux Good Games';
    let shareIntro = '';
    const origin = window.location.origin;
    const pathname = window.location.pathname.replace(/\/index\.html$/, '/') || '/';
    let url = `${origin}${pathname}`;

    if (catalogProfile?.username) {
      url = `${origin}${pathname}?profile=${encodeURIComponent(catalogProfile.username)}`;
      if (isExternalCatalog) {
        const user = catalogProfile.display_name
          ? `${catalogProfile.display_name} (@${catalogProfile.username})`
          : `@${catalogProfile.username}`;
        title = `Библиотека ${user}`;
        shareIntro = `Игровая библиотека ${user} на Zvux Good Games (${countStr}):`;
      } else {
        title = 'Моя библиотека игр';
        shareIntro = `Моя библиотека игр на Zvux Good Games (${countStr}):`;
      }
    } else {
      title = 'Каталог игр Zvux Good Games';
      shareIntro = `Каталог игр Zvux Good Games (${countStr}):`;
    }

    const fullText = `${shareIntro}\n${url}`;

    if (isMobile && typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title, text: shareIntro, url });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    await copyTextToClipboard(fullText);
    if (isMobile) {
      setShareToast(true);
      if (shareToastTimeoutRef.current) clearTimeout(shareToastTimeoutRef.current);
      shareToastTimeoutRef.current = setTimeout(() => setShareToast(false), 2400);
    } else {
      setShareCopied(true);
      if (shareTimeoutRef.current) clearTimeout(shareTimeoutRef.current);
      shareTimeoutRef.current = setTimeout(() => setShareCopied(false), 2400);
    }
  };

  useEffect(() => {
    if (!siteSupabase) return undefined;
    let reloadTriggered = false;
    const triggerReloadIfUserChanged = (userId) => {
      if (!reloadTriggered && userId !== sessionUserId) {
        reloadTriggered = true;
        setSessionUserId(userId);
        window.location.reload();
        return true;
      }
      return false;
    };
    siteSupabase.auth.getSession().then(({ data }) => {
      const user = data?.session?.user || null;
      const userId = user ? user.id : null;
      if (triggerReloadIfUserChanged(userId)) return;
      setIsSignedIn(Boolean(userId));
      setCurrentUser(user);
    }).catch(() => { });
    const { data: { subscription } } = siteSupabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        try { sessionStorage.setItem('site_password_recovery', '1'); } catch (_) { }
        setAuthModalTab('reset-password');
        setAuthModalOpen(true);
      }
      const user = session?.user || null;
      const userId = user ? user.id : null;
      if (triggerReloadIfUserChanged(userId)) return;
      setIsSignedIn(Boolean(session));
      setCurrentUser(user);
    });
    return () => subscription.unsubscribe();
  }, [sessionUserId]);

  useEffect(() => {
    let active = true;
    let timer = null;

    const fetchModerationCount = async () => {
      try {
        const { count, error } = await siteSupabase
          .from('game_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending');
        if (!error && active) {
          setModerationCount(count || 0);
        }
      } catch (err) {
        console.warn('Не удалось загрузить количество заявок на модерацию:', err);
      }
    };

    const loadProfileData = async () => {
      if (!currentUser || !siteSupabase) {
        setProfileAvatarUrl('');
        setIsModerator(false);
        setModerationCount(0);
        try {
          localStorage.removeItem('site_cached_avatar');
          sessionStorage.removeItem('site_cached_avatar');
        } catch (_) { }
        return;
      }
      const cached = getCachedProfile(currentUser.id);
      if (cached) {
        if (cached.avatarUrl && active) setProfileAvatarUrl(cached.avatarUrl);
        if (typeof cached.is_moderator === 'boolean' && active) setIsModerator(cached.is_moderator);
      }

      try {
        const { data: profile, error } = await siteSupabase.from('profiles')
          .select('avatar_path, is_moderator').eq('id', currentUser.id).single();
        if (error || !active) return;

        const isMod = Boolean(profile?.is_moderator);
        if (active) setIsModerator(isMod);

        if (profile?.avatar_path) {
          const avatarMap = await getOrFetchSignedUrls(siteSupabase, 'profile-avatars', [profile.avatar_path], 604800);
          const signedUrl = avatarMap.get(profile.avatar_path);
          if (active && signedUrl) {
            setProfileAvatarUrl(signedUrl);
            try {
              localStorage.setItem('site_cached_avatar', signedUrl);
              sessionStorage.setItem('site_cached_avatar', signedUrl);
            } catch (_) { }
          }
        }

        if (isMod && active) {
          await fetchModerationCount();
          timer = setInterval(() => {
            if (active) fetchModerationCount();
          }, 60000);
        } else if (active) {
          setModerationCount(0);
        }
      } catch (error) {
        console.warn('Не удалось загрузить данные профиля:', error);
      }
    };

    let lastFocusCheck = 0;
    const handleWindowFocus = () => {
      const now = Date.now();
      if (now - lastFocusCheck < 15000) return;
      lastFocusCheck = now;
      if (currentUser && siteSupabase) {
        siteSupabase.from('profiles').select('is_moderator').eq('id', currentUser.id).single()
          .then(({ data: prof, error }) => {
            if (error || !active) return;
            const isMod = Boolean(prof?.is_moderator);
            setIsModerator(isMod);
            if (isMod) fetchModerationCount();
            else setModerationCount(0);
          }).catch(() => { });
      }
    };

    window.addEventListener('focus', handleWindowFocus);
    loadProfileData().catch(error => console.warn('Ошибка загрузки профиля:', error));

    return () => {
      active = false;
      if (timer) clearInterval(timer);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [currentUser?.id]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 640px)');
    const handleViewportChange = (event) => setIsMobile(event.matches);
    mediaQuery.addEventListener?.('change', handleViewportChange);
    return () => mediaQuery.removeEventListener?.('change', handleViewportChange);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const gameId = new URLSearchParams(window.location.search).get('game');
      setGamePage(gamesListRef.current.find(g => g.id === gameId) || null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 150);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!searchFocused) return undefined;
    const handleSearchOutside = (event) => {
      if (!searchWrapperRef.current?.contains(event.target)) setSearchFocused(false);
    };
    document.addEventListener('pointerdown', handleSearchOutside);
    document.addEventListener('focusin', handleSearchOutside);
    return () => {
      document.removeEventListener('pointerdown', handleSearchOutside);
      document.removeEventListener('focusin', handleSearchOutside);
    };
  }, [searchFocused]);

  useEffect(() => {
    document.body.classList.toggle('dark', theme === 'dark');
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try { localStorage.setItem('theme', theme); } catch (_) { }
  }, [theme]);

  useEffect(() => {
    if (!isMobile) {
      try { localStorage.setItem('view', view); } catch (_) { }
    }
    document.body.classList.toggle('grid-view', activeView === 'grid');
  }, [view, isMobile, activeView]);

  useEffect(() => {
    let ticking = false;
    let lastY = window.scrollY;

    const updateScrollState = () => {
      ticking = false;
      const y = window.scrollY;
      const delta = y - lastY;

      setShowScrollTop(prev => (prev === (y > 300) ? prev : (y > 300)));
      setControlsCompact(prev => (prev === (y > 68) ? prev : (y > 68)));

      if (y <= 20) {
        setHeaderHidden(false);
      } else if (delta > 6 && y > 60) {
        setHeaderHidden(true);
      } else if (delta < -6) {
        setHeaderHidden(false);
      }

      lastY = y;
    };
    const handleScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateScrollState);
      }
    };
    updateScrollState();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('sd-open', speedDialOpen);
  }, [speedDialOpen]);

  useEffect(() => {
    if (!ratingInfoOpen) return undefined;
    const handleOutsidePointer = (event) => {
      if (!ratingInfoRef.current?.contains(event.target)) setRatingInfoOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setRatingInfoOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsidePointer);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [ratingInfoOpen]);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const handleOutsidePointer = (event) => {
      if (!profileRef.current?.contains(event.target)) setProfileOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setProfileOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsidePointer);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen]);

  useScrollLock(Boolean(modalGame || compareModalOpen || rouletteOpen));

  useEffect(() => {
    const isEditableTarget = (el) => {
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = (el.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select';
    };

    const handleGlobalShortcuts = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;

      const key = e.key.toLowerCase();

      if (key === 'escape' && (modalGame || compareModalOpen || rouletteOpen)) {
        e.preventDefault();
        setModalGame(null);
        setCompareModalOpen(false);
        setRouletteOpen(false);
        return;
      }

      if (modalGame || compareModalOpen || rouletteOpen || authModalOpen || libraryDrawerOpen || commentsDrawerOpen || profileOpen || isConfirmOpen) return;

      if (key === 'escape' && ratingInfoOpen) {
        e.preventDefault();
        setRatingInfoOpen(false);
        return;
      }

      if (key === 'escape' && speedDialOpen) {
        e.preventDefault();
        setSpeedDialOpen(false);
        return;
      }

      if (key === 'escape' && showGenrePanel) {
        e.preventDefault();
        setShowGenrePanel(false);
        return;
      }

      if (key === 'escape' && searchFocused) {
        e.preventDefault();
        setSearchFocused(false);
        searchInputRef.current?.blur();
        return;
      }

      if (isEditableTarget(e.target)) return;

      if (e.code === 'KeyF' || key === 'f' || key === 'а') {
        e.preventDefault();
        setShowGenrePanel(prev => !prev);
        setSpeedDialOpen(false);
        return;
      }

      if (e.code === 'KeyV' || key === 'v' || key === 'м') {
        e.preventDefault();
        setView(prev => prev === 'grid' ? 'list' : 'grid');
        setSpeedDialOpen(false);
        return;
      }

      if (key === '/' || key === '.') {
        if (isReorderMode) return;
        e.preventDefault();
        if (searchInputRef.current) {
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, [modalGame, compareModalOpen, rouletteOpen, authModalOpen, libraryDrawerOpen, commentsDrawerOpen, profileOpen, isConfirmOpen, ratingInfoOpen, searchFocused, showGenrePanel, speedDialOpen, isReorderMode]);

  const filteredGames = useMemo(() => {
    let res = gamesList;

    if (debouncedSearch.trim()) {
      const rawTokens = debouncedSearch.trim().split(/\s+/).filter(Boolean);

      const detectedGenreTokens = [];
      const excludedGenresSearch = new Set();
      const yearFilters = [];
      const ratingFilters = [];
      const textTokens = [];

      const matchesAlias = (token, alias) => {
        if (token === alias) return true;
        if (token.length >= 3 && alias.length >= 3 && (alias.startsWith(token) || token.startsWith(alias))) return true;
        return false;
      };

      for (const rawToken of rawTokens) {
        const isExclude = rawToken.charAt(0) === '-' && rawToken.length > 1;
        const cleanRaw = isExclude ? rawToken.slice(1) : rawToken;
        const cleanToken = normalizeSearchPart(cleanRaw);

        const yearMinMatch = cleanRaw.match(/^(\d{4})\+$/);
        const yearMaxMatch = cleanRaw.match(/^(\d{4})-$/);
        const yearExactMatch = cleanRaw.match(/^(19\d\d|20\d\d)$/);

        const ratingMinMatch = cleanRaw.match(/^(\d+(?:[.,]\d+)?)\+$/);
        const ratingMaxMatch = cleanRaw.match(/^(\d+(?:[.,]\d+)?)-$/);

        if (yearMinMatch) {
          yearFilters.push({ type: 'min', val: parseInt(yearMinMatch[1], 10) });
        } else if (yearMaxMatch) {
          yearFilters.push({ type: 'max', val: parseInt(yearMaxMatch[1], 10) });
        } else if (ratingMinMatch) {
          ratingFilters.push({ type: 'min', val: parseFloat(ratingMinMatch[1].replace(',', '.')) });
        } else if (ratingMaxMatch && !(parseFloat(ratingMaxMatch[1]) >= 1900 && parseFloat(ratingMaxMatch[1]) <= 2100)) {
          ratingFilters.push({ type: 'max', val: parseFloat(ratingMaxMatch[1].replace(',', '.')) });
        } else if (yearExactMatch) {
          yearFilters.push({ type: 'exact', val: parseInt(yearExactMatch[1], 10) });
        } else {
          const matchedGenre = cleanToken.length > 0
            ? GENRE_ALIAS_INDEX.find(({ aliases }) =>
              aliases.some(alias => matchesAlias(cleanToken, alias)))
            : null;

          if (matchedGenre) {
            if (isExclude) {
              excludedGenresSearch.add(matchedGenre.label);
            } else {
              detectedGenreTokens.push({ label: matchedGenre.label, token: cleanToken });
            }
          } else if (!isExclude) {
            textTokens.push(cleanToken);
          }
        }
      }

      res = res.filter(g => {
        const { titleWords, devWords } = getGameSearchData(g);
        const gameYear = parseInt(g.year, 10) || 0;
        const gameRating = calcRating(g.ratings);

        const matchesYear = yearFilters.every(f => {
          if (f.type === 'min') return gameYear >= f.val;
          if (f.type === 'max') return gameYear <= f.val;
          if (f.type === 'exact') {
            const yearToken = String(f.val);
            return gameYear === f.val
              || hasWordPrefixMatch(titleWords, [yearToken])
              || hasWordPrefixMatch(devWords, [yearToken]);
          }
          return true;
        });

        const matchesRating = ratingFilters.every(f => {
          if (f.type === 'min') return gameRating >= f.val;
          if (f.type === 'max') return gameRating <= f.val;
          return true;
        });

        const matchesInclude = detectedGenreTokens.every(({ label, token }) =>
          g.genres.includes(label)
          || hasWordPrefixMatch(titleWords, token)
          || hasWordPrefixMatch(devWords, token)
        );
        const matchesExclude = Array.from(excludedGenresSearch).every(gen => !g.genres.includes(gen));
        const matchesText = textTokens.every(tok =>
          hasWordPrefixMatch(titleWords, tok) || hasWordPrefixMatch(devWords, tok)
        );

        return matchesYear && matchesRating && matchesInclude && matchesExclude && matchesText;
      });
    }

    if (selectedGenres.length > 0 || excludedGenres.length > 0) {
      res = res.filter(g =>
        selectedGenres.every(gen => g.genres.includes(gen)) &&
        excludedGenres.every(gen => !g.genres.includes(gen))
      );
    }

    const getSortValue = {
      rating: g => calcRating(g.ratings),
      year: g => parseInt(g.year, 10) || 0,
      playtime: g => parseInt(g.playtime, 10) || 0
    }[sortBy] || (g => g.ratings[sortBy] ?? 0);

    return [...res].sort((a, b) => getSortValue(b) - getSortValue(a));
  }, [gamesList, debouncedSearch, selectedGenres, excludedGenres, sortBy]);

  const isFilterActive = Boolean(
    search.trim() ||
    debouncedSearch.trim() ||
    selectedGenres.length > 0 ||
    excludedGenres.length > 0
  );

  useEffect(() => {
    if (filteredGames.length === 0) {
      document.documentElement.classList.add('no-scroll-empty');
      setHeaderHidden(false);
      window.scrollTo(0, 0);
    } else {
      document.documentElement.classList.remove('no-scroll-empty');
    }
    return () => {
      document.documentElement.classList.remove('no-scroll-empty');
    };
  }, [filteredGames.length]);

  const cleanupActiveDragImmediate = useCallback(() => {
    if (dragMoveFrameRef.current) {
      cancelAnimationFrame(dragMoveFrameRef.current);
      dragMoveFrameRef.current = 0;
    }
    if (dragCleanupTimerRef.current) {
      clearTimeout(dragCleanupTimerRef.current);
      dragCleanupTimerRef.current = null;
    }
    if (activeMoveHandlerRef.current) {
      window.removeEventListener('pointermove', activeMoveHandlerRef.current);
      activeMoveHandlerRef.current = null;
    }
    if (activeUpHandlerRef.current) {
      window.removeEventListener('pointerup', activeUpHandlerRef.current);
      window.removeEventListener('pointercancel', activeUpHandlerRef.current);
      window.removeEventListener('blur', activeUpHandlerRef.current);
      activeUpHandlerRef.current = null;
    }

    document.querySelectorAll('.reorder-drag-ghost, #reorder-active-drag-clone').forEach(el => el.remove());
    document.querySelectorAll('.card-wrap.reorder-dragging').forEach(w => w.classList.remove('reorder-dragging'));
    document.querySelectorAll('.card').forEach(c => {
      c.style.opacity = '';
      c.style.visibility = '';
    });
    document.body.classList.remove('is-reordering-drag');

    dragCloneRef.current = null;
    isDraggingCardRef.current = false;
    dragStartRef.current = { startX: 0, startY: 0, gameId: null, rating: null, cardWrap: null, cardContent: null, initialRect: null };
    setDraggedGameId(null);
    setDraggedRating(null);
  }, []);

  const cancelReorderMode = useCallback(() => {
    cleanupActiveDragImmediate();
    if (reorderInitialListRef.current) {
      setGamesList(reorderInitialListRef.current);
    }
    setIsReorderMode(false);
  }, [cleanupActiveDragImmediate]);

  const commitReorderMode = useCallback(() => {
    cleanupActiveDragImmediate();
    const profileId = catalogProfile?.id || currentUser?.id;
    try {
      localStorage.setItem(getCustomOrderKey(profileId), JSON.stringify(gamesList.map(g => g.id)));
    } catch (_) { }

    reorderInitialListRef.current = [...gamesList];
    setIsReorderMode(false);
  }, [cleanupActiveDragImmediate, catalogProfile, currentUser, gamesList]);

  useEffect(() => {
    if (!canEditCatalog && isReorderMode) cancelReorderMode();
  }, [canEditCatalog, isReorderMode, cancelReorderMode]);

  useEffect(() => {
    if (isFilterActive && isReorderMode) cancelReorderMode();
  }, [isFilterActive, isReorderMode, cancelReorderMode]);

  useEffect(() => {
    if (sortBy !== 'rating' && isReorderMode) cancelReorderMode();
  }, [sortBy, isReorderMode, cancelReorderMode]);

  useEffect(() => {
    if (isReorderMode) {
      document.body.classList.add('is-reorder-mode');
    } else {
      document.body.classList.remove('is-reorder-mode');
      document.body.classList.remove('is-reordering-drag');
      setDraggedGameId(null);
      setDraggedRating(null);
    }
    return () => {
      document.body.classList.remove('is-reorder-mode');
      document.body.classList.remove('is-reordering-drag');
      document.querySelectorAll('.reorder-drag-ghost, #reorder-active-drag-clone').forEach(el => el.remove());
    };
  }, [isReorderMode]);

  useEffect(() => {
    if (!isReorderMode) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelReorderMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isReorderMode, cancelReorderMode]);

  const toggleReorderMode = () => {
    if (!canEditCatalog) return;
    if (isReorderMode) {
      commitReorderMode();
    } else {
      if (isFilterActive) return;
      if (sortBy !== 'rating') setSortBy('rating');
      if (compareMode) {
        setCompareMode(false);
        setSelectedGames([]);
      }
      reorderInitialListRef.current = [...gamesList];
      setIsReorderMode(true);
    }
  };

  const moveGameInList = useCallback((sourceId, targetId, expectedRating, saveToStorage = false) => {
    if (!canEditCatalog) return;
    setGamesList(prev => {
      const sourceIndex = prev.findIndex(g => g.id === sourceId);
      const targetIndex = prev.findIndex(g => g.id === targetId);
      if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) return prev;

      const sourceGame = prev[sourceIndex];
      const targetGame = prev[targetIndex];
      const sRating = calcRating(sourceGame.ratings);
      const tRating = calcRating(targetGame.ratings);

      if (Math.abs(sRating - expectedRating) > 0.05 || Math.abs(tRating - expectedRating) > 0.05) return prev;

      const nextList = [...prev];
      nextList.splice(sourceIndex, 1);
      const newTargetIndex = nextList.findIndex(g => g.id === targetId);
      if (newTargetIndex === -1) return prev;

      const insertIndex = sourceIndex < targetIndex ? newTargetIndex + 1 : newTargetIndex;
      nextList.splice(insertIndex, 0, sourceGame);

      if (saveToStorage) {
        const profileId = catalogProfile?.id || currentUser?.id;
        try {
          localStorage.setItem(getCustomOrderKey(profileId), JSON.stringify(nextList.map(g => g.id)));
        } catch (_) { }
      }

      return nextList;
    });
  }, [canEditCatalog, catalogProfile, currentUser]);

  const handleReorderDragStart = useCallback((game, e) => {
    if (!canEditCatalog) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    cleanupActiveDragImmediate();

    const rating = calcRating(game.ratings);
    const cardWrap = e.currentTarget.closest('.card-wrap');
    const cardContent = cardWrap?.querySelector('.card');
    if (!cardWrap || !cardContent) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const initialRect = cardWrap.getBoundingClientRect();
    const grabOffsetX = startX - initialRect.left;
    const grabOffsetY = startY - initialRect.top;

    dragStartRef.current = {
      startX,
      startY,
      grabOffsetX,
      grabOffsetY,
      gameId: game.id,
      rating,
      cardWrap,
      cardContent,
      initialRect
    };
    dragInitialListRef.current = [...gamesList];
    isDraggingCardRef.current = false;

    const runHitTest = () => {
      dragMoveFrameRef.current = 0;
      const start = dragStartRef.current;
      if (!start.gameId || !isDraggingCardRef.current) return;
      const { clientX, clientY } = dragMovePointerRef.current;

      if (clientY < 75) {
        window.scrollBy({ top: -9, behavior: 'auto' });
      } else if (clientY > window.innerHeight - 75) {
        window.scrollBy({ top: 9, behavior: 'auto' });
      }

      const underElem = document.elementFromPoint(clientX, clientY);
      const targetWrap = underElem?.closest('.card-wrap[data-game-id]');
      let targetId = null;

      if (targetWrap) {
        const tId = targetWrap.getAttribute('data-game-id');
        const tRating = parseFloat(targetWrap.getAttribute('data-game-rating'));
        if (tId && tId !== start.gameId && !isNaN(tRating) && Math.abs(tRating - start.rating) < 0.05) {
          targetId = tId;
        }
      } else {
        const groupCards = [...document.querySelectorAll('.card-wrap[data-game-rating]')].filter(c => {
          const r = parseFloat(c.getAttribute('data-game-rating'));
          return !isNaN(r) && Math.abs(r - start.rating) < 0.05;
        });
        let minDist = Infinity;
        let closestId = null;
        for (const card of groupCards) {
          const rect = card.getBoundingClientRect();
          const clampX = Math.max(rect.left, Math.min(clientX, rect.right));
          const clampY = Math.max(rect.top, Math.min(clientY, rect.bottom));
          const d = Math.hypot(clientX - clampX, clientY - clampY);
          if (d < minDist) {
            minDist = d;
            closestId = card.getAttribute('data-game-id');
          }
        }
        if (minDist <= 55 && closestId && closestId !== start.gameId) {
          targetId = closestId;
        }
      }

      if (targetId && targetId !== start.gameId) {
        const now = Date.now();
        if (now - lastSwapTimeRef.current > 160) {
          lastSwapTimeRef.current = now;
          moveGameInList(start.gameId, targetId, start.rating, false);
        }
      }
    };

    const handleWindowPointerMove = (moveEvent) => {
      const start = dragStartRef.current;
      if (!start.gameId) return;

      const dx = moveEvent.clientX - start.startX;
      const dy = moveEvent.clientY - start.startY;
      const dist = Math.hypot(dx, dy);

      if (!isDraggingCardRef.current) {
        if (dist > 4) {
          isDraggingCardRef.current = true;
          setDraggedGameId(start.gameId);
          setDraggedRating(start.rating);
          document.body.classList.add('is-reordering-drag');
          start.cardWrap.classList.add('reorder-dragging');

          document.querySelectorAll('.reorder-drag-ghost, #reorder-active-drag-clone').forEach(el => el.remove());

          const ghost = document.createElement('div');
          ghost.id = 'reorder-active-drag-clone';
          ghost.className = `card-wrap reorder-drag-ghost ${activeView === 'grid' ? 'grid-view' : ''}`;
          ghost.style.position = 'fixed';
          ghost.style.top = '0px';
          ghost.style.left = '0px';
          ghost.style.width = `${start.initialRect.width}px`;
          ghost.style.height = `${start.initialRect.height}px`;
          ghost.style.zIndex = '999999';
          ghost.style.pointerEvents = 'none';
          ghost.style.transform = `translate3d(${moveEvent.clientX - start.grabOffsetX}px, ${moveEvent.clientY - start.grabOffsetY}px, 0) scale(1.04) rotate(1.2deg)`;

          const cardClone = start.cardContent.cloneNode(true);
          cardClone.style.opacity = '1';
          cardClone.style.visibility = 'visible';
          ghost.appendChild(cardClone);

          document.body.appendChild(ghost);
          dragCloneRef.current = ghost;

          start.cardContent.style.opacity = '0';
          start.cardContent.style.visibility = 'hidden';
        } else {
          return;
        }
      }

      if (dragCloneRef.current) {
        dragCloneRef.current.style.transform = `translate3d(${moveEvent.clientX - start.grabOffsetX}px, ${moveEvent.clientY - start.grabOffsetY}px, 0) scale(1.04) rotate(1.2deg)`;
      }

      dragMovePointerRef.current = { clientX: moveEvent.clientX, clientY: moveEvent.clientY };
      if (!dragMoveFrameRef.current) {
        dragMoveFrameRef.current = requestAnimationFrame(runHitTest);
      }
    };

    const handleWindowPointerUp = (upEvent) => {
      if (dragMoveFrameRef.current) {
        cancelAnimationFrame(dragMoveFrameRef.current);
        dragMoveFrameRef.current = 0;
      }
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
      window.removeEventListener('blur', handleWindowPointerUp);
      activeMoveHandlerRef.current = null;
      activeUpHandlerRef.current = null;

      document.body.classList.remove('is-reordering-drag');

      const start = dragStartRef.current;
      const clone = dragCloneRef.current;

      if (isDraggingCardRef.current && clone && start.cardWrap) {
        const groupCards = [...document.querySelectorAll('.card-wrap[data-game-rating]')].filter(c => {
          const r = parseFloat(c.getAttribute('data-game-rating'));
          return !isNaN(r) && Math.abs(r - start.rating) < 0.05;
        });

        let minDist = Infinity;
        const clientX = upEvent.clientX ?? start.startX;
        const clientY = upEvent.clientY ?? start.startY;

        for (const card of groupCards) {
          const rect = card.getBoundingClientRect();
          const clampX = Math.max(rect.left, Math.min(clientX, rect.right));
          const clampY = Math.max(rect.top, Math.min(clientY, rect.bottom));
          const d = Math.hypot(clientX - clampX, clientY - clampY);
          if (d < minDist) minDist = d;
        }

        const isFarAway = minDist > 100;

        if (isFarAway) {
          if (dragInitialListRef.current) {
            setGamesList(dragInitialListRef.current);
          }
          clone.style.transition = 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)';
          void clone.offsetHeight;
          clone.style.transform = `translate3d(${start.initialRect.left}px, ${start.initialRect.top}px, 0) scale(1) rotate(0)`;

          if (dragCleanupTimerRef.current) clearTimeout(dragCleanupTimerRef.current);
          const currentClone = clone;
          dragCleanupTimerRef.current = setTimeout(() => {
            dragCleanupTimerRef.current = null;
            if (currentClone?.parentNode) currentClone.remove();
            document.querySelectorAll('.reorder-drag-ghost, #reorder-active-drag-clone').forEach(el => el.remove());
            if (dragCloneRef.current === currentClone) dragCloneRef.current = null;
            const activeWrap = document.querySelector(`.card-wrap[data-game-id="${start.gameId}"]`) || start.cardWrap;
            const activeContent = activeWrap?.querySelector('.card') || start.cardContent;
            if (activeContent) {
              activeContent.style.opacity = '';
              activeContent.style.visibility = '';
            }
            activeWrap?.classList.remove('reorder-dragging');
            setDraggedGameId(null);
            setDraggedRating(null);
            isDraggingCardRef.current = false;
          }, 230);
        } else {
          const currentWrap = document.querySelector(`.card-wrap[data-game-id="${start.gameId}"]`) || start.cardWrap;
          const targetRect = getUntransformedRect(currentWrap) || currentWrap.getBoundingClientRect();

          const curX = (upEvent.clientX ?? start.startX) - start.grabOffsetX;
          const curY = (upEvent.clientY ?? start.startY) - start.grabOffsetY;
          const distToTarget = Math.hypot(curX - targetRect.left, curY - targetRect.top);

          const finishSettle = () => {
            if (dragCleanupTimerRef.current) {
              clearTimeout(dragCleanupTimerRef.current);
              dragCleanupTimerRef.current = null;
            }
            if (clone?.parentNode) clone.remove();
            document.querySelectorAll('.reorder-drag-ghost, #reorder-active-drag-clone').forEach(el => el.remove());
            dragCloneRef.current = null;
            const activeWrap = document.querySelector(`.card-wrap[data-game-id="${start.gameId}"]`) || currentWrap;
            const activeContent = activeWrap?.querySelector('.card') || start.cardContent;
            if (activeContent) {
              activeContent.style.opacity = '';
              activeContent.style.visibility = '';
            }
            activeWrap?.classList.remove('reorder-dragging');
            setDraggedGameId(null);
            setDraggedRating(null);
            isDraggingCardRef.current = false;
          };

          if (distToTarget < 10) {
            finishSettle();
          } else {
            clone.style.transition = 'transform 0.16s cubic-bezier(0.2, 0.9, 0.3, 1)';
            void clone.offsetHeight;
            clone.style.transform = `translate3d(${targetRect.left}px, ${targetRect.top}px, 0) scale(1) rotate(0)`;

            if (dragCleanupTimerRef.current) clearTimeout(dragCleanupTimerRef.current);
            dragCleanupTimerRef.current = setTimeout(finishSettle, 170);
          }
        }
      } else {
        if (clone?.parentNode) clone.remove();
        document.querySelectorAll('.reorder-drag-ghost, #reorder-active-drag-clone').forEach(el => el.remove());
        dragCloneRef.current = null;
        if (start.cardContent) {
          start.cardContent.style.opacity = '';
          start.cardContent.style.visibility = '';
        }
        start.cardWrap?.classList.remove('reorder-dragging');
        setDraggedGameId(null);
        setDraggedRating(null);
        isDraggingCardRef.current = false;
      }

      dragStartRef.current = { startX: 0, startY: 0, gameId: null, rating: null, cardWrap: null, cardContent: null, initialRect: null };
    };

    activeMoveHandlerRef.current = handleWindowPointerMove;
    activeUpHandlerRef.current = handleWindowPointerUp;

    window.addEventListener('pointermove', handleWindowPointerMove, { passive: true });
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    window.addEventListener('blur', handleWindowPointerUp);
  }, [canEditCatalog, activeView, gamesList, moveGameInList, cleanupActiveDragImmediate]);

  const ratingGroupCounts = useMemo(() => {
    const counts = {};
    for (const g of filteredGames) {
      const r = calcRating(g.ratings);
      counts[r] = (counts[r] || 0) + 1;
    }
    return counts;
  }, [filteredGames]);

  const genreClickTimerRef = useRef(null);
  const genreTapRef = useRef({ genre: null, time: 0 });
  const suppressGenreClickRef = useRef(false);
  const suppressNativeDoubleClickRef = useRef(false);

  const handleGenreClick = (genre) => {
    if (genreClickTimerRef.current) {
      clearTimeout(genreClickTimerRef.current);
      genreClickTimerRef.current = null;
    }
    genreClickTimerRef.current = setTimeout(() => {
      genreClickTimerRef.current = null;
      setExcludedGenres(prevExcluded => {
        if (prevExcluded.includes(genre)) {
          return prevExcluded.filter(item => item !== genre);
        }
        setSelectedGenres(prevSelected => prevSelected.includes(genre)
          ? prevSelected.filter(item => item !== genre)
          : [...prevSelected, genre]
        );
        return prevExcluded;
      });
    }, 180);
  };

  const handleGenreDoubleClick = (genre) => {
    if (genreClickTimerRef.current) {
      clearTimeout(genreClickTimerRef.current);
      genreClickTimerRef.current = null;
    }
    setSelectedGenres(prev => prev.filter(item => item !== genre));
    setExcludedGenres(prev => prev.includes(genre)
      ? prev.filter(item => item !== genre)
      : [...prev, genre]
    );
  };

  const handleGenrePointerUp = (genre, e) => {
    if (e.pointerType !== 'touch') return;

    const now = Date.now();
    const previousTap = genreTapRef.current;
    if (previousTap.genre === genre && now - previousTap.time < 360) {
      genreTapRef.current = { genre: null, time: 0 };
      suppressGenreClickRef.current = true;
      suppressNativeDoubleClickRef.current = true;
      handleGenreDoubleClick(genre);
      return;
    }

    genreTapRef.current = { genre, time: now };
  };

  const handleGenreClickEvent = (genre) => {
    if (suppressGenreClickRef.current) {
      suppressGenreClickRef.current = false;
      return;
    }
    handleGenreClick(genre);
  };

  const handleGenreDoubleClickEvent = (genre) => {
    if (suppressNativeDoubleClickRef.current) {
      suppressNativeDoubleClickRef.current = false;
      return;
    }
    handleGenreDoubleClick(genre);
  };

  const handleGenreContextMenu = (genre, e) => {
    e.preventDefault();
    handleGenreDoubleClick(genre);
  };

  const clearGenreFilters = () => {
    setSelectedGenres([]);
    setExcludedGenres([]);
  };

  const navigateToGame = useCallback((game) => {
    const url = new URL(window.location.href);
    url.searchParams.set('game', game.id);
    window.history.pushState({ gameId: game.id }, '', url);
    setGamePage(game);
    setModalGame(null);
    setRouletteOpen(false);
    setSpeedDialOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const openGameFromComment = useCallback((game) => {
    setCommentsDrawerOpen(false);
    setSpeedDialOpen(false);
    if (isMobile) {
      navigateToGame(game);
    } else {
      setModalGame(game);
    }
  }, [isMobile, navigateToGame]);

  const closeGamePage = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('game');
    window.history.pushState({}, '', url);
    setGamePage(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleCardClick = useCallback((game) => {
    if (compareMode) {
      setSelectedGames(prev => {
        const next = prev.includes(game.id) ? prev.filter(id => id !== game.id) : [...prev, game.id];
        if (next.length === 0) setCompareMode(false);
        return next;
      });
    } else if (isMobile) {
      navigateToGame(game);
    } else {
      setModalGame(game);
    }
  }, [compareMode, isMobile, navigateToGame]);

  const openGameEditor = useCallback((game) => {
    if (!isSignedIn) {
      setAuthModalTab('signin');
      setAuthModalOpen(true);
      return;
    }
    if (!canEditCatalog) return;
    setModalGame(null);
    window.location.assign(`./add-game?edit=${encodeURIComponent(game.id)}`);
  }, [isSignedIn, canEditCatalog]);

  const handleCardLongPress = useCallback((game) => {
    setCompareMode(true);
    setSelectedGames(prev => (prev.includes(game.id) ? prev : [...prev, game.id]));
    setSpeedDialOpen(false);
  }, []);

  const handleKeyboardReorder = useCallback((game, direction) => {
    if (!canEditCatalog || !isReorderMode) return;
    const idx = filteredGames.findIndex(g => g.id === game.id);
    if (idx === -1) return;
    const neighbor = filteredGames[idx + direction];
    if (!neighbor) return;
    const rating = calcRating(game.ratings);
    const neighborRating = calcRating(neighbor.ratings);
    if (Math.abs(rating - neighborRating) > 0.05) return;
    moveGameInList(game.id, neighbor.id, rating, true);
    requestAnimationFrame(() => {
      const escapedId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(String(game.id)) : String(game.id);
      const nextEl = document.querySelector(`#grid [data-game-id="${escapedId}"]`);
      if (nextEl && typeof nextEl.focus === 'function') {
        nextEl.focus();
      }
    });
  }, [canEditCatalog, isReorderMode, filteredGames, moveGameInList]);

  const handleCompareConfirm = () => {
    if (selectedGames.length < 2) {
      showAlert({
        title: 'Сравнение игр',
        message: 'Выберите хотя бы 2 игры.',
        confirmLabel: 'Понятно'
      });
      return;
    }
    setCompareModalOpen(true);
  };

  const cancelCompare = () => {
    setCompareMode(false);
    setSelectedGames([]);
  };

  const applySearchSuggestion = (query) => {
    setSearch(query);
    setDebouncedSearch(query);
    setSearchFocused(false);
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  };

  if (gamePage && isMobile) {
    return (
      <MotionConfig reducedMotion="user">
        <GamePage
          key={gamePage.id}
          game={gamePage}
          games={gamesList}
          reviews={reviewsMap}
          catalogProfile={catalogProfile}
          onBack={closeGamePage}
          onOpenGame={navigateToGame}
          currentUser={currentUser}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div>
        <button id="scroll-to-top" type="button" className={showScrollTop ? 'visible' : ''} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Наверх" title="Наверх">↑</button>

        <aside
          ref={genrePanelRef}
          className={`genre-panel ${showGenrePanel ? 'active' : ''}`}
          aria-label="Фильтр по жанрам"
          aria-hidden={!showGenrePanel}
        >
          <div className="genre-filter-tools">
            <div className="genre-helper">
              <span className="genre-helper-key">+</span>
              <span>включить жанр</span>
              <span className="genre-helper-key">−</span>
              <span>исключить жанр</span>
              <span className="genre-helper-spacer" aria-hidden="true" />
              <button type="button" className="genre-icon-btn" onClick={clearGenreFilters} title="Сбросить фильтр" aria-label="Сбросить фильтр">⟳</button>
              <button type="button" className="genre-icon-btn" onClick={() => setShowGenrePanel(false)} title="Закрыть" aria-label="Закрыть">×</button>
            </div>
          </div>

          <div className="genre-list">
            {GENRES.map(g => (
              <button
                key={g}
                type="button"
                className={`genre-tag ${selectedGenres.includes(g) ? 'active' : ''} ${excludedGenres.includes(g) ? 'excluded' : ''}`}
                onClick={() => handleGenreClickEvent(g)}
                onPointerUp={(e) => handleGenrePointerUp(g, e)}
                onDoubleClick={() => handleGenreDoubleClickEvent(g)}
                onContextMenu={(e) => handleGenreContextMenu(g, e)}
                aria-pressed={selectedGenres.includes(g)}
                title={excludedGenres.includes(g) ? 'Жанр исключён (клик/ПКМ чтобы вернуть)' : 'ПКМ или 2-й клик: исключить жанр'}
              >
                {g}
              </button>
            ))}
          </div>
        </aside>

        <nav className={`speed-dial ${speedDialOpen ? 'open' : ''}`} id="speed-dial" aria-label="Быстрые действия">
          <button type="button" className="speed-dial-main" onClick={() => { setSpeedDialOpen(o => !o); setShowGenrePanel(false); }} title="Меню" aria-label="Меню быстрых действий" aria-expanded={speedDialOpen}>
            <div className="menu__icon">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </button>
          <div className="speed-dial-items" ref={speedDialItemsRef}>
            <div className="sd-item">
              <button type="button" className="sd-label" title="Рулетка" onClick={() => { setRouletteOpen(true); setSpeedDialOpen(false); }}>
                <span>🎲</span> Во что сыграть?
              </button>
            </div>
            <div className="sd-item">
              <button type="button" className="sd-label" title="Сравнить" onClick={() => { compareMode ? cancelCompare() : setCompareMode(true); setSpeedDialOpen(false); }}>
                <span>⚖️</span> {compareMode ? 'Отмена сравнения' : 'Сравнить игры'}
              </button>
            </div>
            <div className="sd-item">
              <button type="button" className="sd-label" title="Фильтр по жанрам" style={selectedGenres.length > 0 ? { borderColor: 'rgba(197,165,128,0.6)', background: 'rgba(197,165,128,0.1)' } : {}} onClick={() => { setShowGenrePanel(o => !o); setSpeedDialOpen(false); }}>
                <span>🏷️</span> {isMobile ? 'Жанры' : <>Жанры <span className="sd-hotkey">(f)</span></>} {selectedGenres.length + excludedGenres.length > 0 ? `(${selectedGenres.length + excludedGenres.length})` : ''}
              </button>
            </div>
            {!isMobile && (
              <div className="sd-item">
                <button type="button" className="sd-label" title="Вид" onClick={() => { setView(view === 'grid' ? 'list' : 'grid'); setSpeedDialOpen(false); }}>
                  <span style={{ fontSize: '1.2em' }}>{view === 'grid' ? '☰' : '⊞'}</span> {view === 'grid' ? <>Вид: список <span className="sd-hotkey">(v)</span></> : <>Вид: сетка <span className="sd-hotkey">(v)</span></>}
                </button>
              </div>
            )}
            {isMobile && (
              <div className="sd-item">
                <button
                  type="button"
                  className="sd-label"
                  title="Поделиться библиотекой"
                  onClick={() => {
                    setSpeedDialOpen(false);
                    handleShareLibrary();
                  }}
                >
                  <span>🔗</span> Поделиться
                </button>
              </div>
            )}
          </div>
        </nav>
        <button type="button" className="speed-dial-overlay" onClick={() => setSpeedDialOpen(false)} aria-label="Закрыть меню" aria-hidden={!speedDialOpen} tabIndex={-1} />

        <AnimatePresence>
          {shareToast && (
            <motion.div
              className="mobile-share-toast"
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.95 }}
              transition={{ duration: 0.2 }}
            >
              <span>✓</span> Ссылка скопирована!
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {ratingInfoOpen && (
            <motion.div
              className="rating-info-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              onClick={() => setRatingInfoOpen(false)}
              aria-hidden="true"
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {profileOpen && (
            <motion.div
              className="profile-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              onClick={() => setProfileOpen(false)}
              aria-hidden="true"
            />
          )}
        </AnimatePresence>

        <LibraryDrawer
          isOpen={libraryDrawerOpen}
          onClose={() => setLibraryDrawerOpen(false)}
          currentUserId={currentUser?.id || null}
          onSelectProfile={(username) => {
            window.location.href = `./?profile=${encodeURIComponent(username)}`;
          }}
        />

        <CommentsDrawer
          isOpen={commentsDrawerOpen}
          onClose={() => setCommentsDrawerOpen(false)}
          profile={catalogProfile}
          currentUser={currentUser}
          games={gamesList}
          onOpenGame={openGameFromComment}
          onRequestAuth={() => {
            setCommentsDrawerOpen(false);
            setAuthModalTab('signin');
            setAuthModalOpen(true);
          }}
        />

        <AuthModal
          isOpen={authModalOpen}
          initialTab={authModalTab}
          onClose={() => {
            setAuthModalOpen(false);
            setAuthModalTab('signin');
          }}
        />

        <header
          className={`site-header ${headerHidden ? 'header-hidden mobile-hidden' : 'header-visible mobile-visible'}`}
          ref={headerRef}
        >
          <div className="site-header-inner">
            <div className="site-header-brand">
              <a
                href="./"
                className="site-header-brand-link"
                aria-label="Zvux Good Games — на главную"
                onClick={(e) => {
                  if (window.location.pathname === '/' && !window.location.search && !window.location.hash) {
                    e.preventDefault();
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
              >
                <span className="site-header-logo" aria-hidden="true">ZGG</span>
                <span className="site-header-brand-text">
                  <span className="site-header-brand-title">
                    {isMobile ? (
                      <><span>Zvux</span><span>Good Games</span></>
                    ) : (
                      'Zvux Good Games'
                    )}
                  </span>
                  {!isMobile && (
                    <span className="site-header-subtitle">
                      {isExternalCatalog && catalogProfile ? (
                        <>
                          Библиотека <span className="site-header-user">@{catalogProfile.username}</span> · {filteredGames.length !== gamesList.length ? `${formatGameCount(filteredGames.length)} (из ${gamesList.length})` : formatGameCount(gamesList.length)} · только просмотр
                        </>
                      ) : isSignedIn && catalogProfile ? (
                        <>
                          Библиотека <span className="site-header-user">@{catalogProfile.username}</span> · {filteredGames.length !== gamesList.length ? `${formatGameCount(filteredGames.length)} (из ${gamesList.length})` : formatGameCount(gamesList.length)}
                        </>
                      ) : (
                        'Войдите в аккаунт, чтобы открыть свой каталог'
                      )}
                    </span>
                  )}
                </span>
              </a>
              {!isMobile && isExternalCatalog && catalogProfile && (
                <button
                  type="button"
                  className="catalog-back-link"
                  onClick={() => { window.location.href = './'; }}
                  title={isSignedIn ? 'Вернуться в мой каталог' : 'Вернуться на главную'}
                >
                  {isSignedIn ? '← Мой каталог' : '← Главная'}
                </button>
              )}
            </div>

            {!isMobile && (
              <nav className="site-header-nav" aria-label="Основная навигация">
                <button
                  type="button"
                  className="site-header-pill"
                  onClick={() => {
                    setProfileOpen(false);
                    setRatingInfoOpen(false);
                    setLibraryDrawerOpen(true);
                  }}
                >
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
                  </svg>
                  <span>Библиотеки пользователей</span>
                </button>

                {catalogProfile && (
                  <button
                    type="button"
                    className="site-header-pill"
                    onClick={() => {
                      setProfileOpen(false);
                      setRatingInfoOpen(false);
                      setLibraryDrawerOpen(false);
                      setCommentsDrawerOpen(true);
                    }}
                  >
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                    <span>Комментарии</span>
                  </button>
                )}

                {catalogProfile && (
                  <a
                    className="site-header-pill"
                    href={
                      isExternalCatalog
                        ? `stats?profile=${encodeURIComponent(catalogProfile.username)}`
                        : 'stats'
                    }
                  >
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
                    </svg>
                    <span>Статистика</span>
                  </a>
                )}
              </nav>
            )}

            <div className="site-header-spacer" />

            {canEditCatalog && (
              <a
                className="site-header-cta"
                href="./add-game"
                aria-label="Добавить новую игру"
                title="Добавить новую игру"
              >
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                {!isMobile && <span>Добавить игру</span>}
              </a>
            )}

            <div className="site-header-actions-right">
              <div className="site-header-info-wrap" ref={ratingInfoRef}>
                <button
                  type="button"
                  className="site-header-ib"
                  aria-label={RATING_INFO.title}
                  title={RATING_INFO.title}
                  aria-expanded={ratingInfoOpen}
                  onClick={() => {
                    setRatingInfoOpen(open => !open);
                    setProfileOpen(false);
                  }}
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 11v5M12 8h.01" />
                  </svg>
                </button>
                {ratingInfoOpen && (
                  <div
                    className="rating-info-popover"
                    role="dialog"
                    aria-label={RATING_INFO.title}
                    onWheel={(e) => e.stopPropagation()}
                  >
                    <h2>{RATING_INFO.title}</h2>
                    <InfoFormattedText className="rating-info-text rating-info-usage-text">
                      {isMobile ? RATING_INFO.mobileText : RATING_INFO.desktopText}
                    </InfoFormattedText>
                    <InfoFormattedText className="rating-info-note">{RATING_INFO.note}</InfoFormattedText>
                  </div>
                )}
              </div>

              {!isMobile && (
                <div className="site-header-share-wrap">
                  <button
                    type="button"
                    className={`site-header-ib site-header-share-btn ${shareCopied ? 'copied' : ''}`}
                    aria-label={shareCopied ? 'Ссылка скопирована' : 'Скопировать ссылку на библиотеку'}
                    title={shareCopied ? 'Ссылка скопирована' : 'Скопировать ссылку на библиотеку'}
                    onClick={handleShareLibrary}
                  >
                    {shareCopied ? (
                      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                      </svg>
                    )}
                  </button>
                  <AnimatePresence>
                    {shareCopied && (
                      <motion.div
                        className="site-header-share-tooltip"
                        initial={{ opacity: 0, y: 4, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 2, scale: 0.95 }}
                        transition={{ duration: 0.15 }}
                      >
                        Ссылка скопирована!
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              <button
                type="button"
                className="site-header-ib"
                aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
                title={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              >
                {theme === 'dark' ? (
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="5" />
                    <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                  </svg>
                )}
              </button>

              {isSignedIn ? (
                <div className="site-header-profile-wrap" ref={profileRef}>
                  <button
                    type="button"
                    className="site-header-avatar-btn"
                    aria-label={
                      profileOpen
                        ? 'Закрыть профиль'
                        : isModerator && moderationCount > 0
                          ? `Открыть профиль: в очереди ${formatSubmissionCount(moderationCount)}`
                          : 'Открыть профиль'
                    }
                    aria-expanded={profileOpen}
                    title={
                      profileOpen
                        ? 'Закрыть профиль'
                        : isModerator && moderationCount > 0
                          ? `Профиль (${formatSubmissionCount(moderationCount)} в очереди)`
                          : 'Профиль'
                    }
                    onClick={() => {
                      setProfileOpen(prev => !prev);
                      setRatingInfoOpen(false);
                    }}
                  >
                    {profileAvatarUrl ? (
                      <img className="site-header-avatar-img" src={profileAvatarUrl} alt="" width="36" height="36" decoding="async" />
                    ) : (
                      <span className="site-header-avatar-fallback">
                        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="8" r="3.5" />
                          <path d="M5 20c.7-3.4 3.3-5.2 7-5.2s6.3 1.8 7 5.2" />
                        </svg>
                      </span>
                    )}
                    {isModerator && moderationCount > 0 && (
                      <span
                        className="moderator-queue-badge"
                        aria-label={`Заявок в очереди: ${moderationCount}`}
                      >
                        {moderationCount > 99 ? '99+' : moderationCount}
                      </span>
                    )}
                  </button>

                  <ProfilePopover
                    isOpen={profileOpen}
                    onClose={() => setProfileOpen(false)}
                    user={currentUser}
                    ownGameCount={!isExternalCatalog && isSignedIn ? gamesList.length : null}
                    onOpenPasswordReset={() => {
                      setAuthModalTab('reset-password');
                      setAuthModalOpen(true);
                    }}
                    onAvatarChange={(url) => {
                      setProfileAvatarUrl(url || '');
                      try {
                        if (url) {
                          localStorage.setItem('site_cached_avatar', url);
                          sessionStorage.setItem('site_cached_avatar', url);
                        } else {
                          localStorage.removeItem('site_cached_avatar');
                          sessionStorage.removeItem('site_cached_avatar');
                        }
                      } catch (_) { }
                    }}
                    onModerationCountChange={(count) => {
                      setModerationCount(count);
                    }}
                    onGameDeleted={(deletedTitle) => {
                      const normalizedTarget = deletedTitle.trim();
                      setGamesList(prev => {
                        const removedIds = new Set();
                        const next = prev.filter(g => {
                          if (g?.title?.trim() === normalizedTarget) {
                            removedIds.add(g.id);
                            return false;
                          }
                          return true;
                        });
                        setSelectedGames(sel => sel.filter(id => !removedIds.has(id)));
                        setModalGame(m => (m && (removedIds.has(m.id) || m.title?.trim() === normalizedTarget) ? null : m));
                        setGamePage(gp => (gp && (removedIds.has(gp.id) || gp.title?.trim() === normalizedTarget) ? null : gp));
                        return next;
                      });
                    }}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className="site-header-signin-btn"
                  title="Войти в аккаунт"
                  onClick={() => {
                    setAuthModalTab('signin');
                    setAuthModalOpen(true);
                  }}
                >
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="3.5" />
                    <path d="M5 20c.7-3.4 3.3-5.2 7-5.2s6.3 1.8 7 5.2" />
                  </svg>
                  {!isMobile && <span>Войти</span>}
                </button>
              )}
            </div>
          </div>
        </header>

        {isMobile && (
          <div className="mobile-header-subbar">
            <nav className="mobile-nav-grid" aria-label="Основная навигация">
              <button
                type="button"
                className="mobile-nav-pill"
                onClick={() => {
                  setProfileOpen(false);
                  setRatingInfoOpen(false);
                  setLibraryDrawerOpen(true);
                }}
              >
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
                </svg>
                <span>Пользователи</span>
              </button>

              {catalogProfile && (
                <button
                  type="button"
                  className="mobile-nav-pill"
                  onClick={() => {
                    setProfileOpen(false);
                    setRatingInfoOpen(false);
                    setLibraryDrawerOpen(false);
                    setCommentsDrawerOpen(true);
                  }}
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                  <span>Комментарии</span>
                </button>
              )}

              {catalogProfile && (
                <a
                  className="mobile-nav-pill"
                  href={
                    isExternalCatalog
                      ? `stats?profile=${encodeURIComponent(catalogProfile.username)}`
                      : 'stats'
                  }
                >
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
                  </svg>
                  <span>Статистика</span>
                </a>
              )}
            </nav>

            <div className="mobile-catalog-subtitle">
              {isExternalCatalog && catalogProfile ? (
                <>
                  Библиотека <span className="site-header-user">@{catalogProfile.username}</span> · {filteredGames.length !== gamesList.length ? `${formatGameCount(filteredGames.length)} (из ${gamesList.length})` : formatGameCount(gamesList.length)} · только просмотр
                  <button
                    type="button"
                    className="catalog-back-link"
                    onClick={() => { window.location.href = './'; }}
                    title={isSignedIn ? 'Вернуться в мой каталог' : 'Вернуться на главную'}
                  >
                    {isSignedIn ? '← Мой каталог' : '← Главная'}
                  </button>
                </>
              ) : isSignedIn && catalogProfile ? (
                <>
                  Библиотека <span className="site-header-user">@{catalogProfile.username}</span> · {filteredGames.length !== gamesList.length ? `${formatGameCount(filteredGames.length)} (из ${gamesList.length})` : formatGameCount(gamesList.length)}
                </>
              ) : (
                'Войдите в аккаунт, чтобы открыть свой каталог'
              )}
            </div>
          </div>
        )}

        {gamesList.length > 0 && (
          <section className={`controls-bar search-only ${controlsCompact ? 'compact' : ''} ${headerHidden ? 'header-hidden mobile-header-hidden' : 'header-visible mobile-header-visible'}`} aria-label="Поиск и сравнение">
            <div
              className="search-wrapper"
              ref={searchWrapperRef}
              style={{ flex: 1 }}
              onFocus={() => !isReorderMode && setSearchFocused(true)}
            >
              <input
                ref={searchInputRef}
                type="text"
                id="search"
                name="catalogFilterSearch"
                role="combobox"
                aria-autocomplete="list"
                aria-label="Поиск по играм, жанрам, годам, оценкам или компаниям"
                placeholder={isReorderMode ? 'Поиск недоступен в режиме перемещения' : (isMobile ? 'Поиск по играм, студиям и многому другому...' : 'Поиск по играм, жанрам, годам, оценкам или компаниям...')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                disabled={isReorderMode}
                aria-expanded={searchSuggestionsOpen}
                aria-controls="search-suggestions"
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
              {search && !isReorderMode && <button type="button" id="clear-search" onClick={() => { setSearch(''); setDebouncedSearch(''); }} title="Очистить поиск" aria-label="Очистить поиск">×</button>}
              <AnimatePresence initial={false}>
                {searchSuggestionsOpen && !isReorderMode && (
                  <motion.div
                    key="search-suggestions"
                    id="search-suggestions"
                    className="search-suggestions"
                    role="listbox"
                    aria-label="Примеры поисковых запросов"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {SEARCH_SUGGESTIONS.map(({ query, hint }) => (
                      <button
                        key={query}
                        type="button"
                        className="search-suggestion"
                        role="option"
                        aria-label={`Подставить запрос: ${query}`}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => applySearchSuggestion(query)}
                      >
                        <span className="search-suggestion-body">
                          <span className="search-suggestion-query">{query}</span>
                          <span className="search-suggestion-separator" aria-hidden="true">|</span>
                          <span className="search-suggestion-hint">{hint}</span>
                        </span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            {canEditCatalog && (
              <div className="reorder-btn-wrap">
                <button
                  type="button"
                  className={`reorder-toggle-btn ${isReorderMode ? 'active' : ''}`}
                  onClick={toggleReorderMode}
                  disabled={isFilterActive}
                  title={isFilterActive ? 'Сбросьте поиск и фильтры для изменения порядка' : (isReorderMode ? (isMobile ? 'Применить изменения' : 'Применить изменения и выйти (Esc для отмены)') : 'Изменить порядок')}
                  aria-label={isReorderMode ? 'Применить изменения и выйти' : 'Изменить порядок'}
                  aria-pressed={isReorderMode}
                >
                  {isReorderMode ? (
                    <>
                      <span className="reorder-btn-check" aria-hidden="true">✓</span>
                      <span className="reorder-btn-text">Готово</span>
                    </>
                  ) : (
                    <span className="reorder-btn-icon" aria-hidden="true">⇅</span>
                  )}
                </button>
                {isReorderMode && (
                  <button
                    type="button"
                    className="reorder-cancel-btn"
                    onClick={cancelReorderMode}
                    title="Отменить изменения"
                    aria-label="Отменить изменения"
                  >
                    ✕
                  </button>
                )}
                {!isReorderMode && !isFilterActive && (
                  <div className="reorder-tooltip" role="tooltip" aria-hidden="true">
                    Изменить порядок
                  </div>
                )}
              </div>
            )}
            {(selectedGenres.length > 0 || excludedGenres.length > 0) && (
              <button
                type="button"
                className="btn genre-reset-btn"
                onClick={() => { setSelectedGenres([]); setExcludedGenres([]); }}
                title="Сбросить выбранные и исключённые жанры"
                aria-label="Сбросить жанры"
              >
                🏷️ Сбросить <span className="genre-reset-count">{selectedGenres.length + excludedGenres.length}</span>
              </button>
            )}
            {compareMode && (
              <>
                <div className="controls-separator" />
                <button type="button" className="btn btn-green compare-confirm-btn" onClick={handleCompareConfirm}>Сравнить {selectedGames.length}</button>
                <button type="button" className="btn btn-red" onClick={cancelCompare} aria-label="Отменить сравнение" title="Отменить сравнение">✕</button>
              </>
            )}
          </section>
        )}

        <main>
          <h1 className="sr-only">
            {catalogProfile?.username
              ? `Zvux Good Games — библиотека @${catalogProfile.username}`
              : 'Zvux Good Games — Личная библиотека игр'}
          </h1>
          <AnimatePresence>
            {canEditCatalog && isReorderMode && (
              <motion.div
                key="reorder-banner-container"
                className="reorder-banner-container"
                initial={{ height: 0, opacity: 0 }}
                animate={{
                  height: 'auto',
                  opacity: 1,
                  transition: {
                    height: { duration: 0.42, ease: [0.16, 1, 0.3, 1] },
                    opacity: { duration: 0.3, ease: 'easeOut', delay: 0.08 }
                  }
                }}
                exit={{
                  height: 0,
                  opacity: 0,
                  transition: {
                    height: { duration: 0.35, ease: [0.16, 1, 0.3, 1] },
                    opacity: { duration: 0.2, ease: 'easeIn' }
                  }
                }}
              >
                <div className="reorder-banner-hint">
                  <span className="reorder-banner-text">
                    Режим перемещения: перетаскивай карточки с одинаковой оценкой
                    {!isMobile && <span className="reorder-esc-hint"> · Esc для отмены</span>}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <motion.section layout key={activeView} id="grid" className={activeView === 'grid' ? 'grid-view' : ''} aria-label="Каталог игр">
            <AnimatePresence mode="popLayout">
              {filteredGames.map((game, i) => {
                const rating = calcRating(game.ratings);
                const groupCount = ratingGroupCounts[rating] || 0;
                const isGroupMovable = canEditCatalog && isReorderMode && groupCount > 1;
                const isDimmed = canEditCatalog && isReorderMode && draggedRating !== null && rating !== draggedRating;
                const isDragging = canEditCatalog && isReorderMode && draggedGameId === game.id;
                const fallbackFocusId = filteredGames[0]?.id;
                const activeFocusId = focusedCardId && filteredGames.some(g => g.id === focusedCardId) ? focusedCardId : fallbackFocusId;
                const isTabTarget = isReorderMode ? isGroupMovable : game.id === activeFocusId;
                return (
                  <Card
                    key={game.id}
                    game={game}
                    view={activeView}
                    onClick={handleCardClick}
                    onLongPress={handleCardLongPress}
                    selected={selectedGames.includes(game.id)}
                    compareMode={compareMode}
                    index={i}
                    sortBy={sortBy}
                    isReorderMode={isReorderMode}
                    isGroupMovable={isGroupMovable}
                    isDimmed={isDimmed}
                    isDragging={isDragging}
                    isTabTarget={isTabTarget}
                    onCardFocus={setFocusedCardId}
                    onReorderDragStart={handleReorderDragStart}
                    onKeyboardReorder={handleKeyboardReorder}
                  />
                );
              })}
            </AnimatePresence>
          </motion.section>
          {filteredGames.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="empty-catalog-box"
              style={{
                textAlign: 'center',
                padding: '40px 20px',
                maxWidth: '520px',
                margin: '0 auto',
                userSelect: 'none'
              }}
            >
              {!isSignedIn && !catalogProfile ? (
                <>
                  <div style={{ fontSize: '3rem', marginBottom: 16 }}>🎮</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 8, color: 'var(--text)' }}>
                    Войдите, чтобы видеть свои игры
                  </div>
                  <div style={{ fontSize: '0.92rem', opacity: 0.75, lineHeight: 1.5, marginBottom: 24 }}>
                    У каждого пользователя здесь личный каталог. Чтобы смотреть игры других игроков, откройте список библиотек.
                  </div>
                  <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{
                        padding: '10px 22px',
                        borderRadius: '8px',
                        background: 'var(--primary-color, #3b82f6)',
                        color: '#fff',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '0.92rem'
                      }}
                      onClick={() => {
                        setAuthModalTab('signin');
                        setAuthModalOpen(true);
                      }}
                    >
                      Войти в аккаунт
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{
                        padding: '10px 20px',
                        borderRadius: '8px',
                        border: '1px solid var(--surface-border, rgba(255,255,255,0.15))',
                        background: 'var(--pill-bg, rgba(255,255,255,0.06))',
                        color: 'var(--text)',
                        cursor: 'pointer',
                        fontSize: '0.92rem'
                      }}
                      onClick={() => {
                        setProfileOpen(false);
                        setRatingInfoOpen(false);
                        setLibraryDrawerOpen(true);
                      }}
                    >
                      Смотреть библиотеки
                    </button>
                  </div>
                </>
              ) : gamesList.length ? (
                <>
                  <div style={{ fontSize: '2.5rem', marginBottom: 8 }}>🔍</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 600 }}>Ничего не найдено</div>
                  <div style={{ fontSize: '0.85rem', marginTop: 4, opacity: 0.75 }}>
                    Попробуйте изменить запрос или сбросить фильтры
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 16 }}
                    onClick={() => {
                      setSearch('');
                      setDebouncedSearch('');
                      clearGenreFilters();
                      const url = new URL(window.location.href);
                      url.searchParams.delete('search');
                      window.history.replaceState(window.history.state, '', url);
                    }}
                  >
                    Сбросить поиск и фильтры
                  </button>
                </>
              ) : (
                <>
                  <div style={{ fontSize: '2.5rem', marginBottom: 8 }}>📦</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 600 }}>{isExternalCatalog ? 'В этой библиотеке пока нет игр' : 'Ваш каталог пока пуст'}</div>
                  <div style={{ fontSize: '0.85rem', marginTop: 4, opacity: 0.75 }}>
                    {isExternalCatalog ? 'Автор ещё не добавил игры в свою библиотеку' : 'Добавьте первую игру через зелёную кнопку'}
                  </div>
                </>
              )}
            </motion.div>
          )}
        </main>

        {gamesList.length > 0 && <SortDock value={sortBy} onChange={setSortBy} />}

        <AnimatePresence>
          {modalGame && (
            <GameModal
              key="game-modal"
              game={modalGame}
              allGames={modalGame && !filteredGames.some(game => game.id === modalGame.id) ? [modalGame, ...filteredGames] : filteredGames}
              catalogGames={gamesList}
              reviews={reviewsMap}
              catalogProfile={catalogProfile}
              onClose={() => setModalGame(null)}
              onNavigate={setModalGame}
              canEdit={isSignedIn && canEditCatalog}
              onEdit={openGameEditor}
              currentUser={currentUser}
            />
          )}
        </AnimatePresence>

        <Suspense fallback={null}>
          <AnimatePresence>
            {compareModalOpen && (
              <CompareModal
                key="compare-modal"
                selectedGameIds={selectedGames}
                games={gamesList}
                theme={theme}
                onClose={() => {
                  setCompareModalOpen(false);
                  setCompareMode(false);
                  setSelectedGames([]);
                }}
              />
            )}
          </AnimatePresence>
        </Suspense>

        <Suspense fallback={null}>
          <AnimatePresence>
            {rouletteOpen && (
              <RouletteModal
                key="roulette-modal"
                games={filteredGames}
                totalCatalogCount={gamesList.length}
                onClose={() => setRouletteOpen(false)}
                onSelect={isMobile ? navigateToGame : setModalGame}
              />
            )}
          </AnimatePresence>
        </Suspense>

        {confirmModal}
      </div>
    </MotionConfig>
  );
};
