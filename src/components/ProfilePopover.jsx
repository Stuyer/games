import React, { useEffect, useRef, useState } from 'react';
import { ASCENDING_LIBRARY_TITLES } from '../lib/constants.js';
import {
  clearLocalAuthState,
  getCachedProfile,
  setCachedProfile,
  siteSupabase
} from '../lib/supabase.js';
import { removeCoverBlobFromDB } from '../lib/cover-cache.js';
import { EvaluationSystemModal } from '../lib/evaluation-system.jsx';
import {
  formatGameCount,
  formatRankRange,
  formatRegistrationDate,
  formatUserError,
  getUserLibraryTitleProgress
} from '../lib/format.js';
import { useConfirmDialog, useFocusTrap } from '../lib/ui-a11y.jsx';

const prepareAvatarImage = async (file) => {
  if (!file || !file.type.startsWith('image/')) throw new Error('Выберите файл изображения.');
  const bitmap = await createImageBitmap(file);
  const maxSide = 512;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Браузер не смог обработать изображение.');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  for (let quality = 0.88; quality >= 0.4; quality -= 0.08) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
    if (blob && blob.type === 'image/webp' && blob.size <= 400 * 1024) return blob;
  }
  throw new Error('Не удалось сжать изображение до 400 КБ. Выберите картинку попроще.');
};

export const ProfilePopover = ({
  isOpen,
  onClose,
  user,
  ownGameCount = null,
  onAvatarChange,
  onModerationCountChange,
  onOpenPasswordReset,
  onGameDeleted
}) => {
  const [profile, setProfile] = useState(() => (user ? getCachedProfile(user.id) : null));
  const [moderationCount, setModerationCount] = useState(() => {
    const cached = user ? getCachedProfile(user.id) : null;
    return cached?.moderationCount || 0;
  });
  const [gameCount, setGameCount] = useState(() => {
    if (typeof ownGameCount === 'number') return ownGameCount;
    const cached = user ? getCachedProfile(user.id) : null;
    return typeof cached?.gameCount === 'number' ? cached.gameCount : null;
  });
  const [rankLadderOpen, setRankLadderOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState(false);
  const [deleteTitle, setDeleteTitle] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [evaluationModalOpen, setEvaluationModalOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(() => {
    const cached = user ? getCachedProfile(user.id) : null;
    return cached?.display_name || '';
  });
  const [nameSaving, setNameSaving] = useState(false);
  const renderVersionRef = useRef(0);
  const avatarInputRef = useRef(null);
  const nameInputRef = useRef(null);
  const nameFocusTimerRef = useRef(null);
  const popoverRef = useRef(null);
  const { confirm, confirmModal, isConfirmOpen } = useConfirmDialog();

  useFocusTrap(popoverRef, isOpen && !evaluationModalOpen && !isConfirmOpen);

  useEffect(() => () => {
    if (nameFocusTimerRef.current) clearTimeout(nameFocusTimerRef.current);
  }, []);

  useEffect(() => {
    if (typeof ownGameCount === 'number') {
      setGameCount(ownGameCount);
    }
  }, [ownGameCount]);

  useEffect(() => {
    if (!isOpen || !user) {
      setIsEditingName(false);
      setRankLadderOpen(false);
      return;
    }
    setIsEditingName(false);
    const cached = getCachedProfile(user.id);
    if (cached) {
      setProfile(cached);
      setNameInput(cached.display_name || '');
      if (cached.avatarUrl) onAvatarChange(cached.avatarUrl);
      if (typeof cached.moderationCount === 'number') setModerationCount(cached.moderationCount);
      if (typeof ownGameCount !== 'number' && typeof cached.gameCount === 'number') {
        setGameCount(cached.gameCount);
      }
    }
    const version = Date.now();
    renderVersionRef.current = version;
    loadProfile(version);
  }, [isOpen, user]);

  const loadProfile = async (version) => {
    if (!siteSupabase) {
      setMessage('Сервис временно недоступен.');
      setMessageError(true);
      return;
    }

    try {
      const { data: profileData, error: profileError } = await siteSupabase
        .from('profiles')
        .select('username, display_name, is_moderator, created_at, avatar_path')
        .eq('id', user.id)
        .single();

      if (version !== renderVersionRef.current) return;

      if (profileError) {
        console.error('Profile error:', profileError);
        setMessage('Не удалось загрузить профиль.');
        setMessageError(true);
        return;
      }

      profileData.avatar_path = profileData?.avatar_path || null;

      let avatarUrl = '';
      if (profileData.avatar_path) {
        const { data: signed } = await siteSupabase.storage.from('profile-avatars')
          .createSignedUrl(profileData.avatar_path, 604800);
        avatarUrl = signed?.signedUrl || '';
      }
      if (version !== renderVersionRef.current) return;
      const createdAt = profileData?.created_at || user?.created_at || null;
      let resolvedGameCount = typeof ownGameCount === 'number' ? ownGameCount : null;
      if (resolvedGameCount === null) {
        try {
          const { count, error: countError } = await siteSupabase
            .from('games')
            .select('id', { count: 'exact', head: true })
            .eq('owner_id', user.id);
          if (!countError && typeof count === 'number') {
            resolvedGameCount = count;
          }
        } catch (_) { }
      }
      if (version !== renderVersionRef.current) return;
      if (typeof resolvedGameCount === 'number') setGameCount(resolvedGameCount);

      const updatedProfile = {
        ...profileData,
        avatarUrl,
        created_at: createdAt,
        ...(typeof resolvedGameCount === 'number' ? { gameCount: resolvedGameCount } : {})
      };
      setCachedProfile(user.id, updatedProfile);
      setProfile(updatedProfile);
      onAvatarChange(avatarUrl);

      (async () => {
        try {
          const { data: fileList } = await siteSupabase.storage.from('profile-avatars').list(user.id);
          if (fileList && fileList.length > 1) {
            const activeName = profileData.avatar_path ? profileData.avatar_path.split('/').pop() : '';
            const orphans = fileList
              .filter(f => f.name && f.name !== activeName && !f.name.startsWith('.'))
              .map(f => `${user.id}/${f.name}`);
            if (orphans.length > 0) {
              await siteSupabase.storage.from('profile-avatars').remove(orphans);
            }
          }
        } catch (_) { }
      })();

      if (profileData.is_moderator) {
        await loadModerationCount(version);
      }
    } catch (err) {
      console.error('Load profile error:', err);
      setMessage('Ошибка загрузки профиля.');
      setMessageError(true);
    }
  };

  const loadModerationCount = async (version) => {
    try {
      const { count, error } = await siteSupabase
        .from('game_submissions')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');

      if (version !== renderVersionRef.current) return;
      if (error) throw error;
      const total = count || 0;
      setModerationCount(total);
      if (onModerationCountChange) onModerationCountChange(total);
      const cur = getCachedProfile(user.id) || {};
      setCachedProfile(user.id, { ...cur, moderationCount: total });
    } catch (err) {
      console.error('Load moderation count error:', err);
    }
  };

  const handleDeleteGame = async (e) => {
    e.preventDefault();
    const title = deleteTitle.trim();
    if (!title) return;
    const confirmed = await confirm({
      title: 'Удалить игру?',
      message: 'Карточка игры будет удалена без возможности восстановления. Продолжить?',
      confirmLabel: 'Удалить',
      danger: true
    });
    if (!confirmed) return;

    setDeleteLoading(true);
    try {
      const { data: imagePath, error } = await siteSupabase.rpc('delete_catalog_game', {
        p_title: title,
        p_confirmation: title
      });
      if (error) throw error;

      if (imagePath) {
        await siteSupabase.storage.from('game-covers').remove([imagePath]);
        removeCoverBlobFromDB(imagePath);
        setMessage('Карточка и обложка удалены безвозвратно.');
      } else {
        setMessage('Карточка удалена. Обложка сохранена, так как используется другой карточкой.');
      }
      setMessageError(false);
      setDeleteTitle('');
      setGameCount(prev => {
        const nextCount = typeof prev === 'number' ? Math.max(0, prev - 1) : prev;
        if (user?.id && typeof nextCount === 'number') {
          const cur = getCachedProfile(user.id) || {};
          setCachedProfile(user.id, { ...cur, gameCount: nextCount });
        }
        return nextCount;
      });
      if (onGameDeleted) onGameDeleted(title);
    } catch (error) {
      setMessage(formatUserError(error, 'Ошибка удаления.'));
      setMessageError(true);
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleSignOut = async () => {
    const { error } = siteSupabase ? await siteSupabase.auth.signOut({ scope: 'local' }) : { error: null };
    if (error) {
      setMessage(formatUserError(error, 'Не удалось выйти из аккаунта.'));
      setMessageError(true);
    } else {
      clearLocalAuthState();
      window.location.href = './';
    }
  };

  const handleResetAuth = () => {
    clearLocalAuthState();
    window.location.href = './';
  };

  const handleAvatarUpload = async (event) => {
    const input = event.currentTarget;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file || !user) return;

    setAvatarLoading(true);
    setMessage('');
    let uploadedPath = '';
    try {
      const image = await prepareAvatarImage(file);
      const nextPath = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.webp`;
      const { error: uploadError } = await siteSupabase.storage.from('profile-avatars').upload(nextPath, image, {
        contentType: 'image/webp',
        cacheControl: '3600',
        upsert: false
      });
      if (uploadError) throw uploadError;
      uploadedPath = nextPath;

      const oldPath = profile?.avatar_path;
      const { error: updateError } = await siteSupabase.from('profiles')
        .update({ avatar_path: nextPath }).eq('id', user.id).select('id').single();
      if (updateError) throw updateError;

      const { data: signed, error: signedError } = await siteSupabase.storage.from('profile-avatars')
        .createSignedUrl(nextPath, 604800);
      if (signedError) throw signedError;

      const avatarUrl = signed?.signedUrl || '';
      setProfile(current => {
        const next = current ? { ...current, avatar_path: nextPath, avatarUrl } : current;
        if (next) setCachedProfile(user.id, next);
        return next;
      });
      onAvatarChange(avatarUrl);
      setMessage('Фото профиля обновлено.');
      setMessageError(false);

      try {
        if (oldPath && oldPath !== nextPath) {
          const { error: oldRemoveError } = await siteSupabase.storage.from('profile-avatars').remove([oldPath]);
          if (oldRemoveError) console.warn('Ошибка удаления oldPath:', oldRemoveError);
        }
        const { data: fileList } = await siteSupabase.storage.from('profile-avatars').list(user.id);
        if (fileList && fileList.length > 0) {
          const currentFileName = nextPath.split('/').pop();
          const staleFiles = fileList
            .filter(item => item.name && item.name !== currentFileName && !item.name.startsWith('.'))
            .map(item => `${user.id}/${item.name}`);
          if (staleFiles.length > 0) {
            const { error: removeError } = await siteSupabase.storage.from('profile-avatars').remove(staleFiles);
            if (removeError) console.warn('Ошибка удаления старых аватаров из списка:', removeError);
          }
        }
      } catch (cleanErr) {
        console.warn('Ошибка очистки старых аватаров:', cleanErr);
      }
    } catch (error) {
      if (uploadedPath) await siteSupabase.storage.from('profile-avatars').remove([uploadedPath]).catch(() => { });
      setMessage(formatUserError(error, 'Не удалось загрузить фото профиля.'));
      setMessageError(true);
    } finally {
      setAvatarLoading(false);
    }
  };

  const handleStartEditName = () => {
    setNameInput(profile?.display_name || '');
    setIsEditingName(true);
    setMessage('');
    if (nameFocusTimerRef.current) clearTimeout(nameFocusTimerRef.current);
    nameFocusTimerRef.current = setTimeout(() => {
      nameFocusTimerRef.current = null;
      nameInputRef.current?.focus();
    }, 50);
  };

  const handleCancelEditName = () => {
    setIsEditingName(false);
    setNameInput(profile?.display_name || '');
  };

  const handleSaveName = async (e) => {
    if (e) e.preventDefault();
    const trimmed = (nameInput || '').trim();
    if (!trimmed) {
      setMessage('Имя не может быть пустым.');
      setMessageError(true);
      return;
    }
    if (trimmed.length > 48) {
      setMessage('Имя не должно превышать 48 символов.');
      setMessageError(true);
      return;
    }
    if (trimmed === profile?.display_name) {
      setIsEditingName(false);
      return;
    }

    setNameSaving(true);
    setMessage('');
    try {
      const { error: updateError } = await siteSupabase
        .from('profiles')
        .update({ display_name: trimmed })
        .eq('id', user.id);

      if (updateError) {
        console.error('Update display_name error:', updateError);
        setMessage('Не удалось обновить имя.');
        setMessageError(true);
        return;
      }

      setProfile(prev => {
        const next = prev ? { ...prev, display_name: trimmed } : prev;
        if (next) setCachedProfile(user.id, next);
        return next;
      });
      setIsEditingName(false);
      setMessage('Имя успешно обновлено.');
      setMessageError(false);
    } catch (err) {
      console.error('Save name error:', err);
      setMessage('Ошибка при сохранении имени.');
      setMessageError(true);
    } finally {
      setNameSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      ref={popoverRef}
      className="profile-popover"
      role="dialog"
      aria-modal="true"
      aria-label="Профиль"
      tabIndex={-1}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="profile-header">
        <button
          type="button"
          className="profile-avatar-preview"
          title={avatarLoading ? 'Обработка фото…' : 'Нажмите, чтобы добавить или заменить фото'}
          aria-label={avatarLoading ? 'Фото профиля обрабатывается' : 'Добавить или заменить фото профиля'}
          disabled={avatarLoading}
          onClick={() => avatarInputRef.current?.click()}
        >
          {profile?.avatarUrl
            ? <img src={profile.avatarUrl} alt="" width="48" height="48" decoding="async" />
            : <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.7-3.4 3.3-5.2 7-5.2s6.3 1.8 7 5.2" /></svg>}
          <span className="profile-avatar-edit-icon" aria-hidden="true">✎</span>
        </button>
        <input
          id="profile-avatar-upload"
          name="avatarFile"
          ref={avatarInputRef}
          className="profile-avatar-file"
          type="file"
          accept="image/*"
          disabled={avatarLoading}
          onChange={handleAvatarUpload}
        />
        <div className="profile-info">
          {isEditingName ? (
            <form className="profile-name-edit-form" onSubmit={handleSaveName}>
              <input
                id="profile-display-name-input"
                name="displayName"
                ref={nameInputRef}
                type="text"
                className="profile-name-input"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleCancelEditName();
                  }
                }}
                maxLength={48}
                placeholder="Имя профиля"
                disabled={nameSaving}
                aria-label="Имя профиля"
              />
              <button type="submit" className="profile-name-save-btn" disabled={nameSaving || !nameInput.trim()} title="Сохранить" aria-label="Сохранить">✓</button>
              <button type="button" className="profile-name-cancel-btn" disabled={nameSaving} onClick={handleCancelEditName} title="Отмена" aria-label="Отмена">✕</button>
            </form>
          ) : (
            <div className="profile-name-row">
              <h2>{profile?.display_name || 'Загрузка...'}</h2>
              {profile && (
                <button
                  type="button"
                  className="profile-name-edit-btn"
                  title="Изменить имя"
                  aria-label="Изменить имя профиля"
                  onClick={handleStartEditName}
                >
                  ✎
                </button>
              )}
            </div>
          )}
          <p>@{profile?.username || '...'}</p>
          <p>Почта: {user?.email || 'не указана'}</p>
          {Boolean(profile?.created_at || user?.created_at) && (
            <p>Собирает с {formatRegistrationDate(profile?.created_at || user?.created_at)}</p>
          )}
        </div>
        <button type="button" className="profile-close" onClick={onClose} aria-label="Закрыть">×</button>
      </div>

      {profile && (
        <>
          {typeof gameCount === 'number' && (() => {
            const rank = getUserLibraryTitleProgress(gameCount);
            return (
              <div className={`profile-section profile-rank-card tier-${rank.current.tier}`}>
                <button
                  type="button"
                  className="profile-rank-toggle"
                  onClick={() => setRankLadderOpen(prev => !prev)}
                  aria-expanded={rankLadderOpen}
                  title="Показать шкалу рангов"
                >
                  <div className="profile-rank-top">
                    <span className={`library-person-title tier-${rank.current.tier}`}>
                      {rank.current.label}
                    </span>
                    <span className="profile-rank-count">
                      {formatGameCount(rank.count)}
                      <span className="profile-rank-chevron" aria-hidden="true">{rankLadderOpen ? '▴' : '▾'}</span>
                    </span>
                  </div>
                  <div className="profile-rank-bar" aria-hidden="true">
                    <div className="profile-rank-bar-fill" style={{ width: `${rank.percent}%` }} />
                  </div>
                  <div className="profile-rank-caption">
                    {rank.next
                      ? `Ещё ${formatGameCount(rank.remaining)} до «${rank.next.label}»`
                      : 'Максимальный ранг достигнут'}
                  </div>
                </button>

                {rankLadderOpen && (
                  <div className="profile-rank-ladder" role="region" aria-label="Шкала рангов">
                    {ASCENDING_LIBRARY_TITLES.map((item, idx) => {
                      const isCurrent = item.tier === rank.current.tier;
                      const isUnlocked = rank.count >= item.min;
                      return (
                        <div
                          key={item.tier}
                          className={`profile-rank-step ${isCurrent ? 'is-current' : ''} ${isUnlocked ? 'is-unlocked' : ''}`}
                        >
                          <span className={`library-person-title tier-${item.tier}`}>{item.label}</span>
                          <span className="profile-rank-step-range">{formatRankRange(idx)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="profile-section profile-evaluation-section">
            <button
              type="button"
              className="profile-moderation-link profile-evaluation-link"
              onClick={() => setEvaluationModalOpen(true)}
            >
              Система оценивания
            </button>
          </div>

          {profile.is_moderator ? (
            <div className="profile-section">
              <button
                type="button"
                className="profile-moderation-link"
                style={{ marginBottom: '0.625rem', marginTop: '0' }}
                onClick={() => { window.location.href = './moderation'; }}
              >
                Открыть список заявок
              </button>
              <h3>Модерация заявок</h3>
              <p style={{ margin: '0 0 10px', fontSize: '0.82rem', opacity: 0.68 }}>
                Ожидающих заявок: {moderationCount}
              </p>
            </div>
          ) : (
            <div className="profile-section">
              <a className="profile-moderation-link" href="./submissions">Мои заявки</a>
            </div>
          )}

          <div className="delete-game-section">
            <h3>Удаление своей игры</h3>
            <form className="delete-game-form" onSubmit={handleDeleteGame}>
              <input
                id="profile-delete-game-input"
                name="deleteTitle"
                type="text"
                placeholder="Название игры"
                aria-label="Название игры для удаления"
                value={deleteTitle}
                onChange={(e) => setDeleteTitle(e.target.value)}
                maxLength={120}
                autoComplete="off"
              />
              <button type="submit" disabled={deleteLoading || !deleteTitle.trim()}>
                {deleteLoading ? 'Удаление...' : 'Удалить'}
              </button>
            </form>
          </div>

          <div className="profile-actions">
            {onOpenPasswordReset && (
              <button
                type="button"
                className="profile-change-pwd-btn"
                onClick={() => {
                  onClose();
                  onOpenPasswordReset();
                }}
              >
                Сменить пароль
              </button>
            )}
            <button type="button" onClick={handleSignOut}>Выйти</button>
          </div>

          {message && (
            <div className={`profile-message ${messageError ? 'error' : ''}`}>
              {message}
            </div>
          )}
        </>
      )}

      {!profile && (
        <>
          <div className="profile-message error">
            {message || 'Профиль не найден. Можно выйти из аккаунта или сбросить локальную сессию.'}
          </div>
          <div className="profile-actions">
            <button type="button" onClick={handleSignOut}>Выйти</button>
            <button type="button" className="secondary" onClick={handleResetAuth}>Сбросить сессию</button>
          </div>
        </>
      )}

      <EvaluationSystemModal
        isOpen={evaluationModalOpen}
        onClose={() => setEvaluationModalOpen(false)}
        user={user}
      />
      {confirmModal}
    </div>
  );
};
