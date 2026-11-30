import React, { useEffect, useRef, useState } from 'react';
import { calcRating, getCardDisplay } from '../lib/format.js';
import { CardBackground } from './CardBackground.jsx';

export const CardPreview = ({ game, view, onUpdateDisplay, interactive = false }) => {
  const frameRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ startX: 0, startY: 0, initialX: 50, initialY: 50 });
  const isDraggingRef = useRef(false);

  const display = getCardDisplay(game, view);

  useEffect(() => {
    const el = frameRef.current;
    if (!el || !interactive || !onUpdateDisplay) return undefined;

    const handleWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();

      let delta = 0;
      if (Math.abs(e.deltaY) >= 40) {
        delta = e.deltaY < 0 ? 5 : -5;
      } else {
        delta = -Math.round(e.deltaY * 0.25);
        if (delta === 0) delta = e.deltaY < 0 ? 1 : -1;
      }

      const currentScale = display.scale ?? 100;
      const nextScale = Math.min(200, Math.max(100, currentScale + delta));
      if (nextScale !== currentScale) {
        onUpdateDisplay('scale', nextScale);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [view, display.scale, interactive, onUpdateDisplay]);

  const handlePointerDown = (e) => {
    if (!interactive || !onUpdateDisplay || e.button !== 0 || (e.pointerType === 'touch' && window.innerWidth <= 768)) return;
    e.preventDefault();
    isDraggingRef.current = true;
    setIsDragging(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) { }

    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialX: display.x ?? 50,
      initialY: display.y ?? 50
    };
  };

  const handlePointerMove = (e) => {
    if (!isDraggingRef.current || !onUpdateDisplay) return;
    const deltaX = e.clientX - dragStartRef.current.startX;
    const deltaY = e.clientY - dragStartRef.current.startY;

    const scaleFactor = (display.scale ?? 100) / 100;
    const uiScale = typeof window !== 'undefined' && window.innerWidth > 2560 ? Math.min(1.5, window.innerWidth / 2560) : 1;
    const sensitivity = 0.35 / (scaleFactor * uiScale);

    const nextX = Math.min(100, Math.max(0, Math.round(dragStartRef.current.initialX - deltaX * sensitivity)));
    const nextY = Math.min(100, Math.max(0, Math.round(dragStartRef.current.initialY - deltaY * sensitivity)));

    if (nextX !== display.x || nextY !== display.y) {
      onUpdateDisplay('position', { x: nextX, y: nextY });
    }
  };

  const handlePointerUp = (e) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (_) { }
  };

  return (
    <div
      ref={frameRef}
      className={`card-preview-frame ${view} ${interactive ? 'interactive' : ''} ${isDragging ? 'dragging' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      title={interactive ? 'Перетаскивайте изображение мышью, крутите колесико для масштаба' : undefined}
    >
      <div className="card">
        <CardBackground game={game} view={view} priority={true} />
        {view === 'list' && (
          <>
            <div className="badge">
              <span className="card-rating-value">{calcRating(game.ratings) || '-'}</span>
            </div>
            <div className="card-rank">#1</div>
            <div className="title">{game.title || 'Название игры'}</div>
          </>
        )}
      </div>
    </div>
  );
};
