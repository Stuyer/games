import React, { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LABELS_FULL } from '../lib/constants.js';
import { getSimilarGames, toCssUrl } from '../lib/format.js';
import { siteSupabase } from '../lib/supabase.js';
import {
  EVALUATION_CRITERIA,
  fetchRemoteEvaluationSystem,
  getStoredEvaluationSystem,
  hasEvaluationSystem
} from '../lib/evaluation-system.jsx';
import { useFocusTrap } from '../lib/ui-a11y.jsx';

const slideVariants = {
  enter: () => ({
    opacity: 0,
    position: 'relative'
  }),
  center: {
    opacity: 1,
    position: 'relative',
    transition: { duration: 0.2, ease: 'easeOut' }
  },
  exit: {
    opacity: 0,
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    transition: { duration: 0.12, ease: 'easeIn' }
  }
};

export const SimilarGamesList = ({ game, games, onSelect }) => {
  const similarGames = useMemo(() => getSimilarGames(game, games), [game, games]);

  return (
    <div className="similar-games-list">
      {similarGames.length > 0 ? similarGames.map(({ game: similarGame, sharedGenres }) => (
        <button
          key={similarGame.id}
          className="similar-game-item"
          type="button"
          onClick={() => onSelect(similarGame)}
          title={`Открыть ${similarGame.title}`}
        >
          <span
            className="similar-game-thumb"
            style={{ backgroundImage: toCssUrl(similarGame.image) }}
            aria-hidden="true"
          />
          <span className="similar-game-copy">
            <span className="similar-game-title">{similarGame.title}</span>
            <span className="similar-game-meta">
              {sharedGenres.length} {sharedGenres.length === 1 ? 'общий жанр' : 'общих жанра'} · {sharedGenres.join(' · ')}
            </span>
          </span>
          <span className="similar-game-arrow" aria-hidden="true">→</span>
        </button>
      )) : (
        <div className="similar-games-empty">В текущем списке нет другой игры с общим жанром.</div>
      )}
    </div>
  );
};

export const ModalEvaluationList = ({ evaluationSystem }) => {
  const hasSystem = hasEvaluationSystem(evaluationSystem);
  const activeCriteria = EVALUATION_CRITERIA.filter(c => Boolean(evaluationSystem?.[c.key]?.trim()));

  return (
    <div className="modal-evaluation-list">
      {hasSystem && activeCriteria.length > 0 ? (
        activeCriteria.map(crit => (
          <div key={crit.key} className="modal-evaluation-item">
            <span className="modal-evaluation-item-name">{crit.label}</span>
            <p className="modal-evaluation-item-text">{evaluationSystem[crit.key]}</p>
          </div>
        ))
      ) : (
        <div className="similar-games-empty" style={{ padding: '1.5rem 0.5rem', textAlign: 'center' }}>
          Система оценивания пока не настроена.
        </div>
      )}
    </div>
  );
};

export const SimilarGamesPanel = ({ game, games, onSelect, className = '', role = 'dialog' }) => (
  <motion.div
    className={`similar-games-panel ${className}`.trim()}
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    transition={{ duration: 0.18, ease: 'easeOut' }}
    role={role}
    aria-label={`Похожие игры для ${game.title}`}
  >
    <div className="similar-games-panel-header">
      <div className="similar-games-panel-title">Похожие игры по жанру</div>
    </div>
    <SimilarGamesList game={game} games={games} onSelect={onSelect} />
  </motion.div>
);

export const ModalEvaluationPanel = ({ evaluationSystem, className = '', role = 'dialog' }) => (
  <motion.div
    className={`similar-games-panel modal-evaluation-panel ${className}`.trim()}
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    transition={{ duration: 0.18, ease: 'easeOut' }}
    role={role}
    aria-label="Система оценивания"
  >
    <div className="similar-games-panel-header">
      <div className="similar-games-panel-title">Система оценивания</div>
    </div>
    <ModalEvaluationList evaluationSystem={evaluationSystem} />
  </motion.div>
);

const GameModalSlide = forwardRef(({
  game,
  games,
  reviews,
  slideDir,
  centerPanel,
  centerLayoutOpen,
  toggleBusy,
  onToggleSimilar,
  onToggleEvaluation,
  onSimilarSelect,
  onCenterExitComplete,
  evaluationSystem
}, ref) => {
  const reviewText = game.review || reviews?.[game.id] || 'Автор пока не оставил отзыв.';
  return (
    <motion.div
      ref={ref}
      custom={slideDir}
      variants={slideVariants}
      initial="enter"
      animate="center"
      exit="exit"
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end'
      }}
    >
      <div className={`modal-body ${centerLayoutOpen ? 'has-similar-games' : ''}`}>
        <div className="modal-left">
          <div className="criteria">
            <div className="criteria-wrapper">
              <div className="criteria-view text-view active">
                {Object.entries(game.ratings).filter(([k]) => k !== 'rating').map(([k, v]) => (
                  <div key={k} style={{ marginBottom: '0.25rem' }}>{LABELS_FULL[k]}: <b>{v}</b></div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence initial={false} onExitComplete={onCenterExitComplete}>
          {centerPanel && (
            <motion.div
              key="game-modal-center-panel"
              className={`similar-games-panel ${centerPanel === 'evaluation' ? 'modal-evaluation-panel' : ''}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              role="region"
              aria-label={centerPanel === 'similar' ? `Похожие игры для ${game.title}` : 'Система оценивания'}
            >
              <AnimatePresence mode="wait" initial={false}>
                {centerPanel === 'similar' ? (
                  <motion.div
                    key="content-similar"
                    className="modal-center-content"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12, ease: 'easeOut' }}
                  >
                    <div className="similar-games-panel-header">
                      <div className="similar-games-panel-title">Похожие игры по жанру</div>
                    </div>
                    <SimilarGamesList
                      game={game}
                      games={games}
                      onSelect={onSimilarSelect}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="content-evaluation"
                    className="modal-center-content"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12, ease: 'easeOut' }}
                  >
                    <div className="similar-games-panel-header">
                      <div className="similar-games-panel-title">Система оценивания</div>
                    </div>
                    <ModalEvaluationList evaluationSystem={evaluationSystem} />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="modal-right">
          <div className="modal-info-panel">
            <div className="modal-info-row">
              <span className="modal-info-key">Игра</span>
              <span className="modal-info-val" style={{ fontWeight: 700, fontSize: '0.92rem', lineHeight: 1.3 }}>{game.title}</span>
            </div>
            <div className="modal-info-row">
              <span className="modal-info-key">Студия</span>
              <span className="modal-info-val" style={{ color: 'rgba(255,255,255,0.55)', fontWeight: 400 }}>{game.developer}</span>
            </div>
            {game.genres && game.genres.length > 0 && (
              <div className="modal-info-row">
                <span className="modal-info-key">Жанры</span>
                <span className="modal-info-val">
                  <div className="modal-info-genres">
                    {game.genres.map(g => <span key={g} className="modal-info-genre-tag">{g}</span>)}
                  </div>
                </span>
              </div>
            )}
            <div className="modal-info-row">
              <span className="modal-info-key">Год</span>
              <span className="modal-info-val">{game.year || 'Не указан'}</span>
            </div>
            <div className="modal-info-row">
              <span className="modal-info-key">Время</span>
              <span className="modal-info-val">{game.playtime || 'Не указано'}</span>
            </div>
          </div>
          <div className="modal-right-actions">
            <button
              className={`similar-games-toggle ${centerPanel === 'similar' ? 'is-active' : ''}`}
              type="button"
              onClick={onToggleSimilar}
              disabled={toggleBusy}
              aria-expanded={centerPanel === 'similar'}
              title="Похожие игры по жанру"
            >
              {centerPanel === 'similar' ? 'Скрыть' : 'Похожие игры'}
            </button>
            <button
              className={`similar-games-toggle modal-evaluation-toggle ${centerPanel === 'evaluation' ? 'is-active' : ''}`}
              type="button"
              onClick={onToggleEvaluation}
              disabled={toggleBusy}
              aria-expanded={centerPanel === 'evaluation'}
              title="Система оценивания"
            >
              {centerPanel === 'evaluation' ? 'Скрыть' : 'Система оценивания'}
            </button>
          </div>
        </div>
      </div>

      <div id="modal-review">{reviewText}</div>
    </motion.div>
  );
});

GameModalSlide.displayName = 'GameModalSlide';

export const GameModal = ({
  game,
  allGames,
  catalogGames,
  reviews,
  catalogProfile,
  onClose,
  onNavigate,
  canEdit,
  onEdit,
  currentUser
}) => {
  const [slideDir, setSlideDir] = useState(0);
  const [displayGame, setDisplayGame] = useState(game);
  const [centerPanel, setCenterPanel] = useState(null);
  const [centerLayoutOpen, setCenterLayoutOpen] = useState(false);
  const [toggleBusy, setToggleBusy] = useState(false);
  const toggleBusyRef = useRef(false);
  const toggleTimerRef = useRef(null);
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
    const handleEvalUpdate = (e) => {
      if (e.detail) setEvaluationSystem(e.detail);
    };
    window.addEventListener('site:evaluation_system_updated', handleEvalUpdate);
    return () => window.removeEventListener('site:evaluation_system_updated', handleEvalUpdate);
  }, []);

  const currentIndexRef = useRef(allGames ? allGames.findIndex(g => g.id === game.id) : 0);
  const dialogRef = useRef(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => () => {
    if (toggleTimerRef.current) clearTimeout(toggleTimerRef.current);
  }, []);

  useEffect(() => {
    setDisplayGame(game);
    setCenterPanel(null);
    setCenterLayoutOpen(false);
    currentIndexRef.current = allGames ? allGames.findIndex(g => g.id === game.id) : 0;
  }, [game]);

  const currentIndex = allGames ? allGames.findIndex(g => g.id === displayGame.id) : -1;
  const total = allGames ? allGames.length : 0;

  const navigateRef = useRef(null);
  const navigate = (dir) => {
    if (!allGames || allGames.length < 2) return;
    const nextIndex = (currentIndexRef.current + dir + total) % total;
    currentIndexRef.current = nextIndex;
    const nextGame = allGames[nextIndex];
    setSlideDir(dir);
    setDisplayGame(nextGame);
    setCenterPanel(null);
    setCenterLayoutOpen(false);
    if (onNavigate) onNavigate(nextGame);
  };
  navigateRef.current = navigate;

  const togglePanel = (panelName) => {
    if (toggleBusyRef.current) return;

    toggleBusyRef.current = true;
    setToggleBusy(true);
    toggleTimerRef.current = setTimeout(() => {
      toggleBusyRef.current = false;
      toggleTimerRef.current = null;
      setToggleBusy(false);
    }, 240);

    if (centerPanel === panelName) {
      setCenterPanel(null);
      return;
    }
    setCenterLayoutOpen(true);
    setCenterPanel(panelName);
  };

  const openSimilarGame = (nextGame) => {
    const nextIndex = allGames ? allGames.findIndex(g => g.id === nextGame.id) : -1;
    if (nextIndex >= 0) currentIndexRef.current = nextIndex;
    setSlideDir(1);
    setDisplayGame(nextGame);
    setCenterPanel(null);
    setCenterLayoutOpen(false);
    if (onNavigate) onNavigate(nextGame);
  };

  const onCenterExitComplete = () => {
    if (!centerPanel) {
      setCenterLayoutOpen(false);
    }
  };

  useEffect(() => {
    const handleKey = (e) => {
      const target = e.target;
      const tag = (target?.tagName || '').toLowerCase();
      if (target?.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); navigateRef.current(1); }
      if (e.key === 'ArrowUp') { e.preventDefault(); navigateRef.current(-1); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  return (
    <motion.div
      id="game-modal"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-label={displayGame.title}
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <AnimatePresence initial={false}>
          <motion.div
            key={displayGame.id}
            className="modal-bg-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4, ease: 'easeInOut' }}
            style={{ backgroundImage: toCssUrl(displayGame.image) }}
          />
        </AnimatePresence>
        <button type="button" className="close-btn" onClick={onClose} aria-label="Закрыть карточку" title="Закрыть">×</button>
        {canEdit && (
          <button
            type="button"
            className="modal-edit-btn"
            onClick={() => onEdit(displayGame)}
            aria-label={`Изменить карточку ${displayGame.title}`}
            title="Изменить карточку"
          >
            ✎
          </button>
        )}

        {allGames && allGames.length > 1 && (
          <div className="modal-nav-counter">
            {currentIndex + 1} / {total}
          </div>
        )}

        <div className="modal-slide-viewport">
          <AnimatePresence custom={slideDir} mode="sync" initial={false}>
            <GameModalSlide
              key={displayGame.id}
              game={displayGame}
              games={catalogGames || allGames}
              reviews={reviews}
              slideDir={slideDir}
              centerPanel={centerPanel}
              centerLayoutOpen={centerLayoutOpen}
              toggleBusy={toggleBusy}
              onToggleSimilar={() => togglePanel('similar')}
              onToggleEvaluation={() => togglePanel('evaluation')}
              onSimilarSelect={openSimilarGame}
              onCenterExitComplete={onCenterExitComplete}
              evaluationSystem={evaluationSystem}
            />
          </AnimatePresence>
        </div>

        {allGames && allGames.length > 1 && (
          <div className="modal-nav-hint">↑ ↓ — листать карточки</div>
        )}
      </motion.div>
    </motion.div>
  );
};
