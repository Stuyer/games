import React, { useEffect, useRef, useState } from 'react';
import { siteSupabase } from '../lib/supabase.js';
import {
  formatGameCount,
  formatUserError,
  getUserLibraryTitleProgress,
  normalizeCardDisplay
} from '../lib/format.js';
import { AddGameForm } from '../components/AddGameForm.jsx';
import { AuthModal } from '../components/AuthModal.jsx';

export const AddGamePage = ({ game = null, submission = null, reviews = {} }) => {
  const [isSignedIn, setIsSignedIn] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(() => {
    try { return sessionStorage.getItem('site_password_recovery') === '1'; } catch (_) { return false; }
  });
  const [authModalTab, setAuthModalTab] = useState(() => {
    try { return sessionStorage.getItem('site_password_recovery') === '1' ? 'reset-password' : 'signin'; } catch (_) { return 'signin'; }
  });
  const [resultMessage, setResultMessage] = useState('');
  const [submissionState, setSubmissionState] = useState(submission);
  const [submissionLoading, setSubmissionLoading] = useState(() => Boolean(
    submission || new URLSearchParams(window.location.search).get('submission')
  ));
  const [libraryCount, setLibraryCount] = useState(null);
  const redirectTimerRef = useRef(null);

  useEffect(() => () => {
    if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
  }, []);

  useEffect(() => {
    const submissionId = new URLSearchParams(window.location.search).get('submission');
    if (!submissionId || submission) return undefined;
    let active = true;
    (async () => {
      try {
        if (!siteSupabase) throw new Error('Сервис временно недоступен.');
        const { data: authData } = await siteSupabase.auth.getSession();
        const user = authData.session?.user;
        if (!user) throw new Error('Войдите в аккаунт, чтобы изменить заявку.');

        const submissionFields = 'id, user_id, game_id, catalog_id, title, developer, release_year, genres, image_path, ratings, review, playtime_hours, status, background_position_list_x, background_position_list_y, background_scale_list, background_position_grid_x, background_position_grid_y, background_scale_grid';
        const { data: row, error } = await siteSupabase.from('game_submissions')
          .select(submissionFields)
          .eq('id', submissionId)
          .eq('user_id', user.id)
          .maybeSingle();
        if (error) throw error;
        if (!row || (row.status !== 'pending' && row.status !== 'rejected')) {
          throw new Error('Изменять можно только заявки на проверке или отклонённые заявки.');
        }

        const signed = row.image_path
          ? await siteSupabase.storage.from('game-covers').createSignedUrls([row.image_path], 600)
          : { error: null, data: [] };
        if (!active) return;

        setSubmissionState({
          ...row,
          game: {
            id: row.id,
            catalogId: row.catalog_id || '',
            title: row.title,
            developer: row.developer,
            releaseYear: row.release_year ? String(row.release_year) : '',
            year: row.release_year ? String(row.release_year) : '',
            playtimeHours: row.playtime_hours == null ? '' : String(Math.round(Number(row.playtime_hours))),
            genres: row.genres || [],
            ratings: row.ratings || {},
            review: row.review || '',
            imagePath: row.image_path,
            image: signed.error ? '' : (signed.data?.[0]?.signedUrl || ''),
            cardDisplay: normalizeCardDisplay({
              list: { x: row.background_position_list_x, y: row.background_position_list_y, scale: row.background_scale_list },
              grid: { x: row.background_position_grid_x, y: row.background_position_grid_y, scale: row.background_scale_grid }
            })
          }
        });
      } catch (loadError) {
        if (active) setResultMessage(formatUserError(loadError, 'Не удалось загрузить заявку.'));
      } finally {
        if (active) setSubmissionLoading(false);
      }
    })();
    return () => { active = false; };
  }, [submission]);

  useEffect(() => {
    if (!siteSupabase) {
      setIsSignedIn(false);
      return undefined;
    }
    let active = true;
    siteSupabase.auth.getSession().then(({ data }) => {
      if (active) setIsSignedIn(Boolean(data.session?.user));
    }).catch(() => {
      if (active) setIsSignedIn(false);
    });
    const { data: { subscription } } = siteSupabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        try { sessionStorage.setItem('site_password_recovery', '1'); } catch (_) { }
        setAuthModalTab('reset-password');
        setAuthModalOpen(true);
      }
      if (active) setIsSignedIn(Boolean(session?.user));
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleComplete = result => {
    const message = result.isModerator
      ? (result.isEdit ? 'Изменения сохранены в каталоге.' : 'Игра добавлена в каталог.')
      : (result.isPendingEdit
        ? 'Изменения в заявке сохранены.'
        : result.isResubmission
          ? 'Изменённая заявка снова отправлена модератору.'
          : result.isEdit
            ? 'Заявка на изменение отправлена модератору.'
            : 'Заявка отправлена модератору на проверку.');
    setResultMessage(result.coverCleanupWarning ? `${message} Внимание: ${result.coverCleanupWarning}` : message);
    if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    redirectTimerRef.current = window.setTimeout(
      () => window.location.assign((result.isResubmission || result.isPendingEdit) ? './submissions' : './'),
      result.isModerator ? 1200 : 1800
    );
  };

  const activeSubmissionStatus = submissionState?.status || submission?.status;
  const isEditingSubmission = Boolean(submission || submissionState);
  const rankHint = !isEditingSubmission && !game && typeof libraryCount === 'number'
    ? getUserLibraryTitleProgress(libraryCount)
    : null;

  return (
    <main className="add-game-page">
      <div className="add-game-page-header">
        <a className="add-game-back-link" href={isEditingSubmission ? './submissions' : './'}>
          {isEditingSubmission ? '← Вернуться к заявкам' : '← Вернуться в каталог'}
        </a>
        <h1 id="add-game-title">{submissionState?.game || game ? 'Изменить игру' : 'Новая игра'}</h1>
      </div>
      <div className="add-game-page-auth-row">
        {isSignedIn === false ? (
          <>
            <span>Для отправки карточки войдите в аккаунт.</span>
            <button type="button" className="btn" onClick={() => { setAuthModalTab('signin'); setAuthModalOpen(true); }}>Войти</button>
          </>
        ) : (
          <div className="add-game-page-auth-text">
            <span>
              {isEditingSubmission
                ? (activeSubmissionStatus === 'pending'
                  ? 'Вы можете обновить заявку, пока она ещё не проверена модерацией.'
                  : 'После повторной отправки заявка снова попадёт на проверку.')
                : 'Карточка сохранится в вашей библиотеке после отправки.'}
            </span>
            {rankHint && (
              <span className="add-game-rank-hint">
                Ваш ранг: <strong className={`tier-${rankHint.current.tier}`}>{rankHint.current.label}</strong>
                {rankHint.next
                  ? ` · ещё ${formatGameCount(rankHint.remaining)} до «${rankHint.next.label}»`
                  : ' · максимальный ранг'}
              </span>
            )}
          </div>
        )}
      </div>
      {resultMessage && <p className="add-game-page-result add-game-status" role="status">{resultMessage}</p>}
      {submissionLoading ? <p className="add-game-status" role="status">Загружаю заявку…</p> : (
        <AddGameForm
          game={submissionState?.game || game}
          submission={submissionState}
          reviews={reviews}
          onComplete={handleComplete}
          onLibraryCountChange={setLibraryCount}
        />
      )}
      <AuthModal
        isOpen={authModalOpen}
        initialTab={authModalTab}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthModalTab('signin');
        }}
        onSuccess={() => setIsSignedIn(true)}
      />
    </main>
  );
};
