import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { siteSupabase } from '../lib/supabase.js';
import { formatUserError } from '../lib/format.js';
import { useFocusTrap, useScrollLock } from '../lib/ui-a11y.jsx';

const COMMENT_DATE_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
});

const CommentBody = ({ text, candidates, onOpenGame }) => {
  const source = String(text || '');
  if (!source || !candidates?.length || !onOpenGame) return source;
  const lowerSource = source.toLocaleLowerCase();
  const parts = [];
  let cursor = 0;
  let mentionKey = 0;

  while (cursor < source.length) {
    let match = null;
    candidates.forEach(candidate => {
      let searchFrom = cursor;
      while (searchFrom < source.length) {
        const index = lowerSource.indexOf(candidate.lowerToken, searchFrom);
        if (index < 0) break;
        const previous = index > 0 ? source[index - 1] : '';
        const next = source[index + candidate.token.length] || '';
        const isWord = value => /[A-Za-zА-Яа-яЁё0-9_]/.test(value);
        if (!isWord(previous) && !isWord(next)) {
          if (!match || index < match.index || (index === match.index && candidate.token.length > match.candidate.token.length)) {
            match = { index, candidate };
          }
          break;
        }
        searchFrom = index + 1;
      }
    });

    if (!match) {
      parts.push(source.slice(cursor));
      break;
    }
    if (match.index > cursor) parts.push(source.slice(cursor, match.index));
    parts.push(
      <button
        type="button"
        className="profile-comment-game-link"
        key={`comment-game-${mentionKey++}`}
        onClick={() => onOpenGame(match.candidate.game)}
        title={`Открыть игру «${match.candidate.game.title}»`}
      >
        {source.slice(match.index, match.index + match.candidate.token.length)}
      </button>
    );
    cursor = match.index + match.candidate.token.length;
  }

  return parts;
};

export const CommentsDrawer = ({ isOpen, onClose, profile, currentUser, games, onOpenGame, onRequestAuth }) => {
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState('');
  const [isModerator, setIsModerator] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const drawerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const mentionCandidates = useMemo(() => (games || [])
    .map(game => ({
      game,
      token: `@${String(game.title || '').trim()}`
    }))
    .filter(item => item.token.length > 1)
    .sort((a, b) => b.token.length - a.token.length)
    .map(item => ({ ...item, lowerToken: item.token.toLocaleLowerCase() })), [games]);

  useScrollLock(isOpen);
  useFocusTrap(drawerRef, isOpen);

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    const handleKeyDown = event => { if (event.key === 'Escape') onCloseRef.current?.(); };
    window.addEventListener('keydown', handleKeyDown);

    const loadComments = async () => {
      setLoading(true);
      setMessage('');
      setMessageError(false);
      setIsModerator(false);
      try {
        if (!siteSupabase) throw new Error('Сервис временно недоступен.');
        if (!profile?.id) {
          if (active) setComments([]);
          return;
        }

        const [{ data: rows, error: commentsError }, moderatorResult] = await Promise.all([
          siteSupabase.from('profile_comments')
            .select('id, profile_id, author_id, body, created_at')
            .eq('profile_id', profile.id)
            .order('created_at', { ascending: false }),
          currentUser
            ? siteSupabase.from('profiles').select('is_moderator').eq('id', currentUser.id).maybeSingle()
            : Promise.resolve({ data: null })
        ]);
        if (commentsError) throw commentsError;

        const authorIds = [...new Set((rows || []).map(item => item.author_id).filter(Boolean))];
        let authorById = new Map();
        if (authorIds.length) {
          const { data: authors, error: authorsError } = await siteSupabase.from('profiles')
            .select('id, username, display_name')
            .in('id', authorIds);
          if (authorsError) console.warn('Не удалось загрузить имена авторов комментариев:', authorsError);
          authorById = new Map((authors || []).map(author => [author.id, author]));
        }

        if (active) {
          setComments((rows || []).map(item => ({
            ...item,
            author: authorById.get(item.author_id) || null
          })));
          setIsModerator(Boolean(moderatorResult?.data?.is_moderator));
        }
      } catch (loadError) {
        console.error('Load profile comments error:', loadError);
        if (active) {
          setComments([]);
          setMessage('Не удалось загрузить комментарии. Попробуйте позже.');
          setMessageError(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadComments();
    return () => {
      active = false;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, profile?.id, currentUser?.id, refreshKey]);

  const submitComment = async event => {
    event.preventDefault();
    const body = commentBody.trim();
    if (!body || !currentUser || !profile?.id || saving) return;
    setSaving(true);
    setMessage('');
    setMessageError(false);
    try {
      const { error } = await siteSupabase.from('profile_comments').insert({
        profile_id: profile.id,
        author_id: currentUser.id,
        body
      });
      if (error) throw error;
      setCommentBody('');
      setRefreshKey(value => value + 1);
    } catch (saveError) {
      console.error('Save profile comment error:', saveError);
      setMessage(formatUserError(saveError, 'Не удалось отправить комментарий.'));
      setMessageError(true);
    } finally {
      setSaving(false);
    }
  };

  const deleteComment = async comment => {
    if (!currentUser || (!isModerator && comment.author_id !== currentUser.id && profile?.id !== currentUser.id) || actionId) return;
    setActionId(comment.id);
    setMessage('');
    setMessageError(false);
    try {
      const { error } = await siteSupabase.from('profile_comments').delete().eq('id', comment.id);
      if (error) throw error;
      setRefreshKey(value => value + 1);
    } catch (deleteError) {
      console.error('Delete profile comment error:', deleteError);
      setMessage(formatUserError(deleteError, 'Не удалось удалить комментарий.'));
      setMessageError(true);
    } finally {
      setActionId('');
    }
  };

  const profileLabel = profile
    ? `${profile.display_name || profile.username || 'Профиль'}${profile.username ? ` · @${profile.username}` : ''}`
    : 'Профиль не выбран';

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="library-drawer-layer" key="comments-drawer-layer">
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
            className="comments-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="comments-drawer-title"
            tabIndex={-1}
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 36 }}
          >
            <div className="comments-drawer-header">
              <div className="comments-drawer-heading">
                <h2 id="comments-drawer-title">Комментарии</h2>
                <p className="comments-drawer-profile">{profileLabel}</p>
              </div>
              <button type="button" className="comments-drawer-close" onClick={onClose} aria-label="Закрыть">×</button>
            </div>

            <div className="comments-drawer-content">
              {!profile && <p className="comments-form-message">Откройте профиль, чтобы посмотреть его комментарии.</p>}
              {profile && <>
                <div className="comments-list" aria-live="polite">
                  {loading && <p className="comments-form-message">Загружаю комментарии…</p>}
                  {!loading && !comments.length && <p className="comments-form-message">Комментариев пока нет.</p>}
                  {!loading && comments.map(comment => {
                    const canDelete = currentUser && (isModerator || comment.author_id === currentUser.id || profile?.id === currentUser.id);
                    const authorName = comment.author?.display_name || comment.author?.username || 'Пользователь';
                    const dateLabel = comment.created_at
                      ? COMMENT_DATE_FORMATTER.format(new Date(comment.created_at))
                      : '';
                    return (
                      <article className="profile-comment" key={comment.id}>
                        <div className="profile-comment-meta">
                          <span className="profile-comment-author">{authorName}</span>
                          <time className="profile-comment-date" dateTime={comment.created_at}>{dateLabel}</time>
                        </div>
                        <p className="profile-comment-body"><CommentBody text={comment.body} candidates={mentionCandidates} onOpenGame={onOpenGame} /></p>
                        {canDelete && (
                          <button
                            type="button"
                            className="profile-comment-delete"
                            onClick={() => deleteComment(comment)}
                            disabled={actionId === comment.id}
                          >
                            {actionId === comment.id ? 'Удаляю…' : 'Удалить'}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>

                {message && <p className={`comments-form-message ${messageError ? 'error' : ''}`} role="status">{message}</p>}
                {currentUser ? (
                  <form className="comments-form" onSubmit={submitComment}>
                    <textarea
                      id="profile-comment-body"
                      name="commentBody"
                      value={commentBody}
                      maxLength={1000}
                      aria-label="Текст комментария"
                      placeholder="Оставьте комментарий…"
                      onChange={event => setCommentBody(event.target.value)}
                      disabled={saving}
                    />
                    <div className="comments-form-footer">
                      <span className="comments-form-limit">До 1000 символов</span>
                      <button type="submit" className="comments-form-submit" disabled={saving || !commentBody.trim()}>
                        {saving ? 'Отправляю…' : 'Оставить комментарий'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="comments-form">
                    <p className="comments-form-message">Войдите, чтобы оставить комментарий.</p>
                    <button type="button" className="comments-form-submit" onClick={onRequestAuth}>Войти</button>
                  </div>
                )}
              </>}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
