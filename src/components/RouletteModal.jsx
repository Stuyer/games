import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toCssUrl } from '../lib/format.js';
import { useFocusTrap } from '../lib/ui-a11y.jsx';

const ROULETTE_TAPE_LENGTH = 80;
const ROULETTE_WINNER_INDEX = 60;

const buildRouletteTape = (pool, winnerGame = null, winnerIndex = -1) => {
  if (!Array.isArray(pool) || !pool.length) return [];
  const shuffledCopy = () => {
    const arr = [...pool];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  const items = [];
  let bag = shuffledCopy();
  let cursor = 0;
  for (let i = 0; i < ROULETTE_TAPE_LENGTH; i += 1) {
    if (cursor >= bag.length) {
      bag = shuffledCopy();
      cursor = 0;
    }
    items.push(bag[cursor]);
    cursor += 1;
  }
  if (winnerGame && winnerIndex >= 0 && winnerIndex < items.length) {
    items[winnerIndex] = winnerGame;
    if (pool.length > 1) {
      const pickAlternative = () => {
        const others = pool.filter(g => g.id !== winnerGame.id);
        return others[Math.floor(Math.random() * others.length)] || winnerGame;
      };
      if (winnerIndex > 0 && items[winnerIndex - 1]?.id === winnerGame.id) {
        items[winnerIndex - 1] = pickAlternative();
      }
      if (winnerIndex + 1 < items.length && items[winnerIndex + 1]?.id === winnerGame.id) {
        items[winnerIndex + 1] = pickAlternative();
      }
    }
  }
  return items;
};

export const RouletteModal = ({ games = [], totalCatalogCount = 0, onClose, onSelect }) => {
  const [spinning, setSpinning] = useState(false);
  const [tapeItems, setTapeItems] = useState(() => buildRouletteTape(games));
  const [spinRequest, setSpinRequest] = useState(null);
  const tapeRef = useRef(null);
  const windowRef = useRef(null);
  const timerRef = useRef(null);
  const dialogRef = useRef(null);
  useFocusTrap(dialogRef, true);
  const onSelectRef = useRef(onSelect);
  const onCloseRef = useRef(onClose);
  onSelectRef.current = onSelect;
  onCloseRef.current = onClose;

  const spinningRef = useRef(false);
  spinningRef.current = spinning;

  useEffect(() => {
    if (!spinningRef.current) {
      setTapeItems(buildRouletteTape(games));
    }
  }, [games]);

  useEffect(() => {
    if (!spinRequest || !tapeRef.current || !windowRef.current) return undefined;

    tapeRef.current.style.transition = 'none';
    tapeRef.current.style.transform = 'translateX(0px)';
    void tapeRef.current.offsetHeight;

    const firstCard = tapeRef.current.querySelector('.r-card');
    if (!firstCard) {
      setSpinning(false);
      return undefined;
    }
    const cardRect = firstCard.getBoundingClientRect();
    const cardStyles = getComputedStyle(firstCard);
    const marginLeft = parseFloat(cardStyles.marginLeft) || 0;
    const marginRight = parseFloat(cardStyles.marginRight) || 0;
    const cardWidth = cardRect.width;
    const totalItemWidth = cardWidth + marginLeft + marginRight;
    const containerWidth = windowRef.current.offsetWidth;
    const winnerCenterOnTape = spinRequest.winnerIndex * totalItemWidth + marginLeft + cardWidth / 2;
    const targetTransform = containerWidth / 2 - winnerCenterOnTape;

    tapeRef.current.style.transition = 'transform 5s cubic-bezier(0.1, 0.95, 0.1, 1)';
    tapeRef.current.style.transform = `translateX(${targetTransform}px)`;

    timerRef.current = setTimeout(() => {
      setSpinning(false);
      if (onSelectRef.current) onSelectRef.current(spinRequest.winnerGame);
      if (onCloseRef.current) onCloseRef.current();
    }, 5500);

    return () => clearTimeout(timerRef.current);
  }, [spinRequest]);

  const spin = () => {
    if (spinning || !games.length) return;
    const winnerGame = games[Math.floor(Math.random() * games.length)];
    setTapeItems(buildRouletteTape(games, winnerGame, ROULETTE_WINNER_INDEX));
    setSpinning(true);
    setSpinRequest({ winnerGame, winnerIndex: ROULETTE_WINNER_INDEX, nonce: Date.now() });
  };

  return (
    <motion.div id="roulette-modal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <div ref={dialogRef} className="roulette-box" role="dialog" aria-modal="true" aria-label="Во что сыграть?" tabIndex={-1} onClick={e => e.stopPropagation()}>
        <button type="button" className="close-btn" onClick={onClose} aria-label="Закрыть рулетку" title="Закрыть" style={{ position: 'absolute', top: '0.9375rem', right: '1.25rem', fontSize: '1.875rem', cursor: 'pointer' }}>×</button>
        <h2>Во что сыграть?</h2>
        <div className="roulette-window" ref={windowRef}>
          <div className="roulette-marker"></div>
          <div className="roulette-tape" ref={tapeRef}>
            {tapeItems.map((game, i) => (
              <div key={`${game.id}-${i}`} className="r-card" style={{ backgroundImage: toCssUrl(game.image) }}>
                <div className="title">{game.title}</div>
              </div>
            ))}
          </div>
        </div>
        {!games.length && <p style={{ color: '#aaa' }}>{totalCatalogCount ? 'По текущим фильтрам игр не найдено.' : 'В каталоге пока нет игр.'}</p>}
        <button type="button" id="spin-btn" onClick={spin} disabled={spinning || !games.length} style={{ background: spinning ? '#555' : '#e91e63', color: 'white', border: 'none', padding: '0.75rem 1.875rem', fontSize: '1.2rem', borderRadius: '1.875rem', cursor: spinning ? 'default' : 'pointer', transition: 'background 0.3s' }}>
          {spinning ? 'Крутим...' : 'Крутить!'}
        </button>
      </div>
    </motion.div>
  );
};

export default RouletteModal;
