import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Chart } from '../lib/chart-radar.js';
import {
  COMPARE_CHART_BORDER_COLORS,
  COMPARE_CHART_COLORS,
  LABELS,
  LABELS_FULL
} from '../lib/constants.js';
import { calcRating } from '../lib/format.js';
import { useFocusTrap } from '../lib/ui-a11y.jsx';

const compareColorWithOpacity = (color, opacity) => {
  const match = String(color).match(/rgba?\(([^)]+)\)/);
  if (!match) return color;
  const parts = match[1].split(',').map(part => part.trim());
  const baseAlpha = parts.length > 3 ? parseFloat(parts[3]) : 1;
  return `rgba(${parts.slice(0, 3).join(', ')}, ${(baseAlpha * opacity).toFixed(3)})`;
};

export const CompareModal = ({ selectedGameIds, games = [], onClose, theme }) => {
  const [chartMode, setChartMode] = useState(false);
  const [inactiveGameIds, setInactiveGameIds] = useState([]);
  const chartRef = useRef(null);
  const chartInstanceRef = useRef(null);
  const dialogRef = useRef(null);
  useFocusTrap(dialogRef, true);
  const inactiveGameIdsRef = useRef(inactiveGameIds);
  const datasetOpacityRef = useRef(new Map());
  const datasetAnimationFramesRef = useRef(new Map());
  inactiveGameIdsRef.current = inactiveGameIds;

  const allGamesToCompare = useMemo(
    () => games.filter(g => selectedGameIds.includes(g.id)),
    [games, selectedGameIds]
  );
  const gamesToCompare = useMemo(
    () => allGamesToCompare.filter(g => !inactiveGameIds.includes(g.id)),
    [allGamesToCompare, inactiveGameIds]
  );

  const toggleCompareGame = (gameId) => {
    setInactiveGameIds(prev => prev.includes(gameId)
      ? prev.filter(id => id !== gameId)
      : [...prev, gameId]
    );
  };

  const criteriaRowKeys = useMemo(
    () => Object.keys(LABELS_FULL).filter(key => key !== 'rating' && key !== 'year' && key !== 'playtime'),
    []
  );

  const { maxRatings, tiedRows } = useMemo(() => {
    const max = {};
    const tied = {};
    const allKeys = ['rating', ...criteriaRowKeys];
    allKeys.forEach(key => {
      if (!gamesToCompare.length) return;
      const values = gamesToCompare.map(g =>
        parseFloat(key === 'rating' ? calcRating(g.ratings) : (g.ratings?.[key] ?? 0))
      );
      const maxVal = Math.max(...values);
      const isAllSame = gamesToCompare.length > 1 && values.every(v => v === values[0]);
      if (maxVal > 0) max[key] = maxVal;
      tied[key] = isAllSame;
    });
    return { maxRatings: max, tiedRows: tied };
  }, [gamesToCompare, criteriaRowKeys]);

  useEffect(() => {
    if (!chartMode || !chartRef.current || allGamesToCompare.length === 0) return undefined;

    const timer = setTimeout(() => {
      if (!chartRef.current) return;
      const ctx = chartRef.current.getContext('2d');
      if (chartInstanceRef.current) chartInstanceRef.current.destroy();

      const criteriaKeys = Object.keys(LABELS).filter(k => k !== 'rating' && k !== 'year' && k !== 'playtime');
      const datasets = allGamesToCompare.map(game => {
        const colorIndex = allGamesToCompare.findIndex(item => item.id === game.id);
        const initialOpacity = inactiveGameIdsRef.current.includes(game.id) ? 0 : 1;
        datasetOpacityRef.current.set(game.id, initialOpacity);
        return {
          label: game.title,
          data: criteriaKeys.map(k => game.ratings[k]),
          backgroundColor: compareColorWithOpacity(COMPARE_CHART_COLORS[colorIndex % COMPARE_CHART_COLORS.length], initialOpacity),
          borderColor: compareColorWithOpacity(COMPARE_CHART_BORDER_COLORS[colorIndex % COMPARE_CHART_BORDER_COLORS.length], initialOpacity),
          borderWidth: 2,
          pointBackgroundColor: compareColorWithOpacity(COMPARE_CHART_BORDER_COLORS[colorIndex % COMPARE_CHART_BORDER_COLORS.length], initialOpacity),
          pointBorderColor: compareColorWithOpacity('rgba(255, 255, 255, 1)', initialOpacity),
          pointHoverBackgroundColor: compareColorWithOpacity('rgba(255, 255, 255, 1)', initialOpacity),
          pointHoverBorderColor: compareColorWithOpacity(COMPARE_CHART_BORDER_COLORS[colorIndex % COMPARE_CHART_BORDER_COLORS.length], initialOpacity)
        };
      });

      const isDark = theme === 'dark' || document.body.classList.contains('dark');
      const textColor = isDark ? 'white' : '#000';
      const gridColor = isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(0, 0, 0, 0.4)';
      const isMobileChart = typeof window !== 'undefined' && window.innerWidth <= 640;
      const uiScale = typeof window !== 'undefined' && window.innerWidth > 2560 ? Math.min(1.5, window.innerWidth / 2560) : 1;

      chartInstanceRef.current = new Chart(ctx, {
        type: 'radar',
        data: { labels: criteriaKeys.map(k => LABELS[k]), datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 420, easing: 'easeOutCubic' },
          layout: { padding: isMobileChart ? { top: 6, bottom: 6, left: 8, right: 8 } : Math.round(18 * uiScale) },
          elements: { line: { borderWidth: Math.round(2 * uiScale * 10) / 10 } },
          scales: {
            r: {
              angleLines: { color: gridColor },
              grid: { color: gridColor },
              pointLabels: { color: textColor, padding: isMobileChart ? 4 : Math.round(4 * uiScale), font: { size: isMobileChart ? 11.5 : Math.round(14 * uiScale), family: 'Inter' } },
              ticks: { display: false, backdropColor: 'transparent' },
              suggestedMin: 0,
              suggestedMax: 10
            }
          },
          plugins: {
            legend: { display: false }
          }
        }
      });
    }, 50);

    return () => {
      clearTimeout(timer);
      datasetAnimationFramesRef.current.forEach(frame => cancelAnimationFrame(frame));
      datasetAnimationFramesRef.current.clear();
      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
        chartInstanceRef.current = null;
      }
    };
  }, [chartMode, allGamesToCompare, theme]);

  const animateCompareGame = (game, index, targetOpacity) => {
    const chart = chartInstanceRef.current;
    if (!chart) return;

    const dataset = chart.data.datasets[index];
    if (!dataset) return;

    const previousFrame = datasetAnimationFramesRef.current.get(game.id);
    if (previousFrame) cancelAnimationFrame(previousFrame);

    const startOpacity = datasetOpacityRef.current.get(game.id) ?? targetOpacity;
    const startedAt = performance.now();
    const duration = 380;
    const colorIndex = allGamesToCompare.findIndex(item => item.id === game.id);
    const fillColor = COMPARE_CHART_COLORS[colorIndex % COMPARE_CHART_COLORS.length];
    const borderColor = COMPARE_CHART_BORDER_COLORS[colorIndex % COMPARE_CHART_BORDER_COLORS.length];

    const frame = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const opacity = startOpacity + (targetOpacity - startOpacity) * eased;

      dataset.backgroundColor = compareColorWithOpacity(fillColor, opacity);
      dataset.borderColor = compareColorWithOpacity(borderColor, opacity);
      dataset.pointBackgroundColor = compareColorWithOpacity(borderColor, opacity);
      dataset.pointBorderColor = compareColorWithOpacity('rgba(255, 255, 255, 1)', opacity);
      dataset.pointHoverBackgroundColor = compareColorWithOpacity('rgba(255, 255, 255, 1)', opacity);
      dataset.pointHoverBorderColor = compareColorWithOpacity(borderColor, opacity);
      datasetOpacityRef.current.set(game.id, opacity);
      chart.update('none');

      if (progress < 1) {
        const nextFrame = requestAnimationFrame(frame);
        datasetAnimationFramesRef.current.set(game.id, nextFrame);
      } else {
        datasetOpacityRef.current.set(game.id, targetOpacity);
        datasetAnimationFramesRef.current.delete(game.id);
      }
    };

    const frameId = requestAnimationFrame(frame);
    datasetAnimationFramesRef.current.set(game.id, frameId);
  };

  useEffect(() => {
    if (!chartMode || !chartInstanceRef.current) return;
    allGamesToCompare.forEach((game, index) => {
      animateCompareGame(game, index, inactiveGameIds.includes(game.id) ? 0 : 1);
    });
  }, [inactiveGameIds, chartMode, allGamesToCompare]);

  return (
    <motion.div id="compare-modal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        ref={dialogRef}
        className={`modal-content compare-mode ${chartMode ? 'is-chart-mode' : 'is-table-mode'}`}
        role="dialog"
        aria-modal="true"
        aria-label="Сравнение игр"
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <div className="compare-top-bar">
          <h2>Сравнение игр</h2>
          <div className="compare-top-right">
            <button
              type="button"
              className="toggle-chart-btn compare-icon-btn"
              onClick={() => setChartMode(!chartMode)}
              title={chartMode ? 'Показать таблицу' : 'Показать график'}
              aria-label={chartMode ? 'Показать таблицу' : 'Показать график'}
            >
              {chartMode ? '📝' : '🕸️'}
            </button>
            <button
              type="button"
              className="close-btn compare-icon-btn"
              onClick={onClose}
              aria-label="Закрыть сравнение"
              title="Закрыть"
            >
              ×
            </button>
          </div>
        </div>

        <div className={`criteria ${chartMode ? 'chart-mode' : ''}`} style={{ width: '100%', boxSizing: 'border-box', margin: 0 }}>
          <div className="criteria-wrapper">
            <div className={`criteria-view text-view ${!chartMode ? 'active' : 'hidden'}`} style={{ width: '100%' }}>
              <div className="compare-table-wrapper">
                <table
                  className="compare-table"
                  style={{ '--compare-games-count': Math.max(1, gamesToCompare.length) }}
                >
                  <thead>
                    <tr>
                      <th className="compare-criteria-col" aria-label="Критерий" />
                      {gamesToCompare.map(g => {
                        const overallVal = calcRating(g.ratings);
                        const isBestOverall = !tiedRows.rating && parseFloat(overallVal) === maxRatings.rating;
                        return (
                          <th key={g.id} className="compare-game-col" title={g.title}>
                            <div className="compare-header-cell">
                              <div className="compare-cover-card">
                                {isBestOverall && (
                                  <span className="compare-best-badge">ЛУЧШАЯ</span>
                                )}
                                {g.image ? (
                                  <img src={g.image} alt={g.title} className="compare-header-img" loading="lazy" />
                                ) : (
                                  <span className="compare-cover-placeholder">обложка</span>
                                )}
                              </div>
                              <div className="compare-header-title">{g.title}</div>
                              <div className="compare-overall-block">
                                <span className={`compare-overall-value ${isBestOverall ? 'is-best' : ''}`}>
                                  {overallVal}
                                </span>
                                <span className="compare-overall-label">
                                  общ. рейт.
                                </span>
                              </div>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {criteriaRowKeys.map(key => {
                      const isRowTied = Boolean(tiedRows[key]);
                      return (
                        <tr key={key} className="compare-row">
                          <td className="compare-criteria-cell">
                            <div className="compare-criteria-label-wrap">
                              <span className="compare-criteria-name">{LABELS_FULL[key]}</span>
                              {isRowTied && <span className="compare-tie-label">поровну</span>}
                            </div>
                          </td>
                          {gamesToCompare.map(g => {
                            const val = g.ratings?.[key];
                            const numVal = parseFloat(val ?? 0);
                            const isMax = !isRowTied && numVal === maxRatings[key];
                            const barPercent = Math.max(0, Math.min(100, (numVal / 10) * 100));
                            return (
                              <td key={g.id} className={`compare-value-cell ${isMax ? 'highlight-max' : ''}`}>
                                <div className={`compare-score-card ${isMax ? 'is-best' : ''}`}>
                                  <div className="compare-score-num">{val ?? '—'}</div>
                                  <div className="compare-score-bar-track" aria-hidden="true">
                                    <div className="compare-score-bar-fill" style={{ width: `${barPercent}%` }} />
                                  </div>
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className={`criteria-view chart-view ${chartMode ? 'active' : 'hidden'}`}>
              <div className="compare-chart-layout">
                <aside className="compare-games-list" aria-label="Игры в сравнении">
                  <div className="compare-games-list-title">Игры в сравнении</div>
                  <div className="compare-games-list-items">
                    {allGamesToCompare.map((game, index) => {
                      const isInactive = inactiveGameIds.includes(game.id);
                      return (
                        <button
                          className={`compare-game-list-item ${isInactive ? 'is-inactive' : ''}`}
                          type="button"
                          key={game.id}
                          onClick={() => toggleCompareGame(game.id)}
                          aria-pressed={!isInactive}
                          title={isInactive ? `Вернуть ${game.title} в сравнение` : `Исключить ${game.title} из сравнения`}
                        >
                          <span
                            className="compare-game-list-swatch"
                            style={{ backgroundColor: COMPARE_CHART_BORDER_COLORS[index % COMPARE_CHART_BORDER_COLORS.length] }}
                            aria-hidden="true"
                          />
                          <span>{game.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </aside>
                <div className="compare-chart-area">
                  <div className="compare-chart-shell">
                    <canvas ref={chartRef}></canvas>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default CompareModal;
