import React, { useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { LABELS_FULL } from '../lib/constants.js';
import { calcRating, toCssUrl } from '../lib/format.js';
import { siteSupabase } from '../lib/supabase.js';
import {
  fetchRemoteEvaluationSystem,
  getStoredEvaluationSystem,
  hasEvaluationSystem
} from '../lib/evaluation-system.jsx';
import { ModalEvaluationPanel, SimilarGamesPanel } from './GameModal.jsx';

export const GamePage = ({
  game,
  games = [],
  reviews = {},
  catalogProfile = null,
  onBack,
  onOpenGame,
  currentUser
}) => {
  const [centerPanel, setCenterPanel] = useState(null);

  const [evaluationSystem, setEvaluationSystem] = useState(() => {
    const isOtherProfile = Boolean(catalogProfile && currentUser && catalogProfile.id !== currentUser.id);
    const targetUserId = catalogProfile?.id || currentUser?.id;
    if (isOtherProfile) {
      return (catalogProfile?.evaluation_system && hasEvaluationSystem(catalogProfile.evaluation_system))
        ? catalogProfile.evaluation_system
        : (targetUserId ? getStoredEvaluationSystem(targetUserId) : null);
    }
    return (targetUserId ? getStoredEvaluationSystem(targetUserId) : null)
      || catalogProfile?.evaluation_system
      || currentUser?.user_metadata?.evaluation_system
      || getStoredEvaluationSystem(null);
  });

  useEffect(() => {
    let active = true;
    siteSupabase?.auth?.getSession().then(async ({ data }) => {
      if (!active) return;
      const user = data?.session?.user;
      if (user) {
        const isOtherProfile = Boolean(catalogProfile && catalogProfile.id !== user.id);
        if (isOtherProfile) {
          const localSys = getStoredEvaluationSystem(catalogProfile.id);
          if (localSys) {
            setEvaluationSystem(localSys);
          } else {
            const remoteSys = await fetchRemoteEvaluationSystem(siteSupabase, catalogProfile.id);
            if (active && remoteSys) setEvaluationSystem(remoteSys);
          }
        } else {
          const sys = getStoredEvaluationSystem(user.id) || user.user_metadata?.evaluation_system || null;
          if (sys) setEvaluationSystem(sys);
        }
      } else if (catalogProfile?.id) {
        const localSys = getStoredEvaluationSystem(catalogProfile.id);
        if (localSys) {
          setEvaluationSystem(localSys);
        } else {
          const remoteSys = await fetchRemoteEvaluationSystem(siteSupabase, catalogProfile.id);
          if (active && remoteSys) setEvaluationSystem(remoteSys);
        }
      }
    }).catch(() => { });
    return () => { active = false; };
  }, [catalogProfile?.id]);

  useEffect(() => {
    setCenterPanel(null);
  }, [game.id]);

  const reviewText = game.review || reviews[game.id] || 'Автор пока не оставил отзыв.';

  return (
    <main className="game-page">
      <div className="game-page-header">
        <button
          type="button"
          className="game-page-back"
          onClick={onBack}
          title="Вернуться на главную"
          aria-label="Вернуться на главную"
        >
          ← На главную
        </button>
        <div className="game-page-header-title">Карточка игры</div>
      </div>

      <section className="game-page-hero" style={{ backgroundImage: toCssUrl(game.image) }}>
        <div className="game-page-hero-content">
          <h1 className="game-page-title">{game.title}</h1>
          <div className="game-page-developer">{game.developer} · оценка <span className="numeric">{calcRating(game.ratings)}</span></div>
        </div>
      </section>

      <section className="game-page-section">
        <h2 className="game-page-section-title">Информация</h2>
        <div className="game-page-info">
          <div className="game-page-info-item"><span className="game-page-info-key">Год</span><span className="game-page-info-value numeric">{game.year || 'Не указан'}</span></div>
          <div className="game-page-info-item"><span className="game-page-info-key">Время</span><span className="game-page-info-value numeric">{game.playtime || 'Не указано'}</span></div>
          <div className="game-page-info-item" style={{ gridColumn: '1 / -1' }}><span className="game-page-info-key">Студия</span><span className="game-page-info-value">{game.developer}</span></div>
        </div>
        <div className="game-page-genres" style={{ marginTop: 10 }}>
          {game.genres.map(genre => <span key={genre} className="game-page-genre">{genre}</span>)}
        </div>
      </section>

      <section className="game-page-section">
        <h2 className="game-page-section-title">Оценки</h2>
        <div className="game-page-ratings">
          {Object.entries(game.ratings).filter(([key]) => key !== 'rating').map(([key, value]) => (
            <div key={key}>{LABELS_FULL[key]}: <b>{value}</b></div>
          ))}
        </div>
      </section>

      <section className="game-page-section">
        <h2 className="game-page-section-title">Описание</h2>
        <div className="game-page-review">{reviewText}</div>
        <div className="game-page-actions">
          <button
            className={`game-page-similar-toggle ${centerPanel === 'similar' ? 'is-active' : ''}`}
            type="button"
            onClick={() => setCenterPanel(p => p === 'similar' ? null : 'similar')}
            aria-expanded={centerPanel === 'similar'}
          >
            {centerPanel === 'similar' ? 'Скрыть' : 'Похожие игры'}
          </button>
          <button
            className={`game-page-similar-toggle ${centerPanel === 'evaluation' ? 'is-active' : ''}`}
            type="button"
            onClick={() => setCenterPanel(p => p === 'evaluation' ? null : 'evaluation')}
            aria-expanded={centerPanel === 'evaluation'}
          >
            {centerPanel === 'evaluation' ? 'Скрыть' : 'Система оценивания'}
          </button>
        </div>
        <AnimatePresence initial={false}>
          {centerPanel === 'similar' && (
            <SimilarGamesPanel
              game={game}
              games={games}
              className="game-page-similar-panel"
              role="region"
              onSelect={(nextGame) => {
                setCenterPanel(null);
                if (onOpenGame) onOpenGame(nextGame);
              }}
            />
          )}
          {centerPanel === 'evaluation' && (
            <ModalEvaluationPanel
              evaluationSystem={evaluationSystem}
              className="game-page-similar-panel"
              role="region"
            />
          )}
        </AnimatePresence>
      </section>
    </main>
  );
};
