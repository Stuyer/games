import React from 'react';
import { motion } from 'framer-motion';
import { LABELS, SORT_KEYS, SORT_SHORT } from '../lib/constants.js';

export const SortDock = ({ value, onChange }) => {
  return (
    <div className="sort-dock" role="toolbar" aria-label="Сортировка по критериям">
      <div className="sort-dock-track">
        {SORT_KEYS.map((key) => {
          const isActive = value === key;
          return (
            <button
              key={key}
              type="button"
              className={`sort-dock-btn ${isActive ? 'active' : ''}`}
              onClick={() => onChange(key)}
              title={LABELS[key]}
              aria-pressed={isActive}
            >
              {isActive && (
                <motion.div
                  layoutId="sortActiveIndicator"
                  className="sort-dock-indicator"
                  transition={{
                    type: 'spring',
                    stiffness: 450,
                    damping: 32
                  }}
                />
              )}
              <span style={{ position: 'relative', zIndex: 2 }}>
                {SORT_SHORT[key]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
