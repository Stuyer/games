import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { siteSupabase, getCachedLibraries, setCachedLibraries } from '../lib/supabase.js';
import { getOrFetchSignedUrls } from '../lib/cover-cache.js';
import { formatGameCount, getUserLibraryTitle } from '../lib/format.js';
import { useFocusTrap, useScrollLock } from '../lib/ui-a11y.jsx';

export const LibraryDrawer = ({ isOpen, onClose, onSelectProfile, currentUserId = null }) => {
  const initialCache = getCachedLibraries();
  const [libraries, setLibraries] = useState(() => initialCache || []);
  const [loading, setLoading] = useState(() => !initialCache || initialCache.length === 0);
  const [error, setError] = useState('');
  const drawerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useScrollLock(isOpen);
  useFocusTrap(drawerRef, isOpen);

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    const handleKeyDown = event => { if (event.key === 'Escape') onCloseRef.current?.(); };
    window.addEventListener('keydown', handleKeyDown);

    const cached = getCachedLibraries();
    if (cached && cached.length > 0) {
      setLibraries(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const loadLibraries = async () => {
      setError('');
      try {
        if (!siteSupabase) throw new Error('Сервис временно недоступен.');
        const [{ data, error: listError }, { data: modData }] = await Promise.all([
          siteSupabase.rpc('list_public_libraries'),
          siteSupabase.from('profiles').select('id').eq('is_moderator', true)
        ]);
        if (listError) throw listError;
        const entries = data || [];
        const modIdSet = new Set((modData || []).map(m => m.id));
        const avatarPaths = entries.map(item => item.avatar_path).filter(Boolean);
        let avatarByPath = new Map();
        if (avatarPaths.length) {
          avatarByPath = await getOrFetchSignedUrls(siteSupabase, 'profile-avatars', avatarPaths, 604800);
        }
        const mapped = entries.map(item => ({
          ...item,
          is_moderator: modIdSet.has(item.profile_id),
          avatarUrl: item.avatar_path ? avatarByPath.get(item.avatar_path) || '' : ''
        }));

        mapped.sort((a, b) => {
          if (a.is_moderator && !b.is_moderator) return -1;
          if (!a.is_moderator && b.is_moderator) return 1;
          const countA = Number(a.game_count || 0);
          const countB = Number(b.game_count || 0);
          if (countB !== countA) return countB - countA;
          return (a.display_name || a.username || '').localeCompare(b.display_name || b.username || '', 'ru');
        });

        setCachedLibraries(mapped);
        if (active) {
          setLibraries(mapped);
          setLoading(false);
        }
      } catch (loadError) {
        console.error('Load public libraries error:', loadError);
        const latestCache = getCachedLibraries();
        if (active && (!latestCache || latestCache.length === 0)) {
          setError('Не удалось загрузить список библиотек. Попробуйте обновить страницу.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadLibraries();
    return () => {
      active = false;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="library-drawer-layer" key="library-drawer-layer">
          <motion.div
            className="library-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.aside
            ref={drawerRef}
            className="library-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="library-drawer-title"
            tabIndex={-1}
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 36 }}
          >
            <div className="library-drawer-header">
              <h2 id="library-drawer-title">Библиотеки пользователей</h2>
              <button type="button" className="library-drawer-close" onClick={onClose} aria-label="Закрыть">×</button>
            </div>
            <div className="library-drawer-list">
              {loading && <p className="library-drawer-message">Загружаю список…</p>}
              {!loading && error && <p className="library-drawer-message" role="status">{error}</p>}
              {!loading && !error && libraries.length === 0 && <p className="library-drawer-message">Пока нет публичных библиотек.</p>}
              {!loading && !error && libraries.map(item => {
                const userTitle = getUserLibraryTitle(item.game_count);
                const isSelf = Boolean(currentUserId && item.profile_id === currentUserId);
                const profileHref = `./?profile=${encodeURIComponent(item.username)}`;
                return (
                  <a
                    className={`library-person ${isSelf ? 'is-self' : ''}`}
                    key={item.profile_id}
                    href={profileHref}
                    onClick={(event) => {
                      if (!onSelectProfile) return;
                      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                        return;
                      }
                      event.preventDefault();
                      onSelectProfile(item.username);
                    }}
                    aria-label={`Открыть библиотеку ${item.display_name || item.username} (${userTitle.label}), ${formatGameCount(item.game_count)}`}
                  >
                    <span className="library-person-avatar">
                      {item.avatarUrl
                        ? <img src={item.avatarUrl} alt="" width="36" height="36" loading="lazy" decoding="async" />
                        : <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.7-3.4 3.3-5.2 7-5.2s6.3 1.8 7 5.2" /></svg>}
                    </span>
                    <span className="library-person-name">
                      <strong>
                        {item.display_name || item.username}
                        {isSelf && <span className="library-person-self-badge">вы</span>}
                      </strong>
                      <small>@{item.username}</small>
                      <span className={`library-person-title tier-${userTitle.tier}`}>[{userTitle.label}]</span>
                    </span>
                    <span className="library-person-count">{formatGameCount(item.game_count)}</span>
                  </a>
                );
              })}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
