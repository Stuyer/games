import React, { useEffect, useRef, useState } from 'react';
import { siteSupabase } from '../lib/supabase.js';
import { formatUserError } from '../lib/format.js';
import { useFocusTrap, useScrollLock } from '../lib/ui-a11y.jsx';

export const AuthModal = ({ isOpen, initialTab = 'signin', onClose, onSuccess }) => {
  useScrollLock(isOpen);
  const [tab, setTab] = useState(initialTab);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState(false);
  const dialogRef = useRef(null);
  const resetTimerRef = useRef(null);

  useFocusTrap(dialogRef, isOpen);

  useEffect(() => () => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
  }, []);

  const handleClose = () => {
    try { sessionStorage.removeItem('site_password_recovery'); } catch (_) { }
    onClose();
  };

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setNewPassword('');
      setConfirmPassword('');
      try {
        const bannerMsg = sessionStorage.getItem('site_auth_banner_message');
        if (bannerMsg) {
          setMessage(bannerMsg);
          setMessageError(true);
          sessionStorage.removeItem('site_auth_banner_message');
          return;
        }
      } catch (_) { }
      setMessage('');
      setMessageError(false);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const normalizeAuthError = (error) => {
    const text = (error && error.message) || '';
    if (/username|profiles_username_format|duplicate key/i.test(text)) {
      return 'Этот логин уже занят или имеет неверный формат.';
    }
    if (/user not found/i.test(text)) {
      return 'Пользователь с такой почтой не найден.';
    }
    if (/same as the old password|different from the old/i.test(text)) {
      return 'Новый пароль должен отличаться от старого.';
    }
    return formatUserError(error, 'Не удалось выполнить запрос. Попробуйте позже.');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage('');
    setMessageError(false);
    if (!siteSupabase) {
      setMessage('Сервис временно недоступен.');
      setMessageError(true);
      return;
    }

    if (tab === 'recovery') {
      const cleanEmail = email.trim();
      if (!cleanEmail) {
        setMessage('Введите адрес электронной почты.');
        setMessageError(true);
        return;
      }
      setBusy(true);
      try {
        const redirectTo = window.location.origin + '/';
        const { error } = await siteSupabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
        if (error) throw error;
        setMessage('Ссылка для сброса пароля отправлена на почту. Проверьте ваш ящик (включая папку «Спам»).');
        setMessageError(false);
      } catch (err) {
        console.error('Password reset error:', err);
        setMessage(normalizeAuthError(err));
        setMessageError(true);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (tab === 'reset-password') {
      if (!newPassword || newPassword.length < 8) {
        setMessage('Пароль должен содержать минимум 8 символов.');
        setMessageError(true);
        return;
      }
      if (newPassword !== confirmPassword) {
        setMessage('Пароли не совпадают.');
        setMessageError(true);
        return;
      }
      setBusy(true);
      try {
        const { data, error } = await siteSupabase.auth.updateUser({ password: newPassword });
        if (error) throw error;
        try { sessionStorage.removeItem('site_password_recovery'); } catch (_) { }
        setMessage('Пароль успешно обновлён!');
        setMessageError(false);
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
        resetTimerRef.current = setTimeout(() => {
          resetTimerRef.current = null;
          handleClose();
          if (onSuccess) onSuccess(data?.user);
        }, 1400);
      } catch (err) {
        console.error('Password update error:', err);
        setMessage(normalizeAuthError(err));
        setMessageError(true);
      } finally {
        setBusy(false);
      }
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setMessage('Заполните все обязательные поля.');
      setMessageError(true);
      return;
    }

    setBusy(true);
    try {
      if (tab === 'signup') {
        const cleanUsername = username.trim().toLowerCase();
        const cleanDisplayName = displayName.trim() || cleanUsername;
        if (!cleanUsername || !/^[A-Za-z0-9_]{3,24}$/.test(cleanUsername)) {
          setMessage('Логин: 3–24 символа (латиница, цифры, _).');
          setMessageError(true);
          setBusy(false);
          return;
        }
        if (password.length < 8) {
          setMessage('Пароль должен быть не менее 8 символов.');
          setMessageError(true);
          setBusy(false);
          return;
        }

        const { data, error } = await siteSupabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              username: cleanUsername,
              display_name: cleanDisplayName
            }
          }
        });
        if (error) throw error;

        if (!data.session) {
          setMessage('Письмо с подтверждением отправлено на почту. После подтверждения войдите.');
          setMessageError(false);
          setTab('signin');
        } else {
          handleClose();
          if (onSuccess) onSuccess(data.user);
        }
      } else {
        const { data, error } = await siteSupabase.auth.signInWithPassword({
          email: cleanEmail,
          password
        });
        if (error) throw error;
        handleClose();
        if (onSuccess) onSuccess(data.user);
      }
    } catch (err) {
      console.error('Auth error:', err);
      setMessage(normalizeAuthError(err));
      setMessageError(true);
    } finally {
      setBusy(false);
    }
  };

  if (!isOpen) return null;

  return (
    <>
      <div className="auth-modal-backdrop" onClick={handleClose} aria-hidden="true" />
      <div ref={dialogRef} className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" tabIndex={-1}>
        <div className="auth-modal-top">
          {tab === 'recovery' ? (
            <>
              <button
                type="button"
                className="auth-back-btn"
                onClick={() => { setTab('signin'); setMessage(''); setMessageError(false); }}
                title="Назад ко входу"
              >
                ← Войти
              </button>
              <h2 id="auth-modal-title" className="auth-modal-title">Сброс пароля</h2>
            </>
          ) : tab === 'reset-password' ? (
            <h2 id="auth-modal-title" className="auth-modal-title">Новый пароль</h2>
          ) : (
            <div className="auth-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'signin'}
                className={`auth-tab-btn ${tab === 'signin' ? 'active' : ''}`}
                onClick={() => { setTab('signin'); setMessage(''); }}
              >
                Войти
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'signup'}
                className={`auth-tab-btn ${tab === 'signup' ? 'active' : ''}`}
                onClick={() => { setTab('signup'); setMessage(''); }}
              >
                Регистрация
              </button>
            </div>
          )}
          <button type="button" className="auth-close-btn" onClick={handleClose} aria-label="Закрыть">×</button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          {tab === 'recovery' && (
            <>
              <p className="auth-instructions">
                Введите почту, привязанную к аккаунту. Мы отправим ссылку для восстановления пароля.
              </p>
              <div className="auth-field">
                <label htmlFor="auth-email">Электронная почта *</label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  required
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  disabled={busy}
                  autoFocus
                />
              </div>
            </>
          )}

          {tab === 'reset-password' && (
            <>
              <p className="auth-instructions">
                Придумайте новый надёжный пароль для вашего аккаунта (не менее 8 символов).
              </p>
              <div className="auth-field">
                <label htmlFor="auth-new-password">Новый пароль *</label>
                <input
                  id="auth-new-password"
                  name="newPassword"
                  type="password"
                  required
                  minLength={8}
                  placeholder="Минимум 8 символов"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  disabled={busy}
                  autoFocus
                />
              </div>
              <div className="auth-field">
                <label htmlFor="auth-confirm-password">Повторите новый пароль *</label>
                <input
                  id="auth-confirm-password"
                  name="confirmPassword"
                  type="password"
                  required
                  minLength={8}
                  placeholder="Повторите новый пароль"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  disabled={busy}
                />
              </div>
            </>
          )}

          {tab === 'signup' && (
            <>
              <div className="auth-field">
                <label htmlFor="auth-username">Логин *</label>
                <input
                  id="auth-username"
                  name="username"
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  pattern="[A-Za-z0-9_]+"
                  placeholder="Только латиница, цифры и _"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  disabled={busy}
                />
                <small>Будет ссылкой на вашу публичную библиотеку</small>
              </div>
              <div className="auth-field">
                <label htmlFor="auth-display-name">Имя профиля</label>
                <input
                  id="auth-display-name"
                  name="displayName"
                  type="text"
                  maxLength={48}
                  placeholder="Как вас показывать в профиле"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  autoComplete="nickname"
                  disabled={busy}
                />
              </div>
            </>
          )}

          {(tab === 'signin' || tab === 'signup') && (
            <div className="auth-field">
              <label htmlFor="auth-email">Электронная почта *</label>
              <input
                id="auth-email"
                name="email"
                type="email"
                required
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                disabled={busy}
              />
            </div>
          )}

          {(tab === 'signin' || tab === 'signup') && (
            <div className="auth-field">
              <div className="auth-field-label-row">
                <label htmlFor="auth-password">Пароль *</label>
                {tab === 'signin' && (
                  <button
                    type="button"
                    className="auth-forgot-btn"
                    onClick={() => { setTab('recovery'); setMessage(''); setMessageError(false); }}
                  >
                    Забыли пароль?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                name="password"
                type="password"
                required
                minLength={8}
                placeholder={tab === 'signup' ? 'Минимум 8 символов' : 'Ваш пароль'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                disabled={busy}
              />
            </div>
          )}

          {message && (
            <div className={`auth-message ${messageError ? 'error' : ''}`} role="status">
              {message}
            </div>
          )}

          <button type="submit" className="auth-submit-btn" disabled={busy}>
            {busy
              ? 'Подождите…'
              : tab === 'signup'
                ? 'Создать аккаунт'
                : tab === 'recovery'
                  ? 'Отправить ссылку для сброса'
                  : tab === 'reset-password'
                    ? 'Сохранить новый пароль'
                    : 'Войти'}
          </button>

          {tab === 'recovery' && (
            <button
              type="button"
              className="auth-link-btn"
              onClick={() => { setTab('signin'); setMessage(''); setMessageError(false); }}
            >
              Вспомнили пароль? Войти
            </button>
          )}
        </form>
      </div>
    </>
  );
};
