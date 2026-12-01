import React, { forwardRef, memo, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { LABELS } from '../lib/constants.js';
import { calcRating, getSortDisplayValue } from '../lib/format.js';
import { CardBackground } from './CardBackground.jsx';

let prefersReducedMotionCached = false;
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
  prefersReducedMotionCached = mql.matches;
  const onChange = (event) => {
    prefersReducedMotionCached = event.matches;
  };
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onChange);
  } else if (typeof mql.addListener === 'function') {
    mql.addListener(onChange);
  }
}

export const Card = memo(forwardRef(({
  game,
  view,
  onClick,
  onLongPress,
  selected,
  compareMode = false,
  index,
  sortBy,
  isReorderMode = false,
  isGroupMovable = false,
  isDimmed = false,
  isDragging = false,
  isTabTarget = false,
  onCardFocus,
  onReorderDragStart,
  onKeyboardReorder
}, forwardedRef) => {
  const cardRef = useRef(null);
  const contentRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const longPressTriggeredRef = useRef(false);
  const pointerStartRef = useRef({ x: 0, y: 0 });
  const previousSelectedRef = useRef(selected);
  const tiltFrameRef = useRef(0);
  const latestMouseRef = useRef({ x: 0, y: 0 });
  const [isDeselecting, setIsDeselecting] = useState(false);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      if (tiltFrameRef.current) cancelAnimationFrame(tiltFrameRef.current);
    };
  }, []);

  useEffect(() => {
    if (selected) {
      previousSelectedRef.current = true;
      setIsDeselecting(false);
      return undefined;
    }

    if (!previousSelectedRef.current) return undefined;

    previousSelectedRef.current = false;
    setIsDeselecting(true);
    const timer = setTimeout(() => setIsDeselecting(false), 300);
    return () => clearTimeout(timer);
  }, [selected]);

  const handleMouseMove = (e) => {
    if (isReorderMode || view === 'grid') return;
    if (!cardRef.current || !contentRef.current) return;
    if (prefersReducedMotionCached) return;

    latestMouseRef.current = { x: e.clientX, y: e.clientY };
    if (tiltFrameRef.current) return;
    tiltFrameRef.current = requestAnimationFrame(() => {
      tiltFrameRef.current = 0;
      const wrapper = cardRef.current;
      const card = contentRef.current;
      if (!wrapper || !card) return;

      const rect = wrapper.getBoundingClientRect();
      const x = latestMouseRef.current.x - rect.left;
      const y = latestMouseRef.current.y - rect.top;

      const w = rect.width || 1;
      const h = rect.height || 1;

      const xNorm = (x / w) * 2 - 1;
      const yNorm = (y / h) * 2 - 1;

      const maxTilt = 5;
      const rotateX = yNorm * maxTilt * -1;
      const rotateY = xNorm * maxTilt;

      card.style.transition = 'transform 0.1s ease-out';
      card.style.transform = `perspective(800px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    });
  };

  const handleMouseLeave = () => {
    if (tiltFrameRef.current) {
      cancelAnimationFrame(tiltFrameRef.current);
      tiltFrameRef.current = 0;
    }
    if (!contentRef.current) return;
    const card = contentRef.current;
    card.style.transition = 'transform 0.5s ease-out';
    card.style.transform = 'perspective(800px) rotateX(0deg) rotateY(0deg)';
    clearLongPressTimer();
  };

  const startLongPress = (e) => {
    if (isReorderMode || !onLongPress) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    longPressTriggeredRef.current = false;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    clearLongPressTimer();
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      onLongPress(game);
    }, 420);
  };

  const cancelLongPress = () => {
    clearLongPressTimer();
    if (longPressTriggeredRef.current) {
      setTimeout(() => {
        longPressTriggeredRef.current = false;
      }, 0);
    }
  };

  const handlePointerDown = (e) => {
    if (isReorderMode) {
      if (isGroupMovable && onReorderDragStart) {
        onReorderDragStart(game, e);
      }
      return;
    }
    startLongPress(e);
  };

  const handlePointerMove = (e) => {
    if (!longPressTimerRef.current) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    if (dx > 8 || dy > 8) {
      clearLongPressTimer();
    }
  };

  const handleClick = (e) => {
    if (isReorderMode) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onClick(game);
  };

  const setCardRef = (node) => {
    cardRef.current = node;
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  };

  return (
    <motion.article
      layout={isDragging ? false : 'position'}
      ref={setCardRef}
      data-game-id={game.id}
      data-game-rating={calcRating(game.ratings)}
      initial={{ opacity: 0 }}
      animate={{ opacity: isDimmed ? 0.35 : 1 }}
      exit={{ opacity: 0, scale: 1.05, transition: { duration: 0.38, ease: 'easeOut' } }}
      className={`card-wrap ${selected ? 'selected' : ''} ${isDeselecting ? 'deselecting' : ''} ${isGroupMovable ? 'reorder-movable' : ''} ${isDimmed ? 'reorder-dimmed' : ''} ${isDragging ? 'reorder-dragging' : ''}`}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerUp={isReorderMode ? undefined : cancelLongPress}
      onPointerCancel={isReorderMode ? undefined : cancelLongPress}
      onPointerLeave={isReorderMode ? undefined : cancelLongPress}
      onPointerMove={isReorderMode ? undefined : handlePointerMove}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onFocus={() => onCardFocus?.(game.id)}
      onKeyDown={(event) => {
        if (isReorderMode) {
          if (isGroupMovable && onKeyboardReorder) {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
              event.preventDefault();
              onKeyboardReorder(game, -1);
            } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
              event.preventDefault();
              onKeyboardReorder(game, 1);
            }
          }
          return;
        }
        if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          const cards = [...document.querySelectorAll('#grid [role="button"]')];
          const currentIndex = cards.indexOf(event.currentTarget);
          if (currentIndex >= 0 && cards.length > 1) {
            const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown'
              ? 1
              : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
            const nextIndex = event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? cards.length - 1
                : Math.min(cards.length - 1, Math.max(0, currentIndex + direction));
            if (nextIndex !== currentIndex) {
              event.preventDefault();
              cards[nextIndex].focus();
            }
          }
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleClick(event);
        }
      }}
      tabIndex={isTabTarget ? 0 : -1}
      role={isReorderMode ? undefined : 'button'}
      aria-pressed={compareMode ? selected : undefined}
      aria-label={isReorderMode ? (isGroupMovable ? `Переместить карточку игры ${game.title} (стрелки влево/вправо или перетаскивание)` : `Карточка игры ${game.title}`) : `Открыть карточку игры ${game.title}`}
      title={isReorderMode ? (isGroupMovable ? `Перетащить карточку игры ${game.title}` : undefined) : `Открыть карточку игры ${game.title}`}
      transition={{
        layout: view === 'list'
          ? { type: 'spring', stiffness: 220, damping: 32, mass: 1.2 }
          : { type: 'spring', stiffness: 220, damping: 28, mass: 1.3 },
        opacity: { duration: 0.3, ease: 'easeOut' },
        scale: { duration: 0.3, ease: 'easeOut' }
      }}
      style={view === 'list' ? { marginBottom: 20 } : {}}
    >
      <div className="card" ref={contentRef}>
        <CardBackground game={game} view={view} priority={index < 4} />
        <div className="badge">
          <span className="card-rating-value">{getSortDisplayValue(game, sortBy)}</span>
        </div>
        <div className="card-rank">#{index + 1}</div>
        <div className="title">{game.title}</div>
        {view !== 'grid' && (
          <div className="popup">
            {Object.entries(game.ratings).filter(([k]) => k !== 'rating').map(([k, v]) => (
              <div key={k} className={k === sortBy ? 'highlight-criterion' : ''}>
                {LABELS[k]}: <span className="card-criterion-value">{v}</span>
              </div>
            ))}
          </div>
        )}
        <div className="genres-popup">
          {game.genres.map(g => <div key={g}>{g}</div>)}
        </div>
      </div>
    </motion.article>
  );
}));

Card.displayName = 'Card';
