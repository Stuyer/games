import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { Chart } from '../lib/chart-stats.js';
import { STATS_CRITERIA } from '../lib/constants.js';
import {
  calcRating,
  formatGameCount,
  formatPluralGames,
  formatYearsSpan,
  joinRussianList
} from '../lib/format.js';
import {
  computeCatalogStats,
  drawShareCardCanvas,
  generateGamerPortrait,
  sortStudiosByCount,
  sortStudiosByRating
} from '../lib/stats-utils.js';
import { AnimatedCounter } from '../components/AnimatedCounter.jsx';

export const StatsPage = ({ games = [], catalogProfile = null, sessionUserId = null }) => {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('theme') || 'light'; } catch (_) { return 'light'; }
  });
  const isDark = theme === 'dark';

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem('theme', next); } catch (_) { }
    if (next === 'dark') {
      document.body.classList.add('dark');
      document.documentElement.classList.add('dark');
    } else {
      document.body.classList.remove('dark');
      document.documentElement.classList.remove('dark');
    }
  };

  useEffect(() => {
    if (theme === 'dark') {
      document.body.classList.add('dark');
      document.documentElement.classList.add('dark');
    } else {
      document.body.classList.remove('dark');
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  const ratingCanvasRef = useRef(null);
  const timelineCanvasRef = useRef(null);
  const genreCanvasRef = useRef(null);
  const lollipopCanvasRef = useRef(null);
  const playtimeCanvasRef = useRef(null);
  const timelineChartInstanceRef = useRef(null);
  const ratingChartInstanceRef = useRef(null);
  const genreChartInstanceRef = useRef(null);
  const playtimeChartInstanceRef = useRef(null);
  const lollipopChartInstanceRef = useRef(null);
  const latestLollipopDataRef = useRef([]);
  const activeCriterionRef = useRef('overall');
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;
  const [hoveredRatingIndex, setHoveredRatingIndex] = useState(null);
  const [lollipopCriterion, setLollipopCriterion] = useState('overall');
  const heroGlowRef = useRef(null);
  const heroGlowFrameRef = useRef(0);
  const heroGlowTargetRef = useRef({ x: 18, y: 28 });
  const heroGlowCurrentRef = useRef({ x: 18, y: 28 });
  const heroGlowReturningRef = useRef(false);
  activeCriterionRef.current = lollipopCriterion;
  const [devsSortMode, setDevsSortMode] = useState('rating');

  useEffect(() => () => {
    if (heroGlowFrameRef.current) cancelAnimationFrame(heroGlowFrameRef.current);
  }, []);

  const requestedProfile = new URLSearchParams(window.location.search).get('profile');
  const isPersonalCatalog = !requestedProfile
    || (sessionUserId && catalogProfile && catalogProfile.id === sessionUserId);

  const backUrl = isPersonalCatalog
    ? './'
    : `./?profile=${encodeURIComponent(catalogProfile ? catalogProfile.username : (requestedProfile || ''))}`;

  const handleGenreFilterClick = (genreName) => {
    if (!genreName || genreName === 'Другие жанры') return;
    const separator = backUrl.includes('?') ? '&' : '?';
    window.location.href = `${backUrl}${separator}search=${encodeURIComponent(genreName)}`;
  };

  const handleYearFilterClick = (year) => {
    if (!year) return;
    const separator = backUrl.includes('?') ? '&' : '?';
    window.location.href = `${backUrl}${separator}search=${encodeURIComponent(year)}`;
  };

  const animateHeroGlow = () => {
    heroGlowFrameRef.current = requestAnimationFrame(() => {
      const current = heroGlowCurrentRef.current;
      const target = heroGlowTargetRef.current;
      const dx = target.x - current.x;
      const dy = target.y - current.y;
      const followSpeed = heroGlowReturningRef.current ? 0.045 : 0.11;
      current.x += dx * followSpeed;
      current.y += dy * followSpeed;
      if (heroGlowRef.current) {
        heroGlowRef.current.style.setProperty('--stats-glow-x', `${current.x}%`);
        heroGlowRef.current.style.setProperty('--stats-glow-y', `${current.y}%`);
      }
      if (Math.abs(dx) + Math.abs(dy) > 0.08) {
        animateHeroGlow();
      } else {
        heroGlowFrameRef.current = 0;
      }
    });
  };

  const handleHeroPointerMove = (event) => {
    if ((event.pointerType === 'touch' && window.innerWidth <= 860) || window.matchMedia('(max-width: 640px)').matches) return;
    heroGlowReturningRef.current = false;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    heroGlowTargetRef.current = {
      x: Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100))
    };
    if (!heroGlowFrameRef.current) animateHeroGlow();
  };

  const handleHeroPointerLeave = () => {
    if (window.matchMedia('(max-width: 640px)').matches) return;
    heroGlowReturningRef.current = true;
    heroGlowTargetRef.current = { x: 18, y: 28 };
    if (!heroGlowFrameRef.current) animateHeroGlow();
  };

  const stats = useMemo(() => computeCatalogStats(games), [games]);

  const sortedDevs = useMemo(() => {
    if (!stats || !stats.allDevs || !stats.allDevs.length) return [];
    if (devsSortMode === 'count') {
      return sortStudiosByCount(stats.allDevs).slice(0, 8);
    }
    return sortStudiosByRating(stats.allDevs.filter(d => d.count > 1)).slice(0, 8);
  }, [stats, devsSortMode]);

  const lollipopData = useMemo(() => {
    if (!stats || !stats.genres || !games || !games.length) return [];
    const res = [];
    const isOverall = lollipopCriterion === 'overall';

    stats.genres.forEach(g => {
      const matchingGames = games.filter(game => {
        if (!(game.genres || []).includes(g.name)) return false;
        if (!game.ratings) return false;
        if (isOverall) {
          const r = calcRating(game.ratings);
          return typeof r === 'number' && r > 0;
        }
        return (
          typeof game.ratings[lollipopCriterion] === 'number' &&
          game.ratings[lollipopCriterion] > 0
        );
      });

      if (matchingGames.length >= 3) {
        const sum = isOverall
          ? matchingGames.reduce((acc, game) => acc + calcRating(game.ratings), 0)
          : matchingGames.reduce((acc, game) => acc + game.ratings[lollipopCriterion], 0);
        const avg = Math.round((sum / matchingGames.length) * 10) / 10;
        res.push({
          name: g.name,
          avg,
          count: matchingGames.length,
          totalInGenre: g.count
        });
      }
    });
    res.sort((a, b) => b.avg - a.avg || b.count - a.count);
    return res.slice(0, 8);
  }, [stats, games, lollipopCriterion]);

  latestLollipopDataRef.current = lollipopData;

  useEffect(() => {
    return () => {
      if (lollipopChartInstanceRef.current) {
        lollipopChartInstanceRef.current.destroy();
        lollipopChartInstanceRef.current = null;
      }
    };
  }, []);

  const topLollipopText = useMemo(() => {
    if (!lollipopData || !lollipopData.length) return null;
    const maxAvg = lollipopData[0].avg;
    if (maxAvg <= 0) return null;
    const topGenres = lollipopData.filter(d => Math.abs(d.avg - maxAvg) < 0.001);
    if (topGenres.length === 1) {
      return `Лидер: ${topGenres[0].name} (${topGenres[0].avg.toFixed(1)} / 10)`;
    } else if (topGenres.length > 1) {
      const namesJoined = joinRussianList(topGenres.map(d => d.name));
      return `Лидеры: ${namesJoined} (по ${maxAvg.toFixed(1)} / 10)`;
    }
    return null;
  }, [lollipopData]);

  const criteriaDeviationData = useMemo(() => {
    if (!stats || !stats.criteriaStats || !stats.criteriaStats.length) return null;
    const baseAvg = typeof stats.avgRating === 'number'
      ? stats.avgRating
      : (parseFloat(stats.avgRating) || 8.3);

    const valid = stats.criteriaStats
      .filter(c => c.avg > 0)
      .map(c => {
        const diff = Math.round((c.avg - baseAvg) * 10) / 10;
        return {
          key: c.key,
          label: c.label,
          avg: c.avg,
          diff
        };
      })
      .sort((a, b) => b.diff - a.diff || b.avg - a.avg);

    if (!valid.length) return null;

    const maxAbs = Math.max(...valid.map(c => Math.abs(c.diff)), 0.3);

    let maxRange = 1.0;
    if (maxAbs <= 0.25) maxRange = 0.4;
    else if (maxAbs <= 0.40) maxRange = 0.6;
    else if (maxAbs <= 0.55) maxRange = 0.8;
    else if (maxAbs <= 0.70) maxRange = 1.0;
    else if (maxAbs <= 0.90) maxRange = 1.2;
    else if (maxAbs <= 1.15) maxRange = 1.6;
    else if (maxAbs <= 1.45) maxRange = 2.0;
    else maxRange = Math.ceil(maxAbs * 1.5 * 2) / 2;

    const halfRange = Math.round((maxRange / 2) * 10) / 10;

    const maxDiff = valid[0].diff;
    const topItems = valid.filter(c => Math.abs(c.diff - maxDiff) < 0.001);
    const topJoined = joinRussianList(topItems.map(c => c.label));
    const pillText = `Сильнее всего: ${topJoined}`;

    return {
      baseAvg,
      maxRange,
      halfRange,
      pillText,
      items: valid
    };
  }, [stats]);

  const ratingDonutBuckets = useMemo(() => {
    if (!stats || !stats.ratingBuckets || !stats.ratingBuckets.length) return [];
    return stats.ratingBuckets.map(b => {
      let color;
      if (b.count === stats.maxRatingCount) {
        color = isDark ? '#f5c78e' : '#c58940';
      } else {
        const ratio = stats.maxRatingCount > 0 ? (b.count / stats.maxRatingCount) : 0;
        if (isDark) {
          if (ratio >= 0.35) color = '#8a6f4f';
          else if (ratio >= 0.15) color = '#6b563f';
          else color = '#4a3d2e';
        } else {
          if (ratio >= 0.35) color = '#b37e3b';
          else if (ratio >= 0.15) color = '#caa570';
          else color = '#d8bc98';
        }
      }
      return { ...b, color };
    });
  }, [stats, isDark]);

  const chartFont = {
    family: "'Inter', system-ui, -apple-system, sans-serif",
    size: 11,
    weight: 500
  };

  const getCommonOptions = (isHorizontal = false) => {
    const textColor = isDark ? '#A1A1AA' : '#71717A';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)';
    const tooltipBg = isDark ? 'rgba(24, 24, 27, 0.95)' : 'rgba(255, 255, 255, 0.96)';
    const tooltipText = isDark ? '#F4F4F5' : '#18181B';
    const tooltipBorder = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.10)';

    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        duration: 1150,
        easing: 'easeOutQuart'
      },
      animations: isHorizontal ? {
        x: {
          type: 'number',
          easing: 'easeOutQuart',
          duration: 1050,
          from: (ctx) => {
            const xAxis = ctx.chart?.scales?.x;
            return xAxis ? xAxis.getPixelForValue(0) : 0;
          },
          delay: (ctx) => (ctx.type === 'data' && ctx.mode === 'default') ? ctx.dataIndex * 50 : 0
        }
      } : {
        y: {
          type: 'number',
          easing: 'easeOutQuart',
          duration: 1050,
          from: (ctx) => {
            const yAxis = ctx.chart?.scales?.y;
            return yAxis ? yAxis.getPixelForValue(0) : 0;
          },
          delay: (ctx) => (ctx.type === 'data' && ctx.mode === 'default') ? ctx.dataIndex * 50 : 0
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: tooltipBg,
          titleColor: tooltipText,
          bodyColor: tooltipText,
          borderColor: tooltipBorder,
          borderWidth: 1,
          padding: 10,
          cornerRadius: 8,
          displayColors: false,
          titleFont: { ...chartFont, weight: 700, size: 12 },
          bodyFont: chartFont
        }
      },
      scales: isHorizontal ? {
        x: {
          grid: { color: gridColor, drawBorder: false },
          ticks: { color: textColor, font: chartFont },
          border: { display: false }
        },
        y: {
          grid: { display: false },
          ticks: { color: textColor, font: chartFont },
          border: { display: false }
        }
      } : {
        x: {
          grid: { display: false },
          ticks: { color: textColor, font: chartFont },
          border: { display: false }
        },
        y: {
          grid: { color: gridColor, drawBorder: false },
          ticks: { color: textColor, font: chartFont, precision: 0 },
          border: { display: false }
        }
      }
    };
  };

  // 1. Chart: Release Years Timeline
  useEffect(() => {
    if (!stats || !timelineCanvasRef.current) return undefined;
    const ctx = timelineCanvasRef.current.getContext('2d');
    const { yearBuckets, maxYearCount, minAvgYear, maxAvgYear } = stats;
    if (!yearBuckets || !yearBuckets.length) return undefined;

    const labels = yearBuckets.map(b => b.year);
    const data = yearBuckets.map(b => b.count);

    const backgroundColors = yearBuckets.map(b => {
      if (b.count === 0 || b.avgScore === 0) return 'transparent';
      const ratio = maxAvgYear > minAvgYear ? (b.avgScore - minAvgYear) / (maxAvgYear - minAvgYear) : 1;
      const grad = ctx.createLinearGradient(0, 0, 0, 240);
      if (isDark) {
        if (ratio >= 0.85) {
          grad.addColorStop(0, '#fce8be');
          grad.addColorStop(1, '#f5c78e');
        } else {
          const topAlpha = (0.35 + 0.55 * ratio).toFixed(2);
          const botAlpha = (0.16 + 0.44 * ratio).toFixed(2);
          grad.addColorStop(0, `rgba(245, 199, 142, ${topAlpha})`);
          grad.addColorStop(1, `rgba(214, 168, 117, ${botAlpha})`);
        }
      } else if (ratio >= 0.85) {
        grad.addColorStop(0, '#c58940');
        grad.addColorStop(1, '#9e5e1e');
      } else {
        const topAlpha = (0.28 + 0.62 * ratio).toFixed(2);
        const botAlpha = (0.16 + 0.50 * ratio).toFixed(2);
        grad.addColorStop(0, `rgba(197, 137, 64, ${topAlpha})`);
        grad.addColorStop(1, `rgba(158, 94, 30, ${botAlpha})`);
      }
      return grad;
    });

    const borderColors = yearBuckets.map(b => {
      if (b.count === 0 || b.avgScore === 0) return 'transparent';
      const ratio = maxAvgYear > minAvgYear ? (b.avgScore - minAvgYear) / (maxAvgYear - minAvgYear) : 1;
      if (isDark) {
        if (ratio >= 0.85) return '#ffe2b8';
        return `rgba(245, 199, 142, ${(0.35 + 0.55 * ratio).toFixed(2)})`;
      }
      if (ratio >= 0.85) return '#7c4812';
      return `rgba(197, 137, 64, ${(0.35 + 0.55 * ratio).toFixed(2)})`;
    });

    const options = getCommonOptions(false);
    options.animation = { duration: 950, easing: 'easeOutQuart' };
    options.animations = {
      y: {
        type: 'number',
        easing: 'easeOutQuart',
        duration: 900,
        from: (c) => {
          const yAxis = c.chart?.scales?.y;
          return yAxis ? yAxis.getPixelForValue(0) : 0;
        },
        delay: (c) => (c.type === 'data' && c.mode === 'default') ? c.dataIndex * 20 : 0
      }
    };
    options.scales.x.grid = { display: false };
    options.scales.x.ticks = {
      color: isDark ? '#A1A1AA' : '#71717A',
      font: chartFont,
      autoSkip: true,
      maxTicksLimit: 14,
      maxRotation: 0
    };
    options.scales.y.beginAtZero = true;
    options.scales.y.ticks = {
      color: isDark ? '#A1A1AA' : '#71717A',
      font: chartFont,
      precision: 0,
      stepSize: maxYearCount > 8 ? 2 : 1
    };
    options.plugins.tooltip.callbacks = {
      title: items => `${items[0].label} год выхода`,
      label: context => {
        const b = yearBuckets[context.dataIndex];
        if (!b || b.count === 0) return '0 игр в коллекции';
        const avgText = b.avgScore > 0 ? ` · Оценка: ★ ${b.avgScore.toFixed(1)}` : '';
        return `${formatGameCount(b.count)}${avgText} (${b.percent}% каталога)`;
      },
      afterLabel: context => {
        const b = yearBuckets[context.dataIndex];
        if (!b || b.count === 0) return null;
        const lines = [];
        if (b.games && b.games.length) {
          lines.push(b.games.length <= 3 ? b.games.join(', ') : `${b.games.slice(0, 2).join(', ')} и ещё ${b.games.length - 2}`);
        }
        lines.push('Нажмите, чтобы открыть в каталоге');
        return lines;
      }
    };
    options.interaction = { mode: 'index', intersect: false };
    options.onClick = (_event, elements) => {
      if (elements && elements.length) {
        const b = yearBuckets[elements[0].index];
        if (b && b.year && b.count > 0) handleYearFilterClick(b.year);
      }
    };
    options.onHover = (event, elements) => {
      const canvas = event?.chart?.canvas;
      if (canvas) {
        if (elements && elements.length) {
          const b = yearBuckets[elements[0].index];
          canvas.style.cursor = (b && b.count > 0) ? 'pointer' : 'default';
        } else {
          canvas.style.cursor = 'default';
        }
      }
    };

    const emptyYearPlugin = {
      id: 'emptyYearBlocks',
      afterDatasetDraw(chart) {
        const { ctx: cCtx, scales: { y: yScale } } = chart;
        const meta = chart.getDatasetMeta(0);
        if (!meta || !meta.data) return;

        const isDarkCurrent = isDarkRef.current;
        const activeElements = chart.getActiveElements?.() || [];
        const activeIndex = activeElements.length ? activeElements[0].index : -1;

        meta.data.forEach((bar, index) => {
          const bucket = yearBuckets[index];
          if (!bucket || bucket.count > 0) return;

          const cx = bar.x;
          const basePixel = (bar && typeof bar.base === 'number')
            ? bar.base
            : (yScale ? yScale.getPixelForValue(0) : chart.chartArea.bottom);

          const bw = bar.width > 0 ? Math.max(6, Math.min(8, Math.round(bar.width * 0.55))) : 6;
          const bh = 3.5;
          const x = cx - bw / 2;
          const y = basePixel - bh;
          const isHovered = activeIndex === index;

          cCtx.save();
          cCtx.fillStyle = isHovered
            ? (isDarkCurrent ? '#f5c78e' : '#c58940')
            : (isDarkCurrent ? '#3a3a40' : '#cbd5e1');

          if (cCtx.roundRect) {
            cCtx.beginPath();
            cCtx.roundRect(x, y, bw, bh, 1);
            cCtx.fill();
          } else {
            cCtx.fillRect(x, y, bw, bh);
          }
          cCtx.restore();
        });
      }
    };

    const chart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          data,
          backgroundColor: backgroundColors,
          borderColor: borderColors,
          borderWidth: 1.5,
          borderRadius: 4,
          borderSkipped: false,
          barPercentage: 0.65,
          categoryPercentage: 0.85,
          maxBarThickness: 16
        }]
      },
      options,
      plugins: [emptyYearPlugin]
    });

    timelineChartInstanceRef.current = chart;

    return () => {
      if (chart) chart.destroy();
      timelineChartInstanceRef.current = null;
    };
  }, [stats]);

  // 2. Chart: Rating Donut Chart
  useEffect(() => {
    if (!stats || !ratingCanvasRef.current) return undefined;
    const ctx = ratingCanvasRef.current.getContext('2d');
    if (!ratingDonutBuckets || !ratingDonutBuckets.length) return undefined;

    const labels = ratingDonutBuckets.map(b => b.label);
    const data = ratingDonutBuckets.map(b => b.count);
    const backgroundColors = ratingDonutBuckets.map(b => b.color);

    const tooltipBg = isDark ? 'rgba(24, 24, 27, 0.95)' : 'rgba(255, 255, 255, 0.96)';
    const tooltipText = isDark ? '#F4F4F5' : '#18181B';
    const tooltipBorder = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.10)';

    const chart = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [{
          data,
          backgroundColor: backgroundColors,
          borderColor: isDark ? '#16161a' : '#ffffff',
          borderWidth: 2.5,
          borderRadius: 6,
          spacing: 4,
          hoverOffset: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '67%',
        animation: {
          animateRotate: true,
          animateScale: true,
          duration: 1100,
          easing: 'easeOutQuart'
        },
        onHover: (event, elements) => {
          const canvas = event?.chart?.canvas;
          if (canvas) {
            canvas.style.cursor = elements && elements.length ? 'pointer' : 'default';
          }
          if (elements && elements.length) {
            setHoveredRatingIndex(elements[0].index);
          } else {
            setHoveredRatingIndex(null);
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            titleColor: tooltipText,
            bodyColor: tooltipText,
            borderColor: tooltipBorder,
            borderWidth: 1,
            padding: 9,
            cornerRadius: 8,
            titleFont: { ...chartFont, weight: 700, size: 12 },
            bodyFont: chartFont,
            callbacks: {
              title: items => `Интервал: ${items[0].label}`,
              label: context => {
                const b = ratingDonutBuckets[context.dataIndex];
                if (!b) return '';
                return `${formatGameCount(b.count)} (${b.percent}% каталога)`;
              }
            }
          }
        }
      }
    });

    ratingChartInstanceRef.current = chart;

    return () => {
      if (chart) chart.destroy();
      ratingChartInstanceRef.current = null;
    };
  }, [stats]);

  // 3. Chart: Genres (Horizontal Bars)
  useEffect(() => {
    if (!stats || !genreCanvasRef.current) return undefined;
    const ctx = genreCanvasRef.current.getContext('2d');
    const { genres } = stats;
    if (!genres || !genres.length) return undefined;

    const displayGenres = genres.filter(g => g.count > 0).slice(0, 10);
    if (!displayGenres.length) return undefined;

    const labels = displayGenres.map(g => g.name);
    const data = displayGenres.map(g => g.percent);
    const maxPercent = Math.max(...data);
    const maxX = Math.min(100, Math.ceil((maxPercent + 14) / 10) * 10);

    const backgroundColors = displayGenres.map((g, idx) => {
      const isLeader = idx === 0;
      const grad = ctx.createLinearGradient(0, 0, 500, 0);
      const ratio = maxPercent > 0 ? g.percent / maxPercent : 1;
      if (isDark) {
        if (isLeader) {
          grad.addColorStop(0, '#fce8be');
          grad.addColorStop(1, '#f5c78e');
        } else {
          grad.addColorStop(0, `rgba(214, 168, 117, ${(0.32 + 0.45 * ratio).toFixed(2)})`);
          grad.addColorStop(1, `rgba(245, 199, 142, ${(0.55 + 0.40 * ratio).toFixed(2)})`);
        }
      } else if (isLeader) {
        grad.addColorStop(0, '#e89e47');
        grad.addColorStop(1, '#b36a18');
      } else {
        grad.addColorStop(0, `rgba(197, 137, 64, ${(0.28 + 0.45 * ratio).toFixed(2)})`);
        grad.addColorStop(1, `rgba(158, 94, 30, ${(0.55 + 0.40 * ratio).toFixed(2)})`);
      }
      return grad;
    });

    const borderColors = displayGenres.map((g, idx) => {
      const isLeader = idx === 0;
      const ratio = maxPercent > 0 ? g.percent / maxPercent : 1;
      if (isDark) {
        return isLeader ? '#ffe2b8' : `rgba(245, 199, 142, ${(0.35 + 0.55 * ratio).toFixed(2)})`;
      }
      return isLeader ? '#7c4812' : `rgba(197, 137, 64, ${(0.35 + 0.55 * ratio).toFixed(2)})`;
    });

    const genreBarBadgePlugin = {
      id: 'genreBarBadge',
      afterDatasetDraw(chart) {
        const { ctx: cCtx } = chart;
        const meta = chart.getDatasetMeta(0);
        if (!meta || !meta.data) return;

        meta.data.forEach((bar, index) => {
          const item = displayGenres[index];
          if (!item) return;
          const isLeader = index === 0;
          const x = bar.x;
          const y = bar.y;

          cCtx.save();
          cCtx.font = '700 11px Inter, system-ui, -apple-system, sans-serif';
          cCtx.fillStyle = isLeader
            ? (isDarkRef.current ? '#f5c78e' : '#c58940')
            : (isDarkRef.current ? '#d4d4d8' : '#3f3f46');
          cCtx.textBaseline = 'middle';
          cCtx.fillText(`${item.percent}% · ${formatGameCount(item.count)}`, x + 10, y);
          cCtx.restore();
        });
      }
    };

    const textColor = isDark ? '#A1A1AA' : '#71717A';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)';
    const tooltipBg = isDark ? 'rgba(24, 24, 27, 0.95)' : 'rgba(255, 255, 255, 0.96)';
    const tooltipText = isDark ? '#F4F4F5' : '#18181B';
    const tooltipBorder = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.10)';

    const chart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          data,
          backgroundColor: backgroundColors,
          borderColor: borderColors,
          borderWidth: 1.5,
          borderRadius: 4,
          borderSkipped: false,
          barThickness: 16
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: { left: 4, right: 110, top: 4, bottom: 4 }
        },
        animation: { duration: 950, easing: 'easeOutQuart' },
        animations: {
          x: {
            type: 'number',
            easing: 'easeOutQuart',
            duration: 900,
            from: 0,
            delay: (c) => (c.type === 'data' && c.mode === 'default') ? c.dataIndex * 30 : 0
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            titleColor: tooltipText,
            bodyColor: tooltipText,
            borderColor: tooltipBorder,
            borderWidth: 1,
            padding: 9,
            cornerRadius: 8,
            titleFont: { ...chartFont, weight: 700, size: 12 },
            bodyFont: chartFont,
            callbacks: {
              title: items => `Жанр: ${items[0].label}`,
              label: context => {
                const g = displayGenres[context.dataIndex];
                if (!g) return '';
                return `${g.percent}% библиотеки (${formatGameCount(g.count)})`;
              },
              afterLabel: () => 'Нажмите, чтобы открыть в каталоге'
            }
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            max: maxX,
            grid: { color: gridColor, drawBorder: false },
            ticks: {
              color: textColor,
              font: chartFont,
              stepSize: 20,
              callback: val => `${val}%`
            }
          },
          y: {
            grid: { display: false, drawBorder: false },
            ticks: {
              color: isDark ? '#F4F4F5' : '#18181B',
              font: { ...chartFont, size: 12, weight: 600 }
            }
          }
        },
        onClick: (_event, elements) => {
          if (elements && elements.length) {
            const g = displayGenres[elements[0].index];
            if (g) handleGenreFilterClick(g.name);
          }
        },
        onHover: (event, elements) => {
          const canvas = event?.chart?.canvas;
          if (canvas) {
            canvas.style.cursor = elements && elements.length ? 'pointer' : 'default';
          }
        }
      },
      plugins: [genreBarBadgePlugin]
    });

    genreChartInstanceRef.current = chart;

    return () => {
      if (chart) chart.destroy();
      genreChartInstanceRef.current = null;
    };
  }, [stats]);

  // 4. Chart: Playtime vs Rating (Scatter Plot)
  useEffect(() => {
    if (!stats || !playtimeCanvasRef.current) return undefined;
    const ctx = playtimeCanvasRef.current.getContext('2d');
    const { scatterPlaytimeRating } = stats;

    if (!scatterPlaytimeRating || scatterPlaytimeRating.length === 0) return undefined;

    const textColor = isDark ? '#A1A1AA' : '#71717A';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)';

    const minRating = Math.min(...scatterPlaytimeRating.map(d => d.y));
    const yAxisMin = Math.max(0, Math.floor(minRating) - 1);

    let trendlinePoints = [];
    if (scatterPlaytimeRating.length >= 2) {
      const n = scatterPlaytimeRating.length;
      let sumX = 0;
      let sumY = 0;
      let sumXY = 0;
      let sumX2 = 0;
      let minXVal = Infinity;
      let maxXVal = -Infinity;

      scatterPlaytimeRating.forEach(d => {
        sumX += d.x;
        sumY += d.y;
        sumXY += d.x * d.y;
        sumX2 += d.x * d.x;
        if (d.x < minXVal) minXVal = d.x;
        if (d.x > maxXVal) maxXVal = d.x;
      });

      const denominator = n * sumX2 - sumX * sumX;
      if (Math.abs(denominator) > 0.0001) {
        const m = (n * sumXY - sumX * sumY) / denominator;
        const b = (sumY - m * sumX) / n;

        const yStart = Math.max(0, Math.min(10, m * minXVal + b));
        const yEnd = Math.max(0, Math.min(10, m * maxXVal + b));

        trendlinePoints = [
          { x: minXVal, y: Math.round(yStart * 100) / 100 },
          { x: maxXVal, y: Math.round(yEnd * 100) / 100 }
        ];
      }
    }

    const datasets = [
      {
        type: 'scatter',
        label: 'Игры',
        data: scatterPlaytimeRating,
        backgroundColor: isDark ? 'rgba(245, 199, 142, 0.40)' : 'rgba(197, 137, 64, 0.40)',
        borderColor: isDark ? 'rgba(255, 226, 184, 0.75)' : 'rgba(143, 84, 25, 0.70)',
        borderWidth: 1.2,
        pointRadius: 5,
        pointHoverRadius: 5,
        pointHoverBackgroundColor: isDark ? '#f5c78e' : '#c58940',
        pointHoverBorderColor: isDark ? '#16161a' : '#ffffff',
        pointHoverBorderWidth: 1.5,
        order: 2
      }
    ];

    if (trendlinePoints.length === 2) {
      datasets.push({
        type: 'line',
        label: 'Линия тренда',
        data: trendlinePoints,
        borderColor: isDark ? 'rgba(245, 199, 142, 0.55)' : 'rgba(197, 137, 64, 0.55)',
        borderWidth: 1.5,
        borderDash: [5, 4],
        pointRadius: 0,
        pointHoverRadius: 0,
        fill: false,
        tension: 0,
        order: 1
      });
    }

    const chart = new Chart(ctx, {
      type: 'scatter',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 950, easing: 'easeOutQuart' },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false }
        },
        scales: {
          x: {
            type: 'linear',
            min: 0,
            grid: { color: gridColor, drawBorder: false },
            ticks: {
              color: textColor,
              font: chartFont,
              callback: val => `${val} ч`
            },
            title: {
              display: true,
              text: 'Время прохождения (часы)',
              color: textColor,
              font: { ...chartFont, size: 11, weight: 600 }
            }
          },
          y: {
            type: 'linear',
            min: yAxisMin,
            max: 10,
            grid: { color: gridColor, drawBorder: false },
            ticks: {
              stepSize: 1,
              color: textColor,
              font: chartFont,
              callback: val => val === 10 ? '10.0' : val.toFixed(1)
            },
            title: {
              display: true,
              text: 'Оценка (из 10)',
              color: textColor,
              font: { ...chartFont, size: 11, weight: 600 }
            }
          }
        }
      }
    });

    playtimeChartInstanceRef.current = chart;

    return () => {
      if (chart) chart.destroy();
      playtimeChartInstanceRef.current = null;
    };
  }, [stats]);

  // 6. Chart: Lollipop Chart (Genre / Criteria Ranking)
  useEffect(() => {
    if (!stats || !lollipopCanvasRef.current || !lollipopData || lollipopData.length === 0) {
      if (lollipopChartInstanceRef.current) {
        lollipopChartInstanceRef.current.destroy();
        lollipopChartInstanceRef.current = null;
      }
      return;
    }

    const labels = lollipopData.map(d => d.name);
    const data = lollipopData.map(d => d.avg);

    const eighthItem = lollipopData.length >= 8 ? lollipopData[7] : (lollipopData.length > 0 ? lollipopData[lollipopData.length - 1] : null);
    const eighthScore = eighthItem ? eighthItem.avg : 0;
    const minX = eighthScore > 0 ? Math.max(0, Math.round((eighthScore - 0.5) * 10) / 10) : 0;

    const firstItem = lollipopData.length > 0 ? lollipopData[0] : null;
    const firstScore = firstItem ? firstItem.avg : 10;
    const maxX = firstScore > 0 ? Math.min(10, Math.round((firstScore + 0.5) * 10) / 10) : 10;
    const safeMaxX = Math.max(minX + 0.5, maxX);

    const existingChart = lollipopChartInstanceRef.current;

    if (existingChart && existingChart.ctx && existingChart.canvas === lollipopCanvasRef.current) {
      existingChart.lollipopData = lollipopData;
      existingChart.data.labels = labels;
      existingChart.data.datasets[0].data = data;
      existingChart.data.datasets[0].base = minX;
      if (existingChart.options.scales?.x) {
        existingChart.options.scales.x.min = minX;
        existingChart.options.scales.x.max = safeMaxX;
      }
      existingChart.update();
      return;
    }

    if (existingChart) {
      existingChart.destroy();
      lollipopChartInstanceRef.current = null;
    }

    const ctx = lollipopCanvasRef.current.getContext('2d');
    const textColor = isDark ? '#A1A1AA' : '#71717A';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)';
    const tooltipBg = isDark ? 'rgba(24, 24, 27, 0.95)' : 'rgba(255, 255, 255, 0.96)';
    const tooltipText = isDark ? '#F4F4F5' : '#18181B';
    const tooltipBorder = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.10)';

    const lollipopHeadPlugin = {
      id: 'lollipopHead',
      afterDatasetDraw(chart) {
        const { ctx: chartCtx } = chart;
        const meta = chart.getDatasetMeta(0);
        if (!meta || !meta.data) return;

        const currentData = chart.lollipopData || latestLollipopDataRef.current || [];
        const maxLollipopScore = currentData.length > 0 ? currentData[0].avg : 0;

        meta.data.forEach((bar, index) => {
          const item = currentData[index];
          if (!item) return;
          const isLeader = Math.abs(item.avg - maxLollipopScore) < 0.001;
          const x = bar.x;
          const y = bar.y;

          chartCtx.save();
          if (isLeader) {
            chartCtx.shadowColor = isDarkRef.current ? 'rgba(245, 199, 142, 0.65)' : 'rgba(197, 137, 64, 0.45)';
            chartCtx.shadowBlur = 10;
          }
          chartCtx.beginPath();
          chartCtx.arc(x, y, 6, 0, Math.PI * 2);
          chartCtx.fillStyle = isLeader ? (isDarkRef.current ? '#f5c78e' : '#c58940') : (isDarkRef.current ? '#e4e4e7' : '#27272a');
          chartCtx.fill();

          chartCtx.lineWidth = 2;
          chartCtx.strokeStyle = isLeader ? (isDarkRef.current ? '#ffe2b8' : '#8f5419') : (isDarkRef.current ? '#18181b' : '#ffffff');
          chartCtx.stroke();
          chartCtx.restore();

          chartCtx.save();
          chartCtx.font = '700 11px Inter, system-ui, -apple-system, sans-serif';
          chartCtx.fillStyle = isLeader ? (isDarkRef.current ? '#f5c78e' : '#c58940') : (isDarkRef.current ? '#d4d4d8' : '#3f3f46');
          chartCtx.textBaseline = 'middle';

          const xAxis = chart.scales?.x;
          const currentVal = xAxis ? xAxis.getValueForPixel(x) : item.avg;
          const displayScore = (typeof currentVal === 'number' && !isNaN(currentVal) && isFinite(currentVal))
            ? Math.min(10, Math.max(0, currentVal)).toFixed(1)
            : item.avg.toFixed(1);

          chartCtx.fillText(displayScore, x + 11, y);
          chartCtx.restore();
        });
      },
      afterRender(chart) {
        chart._hasRendered = true;
      }
    };

    const chart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          data,
          base: minX,
          barThickness: 18,
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          borderWidth: 0,
          hoverBackgroundColor: 'transparent',
          hoverBorderColor: 'transparent',
          hoverBorderWidth: 0
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: { left: 4, right: 36, top: 4, bottom: 6 }
        },
        animation: { duration: 750, easing: 'easeOutQuart' },
        animations: {
          x: {
            type: 'number',
            easing: 'easeOutQuart',
            duration: 750,
            from: (context) => {
              if (!context.chart._hasRendered) {
                const xAxis = context.chart?.scales?.x;
                return xAxis ? xAxis.getPixelForValue(minX) : undefined;
              }
              return undefined;
            },
            delay: (context) => (!context.chart._hasRendered && context.type === 'data') ? context.dataIndex * 35 : 0
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            titleColor: tooltipText,
            bodyColor: tooltipText,
            borderColor: tooltipBorder,
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8,
            titleFont: { ...chartFont, weight: 700, size: 12 },
            bodyFont: chartFont,
            callbacks: {
              title: items => `Жанр: ${items[0].label}`,
              label: context => {
                const currentData = chart.lollipopData || latestLollipopDataRef.current || [];
                const item = currentData[context.dataIndex];
                if (!item) return '';
                const activeKey = activeCriterionRef.current;
                const critObj = STATS_CRITERIA.find(c => c.key === activeKey);
                const critName = critObj ? critObj.label : activeKey;
                return `Средний балл (${critName}): ${item.avg.toFixed(1)} / 10 (${formatGameCount(item.count)})`;
              }
            }
          }
        },
        scales: {
          x: {
            min: minX,
            max: safeMaxX,
            grid: { color: gridColor, drawBorder: false },
            ticks: {
              color: textColor,
              font: chartFont,
              callback: val => val.toFixed(1)
            }
          },
          y: {
            grid: { display: false, drawBorder: false },
            ticks: {
              color: textColor,
              font: { ...chartFont, size: 11, weight: 600 }
            }
          }
        }
      },
      plugins: [lollipopHeadPlugin]
    });

    chart.lollipopData = lollipopData;
    lollipopChartInstanceRef.current = chart;
  }, [stats, lollipopData]);

  // 7. Instant Theme Synchronization
  useEffect(() => {
    if (!stats) return;

    const textColor = isDark ? '#A1A1AA' : '#71717A';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)';
    const tooltipBg = isDark ? 'rgba(24, 24, 27, 0.95)' : 'rgba(255, 255, 255, 0.96)';
    const tooltipText = isDark ? '#F4F4F5' : '#18181B';
    const tooltipBorder = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.10)';

    const tl = timelineChartInstanceRef.current;
    if (tl && stats.yearBuckets && stats.yearBuckets.length) {
      const { yearBuckets, maxAvgYear, minAvgYear } = stats;
      tl.data.datasets[0].backgroundColor = yearBuckets.map(b => {
        if (b.count === 0 || b.avgScore === 0) return 'transparent';
        const ratio = maxAvgYear > minAvgYear ? (b.avgScore - minAvgYear) / (maxAvgYear - minAvgYear) : 1;
        const grad = tl.ctx.createLinearGradient(0, 0, 0, 240);
        if (isDark) {
          if (ratio >= 0.85) { grad.addColorStop(0, '#fce8be'); grad.addColorStop(1, '#f5c78e'); }
          else {
            grad.addColorStop(0, `rgba(245, 199, 142, ${(0.35 + 0.55 * ratio).toFixed(2)})`);
            grad.addColorStop(1, `rgba(214, 168, 117, ${(0.16 + 0.44 * ratio).toFixed(2)})`);
          }
        } else if (ratio >= 0.85) {
          grad.addColorStop(0, '#c58940');
          grad.addColorStop(1, '#9e5e1e');
        } else {
          grad.addColorStop(0, `rgba(197, 137, 64, ${(0.28 + 0.62 * ratio).toFixed(2)})`);
          grad.addColorStop(1, `rgba(158, 94, 30, ${(0.16 + 0.50 * ratio).toFixed(2)})`);
        }
        return grad;
      });
      tl.data.datasets[0].borderColor = yearBuckets.map(b => {
        if (b.count === 0 || b.avgScore === 0) return 'transparent';
        const ratio = maxAvgYear > minAvgYear ? (b.avgScore - minAvgYear) / (maxAvgYear - minAvgYear) : 1;
        if (isDark) return ratio >= 0.85 ? '#ffe2b8' : `rgba(245, 199, 142, ${(0.35 + 0.55 * ratio).toFixed(2)})`;
        return ratio >= 0.85 ? '#7c4812' : `rgba(197, 137, 64, ${(0.35 + 0.55 * ratio).toFixed(2)})`;
      });
      if (tl.options.scales?.x?.ticks) tl.options.scales.x.ticks.color = textColor;
      if (tl.options.scales?.y?.ticks) tl.options.scales.y.ticks.color = textColor;
      if (tl.options.scales?.y?.grid) tl.options.scales.y.grid.color = gridColor;
      if (tl.options.plugins?.tooltip) {
        tl.options.plugins.tooltip.backgroundColor = tooltipBg;
        tl.options.plugins.tooltip.titleColor = tooltipText;
        tl.options.plugins.tooltip.bodyColor = tooltipText;
        tl.options.plugins.tooltip.borderColor = tooltipBorder;
      }
      tl.update('none');
    }

    const rChart = ratingChartInstanceRef.current;
    if (rChart && ratingDonutBuckets && ratingDonutBuckets.length) {
      rChart.data.datasets[0].backgroundColor = ratingDonutBuckets.map(b => b.color);
      rChart.data.datasets[0].borderColor = isDark ? '#16161a' : '#ffffff';
      if (rChart.options.plugins?.tooltip) {
        rChart.options.plugins.tooltip.backgroundColor = tooltipBg;
        rChart.options.plugins.tooltip.titleColor = tooltipText;
        rChart.options.plugins.tooltip.bodyColor = tooltipText;
        rChart.options.plugins.tooltip.borderColor = tooltipBorder;
      }
      rChart.update('none');
    }

    const gChart = genreChartInstanceRef.current;
    if (gChart && stats.genres && stats.genres.length) {
      const displayGenres = stats.genres.filter(g => g.count > 0).slice(0, 10);
      const maxPercent = Math.max(...displayGenres.map(g => g.percent));
      gChart.data.datasets[0].backgroundColor = displayGenres.map((g, idx) => {
        const isLeader = idx === 0;
        const grad = gChart.ctx.createLinearGradient(0, 0, 500, 0);
        const ratio = maxPercent > 0 ? g.percent / maxPercent : 1;
        if (isDark) {
          if (isLeader) { grad.addColorStop(0, '#fce8be'); grad.addColorStop(1, '#f5c78e'); }
          else {
            grad.addColorStop(0, `rgba(214, 168, 117, ${(0.32 + 0.45 * ratio).toFixed(2)})`);
            grad.addColorStop(1, `rgba(245, 199, 142, ${(0.55 + 0.40 * ratio).toFixed(2)})`);
          }
        } else if (isLeader) {
          grad.addColorStop(0, '#e89e47');
          grad.addColorStop(1, '#b36a18');
        } else {
          grad.addColorStop(0, `rgba(197, 137, 64, ${(0.28 + 0.45 * ratio).toFixed(2)})`);
          grad.addColorStop(1, `rgba(158, 94, 30, ${(0.55 + 0.40 * ratio).toFixed(2)})`);
        }
        return grad;
      });
      gChart.data.datasets[0].borderColor = displayGenres.map((g, idx) => {
        const isLeader = idx === 0;
        const ratio = maxPercent > 0 ? g.percent / maxPercent : 1;
        if (isDark) return isLeader ? '#ffe2b8' : `rgba(245, 199, 142, ${(0.35 + 0.55 * ratio).toFixed(2)})`;
        return isLeader ? '#7c4812' : `rgba(197, 137, 64, ${(0.35 + 0.55 * ratio).toFixed(2)})`;
      });
      if (gChart.options.scales?.x?.ticks) gChart.options.scales.x.ticks.color = textColor;
      if (gChart.options.scales?.x?.grid) gChart.options.scales.x.grid.color = gridColor;
      if (gChart.options.scales?.y?.ticks) gChart.options.scales.y.ticks.color = isDark ? '#F4F4F5' : '#18181B';
      if (gChart.options.plugins?.tooltip) {
        gChart.options.plugins.tooltip.backgroundColor = tooltipBg;
        gChart.options.plugins.tooltip.titleColor = tooltipText;
        gChart.options.plugins.tooltip.bodyColor = tooltipText;
        gChart.options.plugins.tooltip.borderColor = tooltipBorder;
      }
      gChart.update('none');
    }

    const pChart = playtimeChartInstanceRef.current;
    if (pChart && pChart.data?.datasets?.[0]) {
      pChart.data.datasets[0].backgroundColor = isDark ? 'rgba(245, 199, 142, 0.40)' : 'rgba(197, 137, 64, 0.40)';
      pChart.data.datasets[0].borderColor = isDark ? 'rgba(255, 226, 184, 0.75)' : 'rgba(143, 84, 25, 0.70)';
      pChart.data.datasets[0].pointHoverBackgroundColor = isDark ? '#f5c78e' : '#c58940';
      pChart.data.datasets[0].pointHoverBorderColor = isDark ? '#16161a' : '#ffffff';
      if (pChart.data.datasets[1]) {
        pChart.data.datasets[1].borderColor = isDark ? 'rgba(245, 199, 142, 0.55)' : 'rgba(197, 137, 64, 0.55)';
      }
      if (pChart.options.scales?.x?.ticks) pChart.options.scales.x.ticks.color = textColor;
      if (pChart.options.scales?.x?.grid) pChart.options.scales.x.grid.color = gridColor;
      if (pChart.options.scales?.x?.title) pChart.options.scales.x.title.color = textColor;
      if (pChart.options.scales?.y?.ticks) pChart.options.scales.y.ticks.color = textColor;
      if (pChart.options.scales?.y?.grid) pChart.options.scales.y.grid.color = gridColor;
      if (pChart.options.scales?.y?.title) pChart.options.scales.y.title.color = textColor;
      if (pChart.options.plugins?.tooltip) {
        pChart.options.plugins.tooltip.enabled = false;
      }
      pChart.update('none');
    }

    const lol = lollipopChartInstanceRef.current;
    if (lol && lol.data?.datasets?.[0]) {
      lol.data.datasets[0].backgroundColor = 'transparent';
      lol.data.datasets[0].borderColor = 'transparent';
      lol.data.datasets[0].borderWidth = 0;
      lol.data.datasets[0].hoverBackgroundColor = 'transparent';
      lol.data.datasets[0].hoverBorderColor = 'transparent';
      lol.data.datasets[0].hoverBorderWidth = 0;
      if (lol.options.scales?.x?.ticks) lol.options.scales.x.ticks.color = textColor;
      if (lol.options.scales?.x?.grid) lol.options.scales.x.grid.color = gridColor;
      if (lol.options.scales?.y?.ticks) lol.options.scales.y.ticks.color = textColor;
      if (lol.options.plugins?.tooltip) {
        lol.options.plugins.tooltip.backgroundColor = tooltipBg;
        lol.options.plugins.tooltip.titleColor = tooltipText;
        lol.options.plugins.tooltip.bodyColor = tooltipText;
        lol.options.plugins.tooltip.borderColor = tooltipBorder;
      }
      lol.update('none');
    }
  }, [isDark]);

  const handleRatingItemEnter = (index) => {
    setHoveredRatingIndex(index);
    if (ratingChartInstanceRef.current && ratingDonutBuckets && ratingDonutBuckets.length) {
      if (index !== null && index < ratingDonutBuckets.length) {
        ratingChartInstanceRef.current.setActiveElements([{ datasetIndex: 0, index }]);
        ratingChartInstanceRef.current.tooltip.setActiveElements([{ datasetIndex: 0, index }], { x: 0, y: 0 });
        ratingChartInstanceRef.current.update('none');
      }
    }
  };

  const handleRatingItemLeave = () => {
    setHoveredRatingIndex(null);
    if (ratingChartInstanceRef.current) {
      ratingChartInstanceRef.current.setActiveElements([]);
      ratingChartInstanceRef.current.tooltip.setActiveElements([], { x: 0, y: 0 });
      ratingChartInstanceRef.current.update('none');
    }
  };

  const handleDownloadShareCard = () => {
    if (!stats) return;
    try {
      const portrait = generateGamerPortrait(stats);
      const canvas = drawShareCardCanvas(stats, catalogProfile, portrait);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const username = catalogProfile?.username || (new URLSearchParams(window.location.search).get('profile') || 'zvux');
        a.href = url;
        a.download = `zvuxgg-stats-${username}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch (e) {
      console.error('Download share card error:', e);
    }
  };

  const renderThemeToggle = (idSuffix = '') => (
    <label
      htmlFor={`themeToggleStats${idSuffix}`}
      className="themeToggle st-sunMoonThemeToggleBtn"
      title={isDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
      aria-label={isDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
    >
      <input
        type="checkbox"
        id={`themeToggleStats${idSuffix}`}
        className="themeToggleInput"
        tabIndex={0}
        onChange={toggleTheme}
        checked={!isDark}
      />
      <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" stroke="none">
        <mask id={`moon-mask-stats${idSuffix}`}>
          <rect x="0" y="0" width="20" height="20" fill="white" />
          <circle cx="11" cy="3" r="8" fill="black" />
        </mask>
        <circle className="sunMoon" cx="10" cy="10" r="8" mask={`url(#moon-mask-stats${idSuffix})`} />
        <g>
          <line className="sunRay" x1="16.8" y1="10" x2="19.2" y2="10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <line className="sunRay sunRay2" x1="13.4" y1="15.8888" x2="14.6" y2="17.9672" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <line className="sunRay sunRay3" x1="6.6" y1="15.8888" x2="5.4" y2="17.9672" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <line className="sunRay sunRay4" x1="3.2" y1="10" x2="0.8" y2="10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <line className="sunRay sunRay5" x1="6.6" y1="4.211" x2="5.4" y2="2.1326" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <line className="sunRay sunRay6" x1="13.4" y1="4.211" x2="14.6" y2="2.1326" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      </svg>
    </label>
  );

  const MIN_GAMES_REQUIRED = 3;

  if (!sessionUserId && !catalogProfile) {
    return (
      <MotionConfig reducedMotion="user">
        <main className="stats-page">
          <div className="stats-container">
            <header className="stats-topbar">
              <div className="stats-topbar-left">
                <a href={backUrl} className="stats-back-btn" title="Вернуться в каталог">
                  <span>←</span>
                  <span>В каталог</span>
                </a>
                <div className="stats-title-group">
                  <h1 className="stats-title">Статистика библиотеки</h1>
                </div>
              </div>
              <div className="stats-topbar-right">
                {renderThemeToggle('-empty')}
              </div>
            </header>
            <div className="stats-empty-state stats-insufficient-state">
              <div className="stats-empty-badge">Каталог не выбран</div>
              <div className="stats-empty-icon">📊</div>
              <h2 className="stats-empty-title">Войдите в аккаунт для просмотра аналитики</h2>
              <p className="stats-empty-desc">
                У каждого пользователя свой личный каталог. Войдите в аккаунт или выберите библиотеку других пользователей через каталог.
              </p>
              <div style={{ marginTop: '20px' }}>
                <a href={backUrl} className="stats-empty-action-btn">
                  Вернуться в каталог
                </a>
              </div>
            </div>
          </div>
        </main>
      </MotionConfig>
    );
  }

  if (!games || games.length === 0) {
    return (
      <MotionConfig reducedMotion="user">
        <main className="stats-page">
          <div className="stats-container">
            <header className="stats-topbar">
              <div className="stats-topbar-left">
                <a href={backUrl} className="stats-back-btn" title="Вернуться в каталог">
                  <span>←</span>
                  <span>В каталог</span>
                </a>
                <div className="stats-title-group">
                  <h1 className="stats-title">Статистика библиотеки</h1>
                </div>
              </div>
              <div className="stats-topbar-right">
                {renderThemeToggle('-empty')}
              </div>
            </header>
            <div className="stats-empty-state">
              <div className="stats-empty-icon">📊</div>
              <h2 className="stats-empty-title">В библиотеке пока нет игр</h2>
              <p className="stats-empty-desc">
                Добавьте хотя бы несколько игр в каталог, чтобы сформировать графики, аналитику и жанровую диаграмму.
              </p>
              <div style={{ marginTop: '20px' }}>
                <a href={backUrl} className="stats-empty-action-btn">
                  Перейти в каталог
                </a>
              </div>
            </div>
          </div>
        </main>
      </MotionConfig>
    );
  }

  if (games.length < MIN_GAMES_REQUIRED) {
    const needed = MIN_GAMES_REQUIRED - games.length;
    return (
      <MotionConfig reducedMotion="user">
        <main className="stats-page">
          <div className="stats-container">
            <header className="stats-topbar">
              <div className="stats-topbar-left">
                <a href={backUrl} className="stats-back-btn" title="Вернуться в каталог">
                  <span>←</span>
                  <span>В каталог</span>
                </a>
                <div className="stats-title-group">
                  <h1 className="stats-title">Статистика библиотеки</h1>
                  <div className="stats-subtitle">
                    {formatGameCount(games.length)} · недостаточно данных для полной аналитики
                  </div>
                </div>
              </div>
              <div className="stats-topbar-right">
                {renderThemeToggle('-empty')}
              </div>
            </header>
            <div className="stats-empty-state stats-insufficient-state">
              <div className="stats-empty-badge">Недостаточно данных</div>
              <div className="stats-empty-icon">📈</div>
              <h2 className="stats-empty-title">
                Добавьте {formatPluralGames(needed)}, чтобы построить график
              </h2>
              <p className="stats-empty-desc">
                Для расчета распределения оценок, хронологической шкалы релизов и кольцевой диаграммы жанров необходимо минимум 3 игры в каталоге.
              </p>
              <div className="stats-empty-progress-wrap">
                <div className="stats-empty-progress-bar">
                  <div
                    className="stats-empty-progress-fill"
                    style={{ width: `${(games.length / MIN_GAMES_REQUIRED) * 100}%` }}
                  />
                </div>
                <span className="stats-empty-progress-text">
                  {games.length} из {MIN_GAMES_REQUIRED} игр добавлено
                </span>
              </div>
              <div style={{ marginTop: '20px' }}>
                <a href={backUrl} className="stats-empty-action-btn">
                  Добавить игры в каталог
                </a>
              </div>
            </div>
          </div>
        </main>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <main className="stats-page">
        <div className="stats-container">
          <header className="stats-topbar">
            <div className="stats-topbar-left">
              <a href={backUrl} className="stats-back-btn" title="Вернуться в каталог">
                <span>←</span>
                <span>В каталог</span>
              </a>
              <div className="stats-title-group">
                <h1 className="stats-title">
                  {catalogProfile
                    ? `Статистика @${catalogProfile.username}`
                    : 'Статистика библиотеки'}
                </h1>
                <div className="stats-subtitle">
                  {formatGameCount(stats.totalGames)} · аналитика коллекции
                </div>
              </div>
            </div>
            <div className="stats-topbar-right">
              <button
                type="button"
                className="stats-share-btn"
                style={{
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  boxShadow: 'none',
                  color: isDark ? 'var(--text-dark, #e8e6e1)' : 'var(--text-light, #2c2b29)'
                }}
                title="Скачать карточку статистики"
                aria-label="Скачать карточку статистики"
                onClick={handleDownloadShareCard}
              >
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3v11" />
                  <path d="m7 9 5 5 5-5" />
                  <path d="M5 20h14" />
                </svg>
              </button>
              {renderThemeToggle()}
            </div>
          </header>

          <section
            className="stats-hero-card"
            aria-label="Сводная статистика библиотеки"
            ref={heroGlowRef}
            onPointerMove={handleHeroPointerMove}
            onPointerLeave={handleHeroPointerLeave}
          >
            <div className="stats-hero-glow" aria-hidden="true" />
            <div className="stats-hero-content">
              <div className="stats-hero-hours-group">
                <div className="stats-hero-stat-primary">
                  <div className="stats-hero-badge">
                    <span className="stats-hero-badge-icon">⏱</span>
                    <span>Игровое время</span>
                  </div>
                  <div className="stats-hero-hours-large">
                    <AnimatedCounter value={stats.totalHours} />
                    <span className="stats-hero-unit">ч</span>
                  </div>
                  <div className="stats-hero-hours-label">
                    всего часов в играх библиотеки
                  </div>
                </div>
              </div>

              <div className="stats-hero-metrics-group">
                <div className="stats-hero-metric-cell">
                  <div className="stats-hero-cell-header">
                    <span className="stats-hero-cell-icon" aria-hidden="true">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="3" y="3" width="18" height="18" rx="4" />
                        <circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" />
                        <circle cx="16" cy="8" r="1.1" fill="currentColor" stroke="none" />
                        <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
                        <circle cx="8" cy="16" r="1.1" fill="currentColor" stroke="none" />
                        <circle cx="16" cy="16" r="1.1" fill="currentColor" stroke="none" />
                      </svg>
                    </span>
                    <span className="stats-hero-cell-title">Игр в библиотеке</span>
                  </div>
                  <div className="stats-hero-cell-value">
                    <AnimatedCounter value={stats.totalGames} />
                  </div>
                  <div className="stats-hero-cell-desc">
                    в личной коллекции
                  </div>
                </div>

                <div className="stats-hero-metric-cell">
                  <div className="stats-hero-cell-header">
                    <span className="stats-hero-cell-icon">★</span>
                    <span className="stats-hero-cell-title">Средняя оценка</span>
                  </div>
                  <div className="stats-hero-cell-value">
                    <AnimatedCounter value={stats.avgRating} decimals={1} />
                    <span className="stats-hero-cell-denom">/10</span>
                  </div>
                  <div className="stats-hero-cell-desc">
                    по 7 критериям качества
                  </div>
                </div>

                <div className="stats-hero-metric-cell">
                  <div className="stats-hero-cell-header">
                    <span className="stats-hero-cell-icon">⏱</span>
                    <span className="stats-hero-cell-title">В среднем на игру</span>
                  </div>
                  <div className="stats-hero-cell-value">
                    <AnimatedCounter value={stats.avgPlaytime} />
                    <span className="stats-hero-cell-denom">ч</span>
                  </div>
                  <div className="stats-hero-cell-desc">
                    на одно прохождение
                  </div>
                </div>

                <div className="stats-hero-metric-cell">
                  <div className="stats-hero-cell-header">
                    <span className="stats-hero-cell-icon">🗓</span>
                    <span className="stats-hero-cell-title">Охват релизов</span>
                  </div>
                  <div className="stats-hero-cell-value stats-hero-cell-years">
                    {stats.minYear && stats.maxYear ? `${stats.minYear} – ${stats.maxYear}` : '—'}
                  </div>
                  <div className="stats-hero-cell-desc">
                    {stats.minYear && stats.maxYear
                      ? formatYearsSpan(stats.maxYear - stats.minYear + 1)
                      : 'период релизов'}
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="stats-charts-grid">
            <div className="stats-chart-card">
              <div className="stats-chart-header">
                <div className="stats-chart-info">
                  <h2 className="stats-chart-title">Хронология релизов</h2>
                  <p className="stats-chart-subtitle">
                    {stats.minYear && stats.maxYear
                      ? `Игры от ${stats.minYear} до ${stats.maxYear} года`
                      : 'Распределение игр по годам выпуска'}
                  </p>
                </div>
                {stats.peakYearsText && (
                  <span className="stats-accent-pill">
                    {stats.peakYearsText}
                  </span>
                )}
              </div>
              <div className="stats-canvas-wrap timeline-wrap">
                {stats.yearBuckets && stats.yearBuckets.length > 0 ? (
                  <canvas ref={timelineCanvasRef} />
                ) : (
                  <div className="stats-chart-empty">
                    <span className="stats-chart-empty-icon">🗓</span>
                    <span>Года выхода игр не указаны</span>
                  </div>
                )}
              </div>
              <div className="stats-timeline-legend-row">
                <span className="stats-timeline-tip">Нажмите на столбик, чтобы открыть игры в каталоге</span>
                <span className="stats-timeline-legend">
                  оценка ниже
                  <span className="stats-timeline-gradient-bar" />
                  выше
                </span>
              </div>
            </div>

            <div className="stats-chart-card">
              <div className="stats-chart-header">
                <div className="stats-chart-info">
                  <h2 className="stats-chart-title">Рейтинг игр</h2>
                  <p className="stats-chart-subtitle">Как вы оцениваете игры чаще всего</p>
                </div>
                {stats.peakRatingText && (
                  <span className="stats-accent-pill">
                    {stats.peakRatingText}
                  </span>
                )}
              </div>

              {ratingDonutBuckets.length > 0 ? (
                <div className="stats-rating-donut-layout">
                  <div className="stats-rating-donut-container">
                    <canvas ref={ratingCanvasRef} />
                    <div className="stats-rating-donut-center" aria-hidden="true">
                      <div className="stats-rating-donut-val">
                        {hoveredRatingIndex !== null && ratingDonutBuckets[hoveredRatingIndex]
                          ? `${ratingDonutBuckets[hoveredRatingIndex].percent}%`
                          : stats.avgRating}
                      </div>
                      <div className="stats-rating-donut-lbl">
                        {hoveredRatingIndex !== null && ratingDonutBuckets[hoveredRatingIndex]
                          ? ratingDonutBuckets[hoveredRatingIndex].label
                          : 'средняя оценка'}
                      </div>
                    </div>
                  </div>
                  <div className="stats-rating-donut-legend">
                    {ratingDonutBuckets.map((seg, i) => {
                      const isHovered = hoveredRatingIndex === i;
                      return (
                        <div
                          key={seg.label}
                          className={`stats-rating-donut-row ${isHovered ? 'active' : ''}`}
                          onMouseEnter={() => handleRatingItemEnter(i)}
                          onMouseLeave={handleRatingItemLeave}
                        >
                          <span
                            className="stats-rating-donut-dot"
                            style={{ background: seg.color }}
                          />
                          <span className="stats-rating-donut-range">{seg.label}</span>
                          <span className="stats-rating-donut-count">{formatGameCount(seg.count)}</span>
                          <span className="stats-rating-donut-pct">{seg.percent}%</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="stats-chart-empty">
                  <span className="stats-chart-empty-icon">★</span>
                  <span>Нет игр с оценками для построения графика</span>
                </div>
              )}
            </div>

            <div className="stats-chart-card full-width">
              <div className="stats-chart-header">
                <div className="stats-chart-info">
                  <h2 className="stats-chart-title">Процент игр по жанрам</h2>
                  <p className="stats-chart-subtitle">
                    Какие жанры преобладают в вашей библиотеке и сколько игр в каждом жанре
                  </p>
                </div>
                {stats.topGenresText && (
                  <span className="stats-accent-pill">
                    {stats.topGenresText}
                  </span>
                )}
              </div>

              <div className="stats-canvas-wrap genre-bars-wrap">
                {stats.genres && stats.genres.length > 0 ? (
                  <canvas ref={genreCanvasRef} />
                ) : (
                  <div className="stats-chart-empty">
                    <span className="stats-chart-empty-icon">🎮</span>
                    <span>Жанры пока не указаны</span>
                  </div>
                )}
              </div>
              <div className="stats-timeline-legend-row">
                <span className="stats-timeline-tip">Нажмите на полосу жанра, чтобы открыть игры в каталоге</span>
                <span className="stats-timeline-legend">
                  меньше
                  <span className="stats-timeline-gradient-bar" />
                  больше
                </span>
              </div>
            </div>

            <div className="stats-chart-card full-width">
              <div className="stats-chart-header">
                <div className="stats-chart-info">
                  <h2 className="stats-chart-title">Оценка жанров по критериям</h2>
                  <p className="stats-chart-subtitle">
                    Посмотрите, какие жанры лидируют по общей оценке и по отдельным критериям качества
                  </p>
                </div>
                {topLollipopText && (
                  <span className="stats-accent-pill">
                    {topLollipopText}
                  </span>
                )}
              </div>

              <div className="stats-lollipop-dock-wrap">
                <div className="stats-criteria-dock" role="toolbar" aria-label="Выбор критерия для графика">
                  <div className="stats-criteria-dock-track">
                    {STATS_CRITERIA.map(c => {
                      const isActive = lollipopCriterion === c.key;
                      return (
                        <button
                          key={c.key}
                          type="button"
                          className={`stats-criteria-dock-btn ${isActive ? 'active' : ''}`}
                          onClick={() => setLollipopCriterion(c.key)}
                          aria-pressed={isActive}
                          title={c.key === 'overall' ? 'Показать среднюю общую оценку по всем 7 критериям' : `Показать оценки по критерию: ${c.label}`}
                        >
                          {isActive && (
                            <motion.div
                              layoutId="statsCriteriaIndicator"
                              className="stats-criteria-dock-indicator"
                              transition={{
                                type: 'spring',
                                stiffness: 420,
                                damping: 32
                              }}
                            />
                          )}
                          <span className="stats-criteria-dock-text">{c.short}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="stats-canvas-wrap lollipop-wrap">
                {lollipopData.length > 0 ? (
                  <canvas ref={lollipopCanvasRef} />
                ) : (
                  <div className="stats-chart-empty">
                    <span className="stats-chart-empty-icon">🍭</span>
                    <span>Недостаточно оценок по данному критерию</span>
                  </div>
                )}
              </div>
            </div>

            <div className="stats-chart-card">
              <div className="stats-chart-header">
                <div className="stats-chart-info">
                  <h2 className="stats-chart-title">Время прохождения и оценка</h2>
                  <p className="stats-chart-subtitle">Связь между продолжительностью игры и итоговой оценкой. 1 круг = 1 игра</p>
                </div>
              </div>
              <div className="stats-canvas-wrap scatter-wrap">
                {stats.scatterPlaytimeRating && stats.scatterPlaytimeRating.length > 0 ? (
                  <canvas ref={playtimeCanvasRef} />
                ) : (
                  <div className="stats-chart-empty">
                    <span className="stats-chart-empty-icon">⏱</span>
                    <span>Время прохождения пока не указано</span>
                  </div>
                )}
              </div>
            </div>

            <div className="stats-chart-card">
              <div className="stats-chart-header">
                <div className="stats-chart-info">
                  <h2 className="stats-chart-title">Профиль критериев</h2>
                  <p className="stats-chart-subtitle">
                    {criteriaDeviationData
                      ? `Показывает отклонение средней оценки по каждому критерию от вашей общей средней оценки ${criteriaDeviationData.baseAvg}`
                      : 'Чем критерий отличается от вашей средней оценки'}
                  </p>
                </div>
                {criteriaDeviationData && criteriaDeviationData.pillText && (
                  <span className="stats-accent-pill">
                    {criteriaDeviationData.pillText}
                  </span>
                )}
              </div>

              {criteriaDeviationData && criteriaDeviationData.items.length > 0 ? (
                <div className="stats-deviation-wrap">
                  <div className="stats-deviation-table">
                    <div className="stats-deviation-grid-bg" aria-hidden="true">
                      <div className="stats-deviation-gl" style={{ left: '0%' }} />
                      <div className="stats-deviation-gl" style={{ left: '25%' }} />
                      <div className="stats-deviation-gl center-line" style={{ left: '50%' }} />
                      <div className="stats-deviation-gl" style={{ left: '75%' }} />
                      <div className="stats-deviation-gl" style={{ left: '100%' }} />
                    </div>

                    {criteriaDeviationData.items.map((item) => {
                      const absDiff = Math.abs(item.diff);
                      const barWidth = Math.min(36, (absDiff / criteriaDeviationData.maxRange) * 50);
                      const isPos = item.diff > 0;
                      const isNeg = item.diff < 0;

                      const barStyle = isPos
                        ? { left: '50%', width: `${barWidth}%` }
                        : isNeg
                          ? { right: '50%', width: `${barWidth}%` }
                          : { left: '50%', width: '0%' };

                      const valStyle = isPos
                        ? { left: `calc(${50 + barWidth}% + 8px)` }
                        : isNeg
                          ? { right: `calc(${50 + barWidth}% + 8px)` }
                          : { left: 'calc(50% + 8px)' };

                      const valText = isPos
                        ? `+${item.diff.toFixed(1)}`
                        : isNeg
                          ? `−${absDiff.toFixed(1)}`
                          : '0.0';

                      return (
                        <div key={item.key} className="stats-deviation-row">
                          <div className="stats-deviation-nm">{item.label}</div>
                          <div className="stats-deviation-track">
                            <div
                              className={`stats-deviation-bar ${isPos ? 'positive' : isNeg ? 'negative' : ''}`}
                              style={barStyle}
                            />
                            <div
                              className={`stats-deviation-val ${isPos ? 'positive' : isNeg ? 'negative' : ''}`}
                              style={valStyle}
                            >
                              {valText}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="stats-deviation-axis" aria-hidden="true">
                    <div />
                    <div className="stats-deviation-axis-marks">
                      <span className="stats-deviation-axis-mark" style={{ left: '0%' }}>
                        −{criteriaDeviationData.maxRange.toFixed(1)}
                      </span>
                      <span className="stats-deviation-axis-mark" style={{ left: '25%' }}>
                        −{criteriaDeviationData.halfRange.toFixed(1)}
                      </span>
                      <span className="stats-deviation-axis-mark center" style={{ left: '50%' }}>
                        {criteriaDeviationData.baseAvg}
                      </span>
                      <span className="stats-deviation-axis-mark" style={{ left: '75%' }}>
                        +{criteriaDeviationData.halfRange.toFixed(1)}
                      </span>
                      <span className="stats-deviation-axis-mark" style={{ left: '100%' }}>
                        +{criteriaDeviationData.maxRange.toFixed(1)}
                      </span>
                    </div>
                  </div>

                  <div className="stats-deviation-footer">
                    <span className="stats-deviation-legend-item">
                      <span className="stats-deviation-legend-dot pos" />
                      выше средней
                    </span>
                    <span className="stats-deviation-legend-item">
                      <span className="stats-deviation-legend-dot neg" />
                      ниже средней
                    </span>
                  </div>
                </div>
              ) : (
                <div className="stats-chart-empty">
                  <span className="stats-chart-empty-icon">🎯</span>
                  <span>Критерии оценки пока не заполнены</span>
                </div>
              )}
            </div>

            {stats.allDevs && stats.allDevs.length > 0 && (
              <div className="stats-chart-card full-width stats-studios-section">
                <div className="stats-chart-header">
                  <div className="stats-chart-info">
                    <h2 className="stats-chart-title">Студии и разработчики</h2>
                    <p className="stats-chart-subtitle">
                      {devsSortMode === 'rating'
                        ? 'Создатели с наивысшим средним баллом в вашей коллекции и их главные шедевры'
                        : 'Создатели с наибольшим количеством пройденных игр в вашей коллекции и их шедевры'}
                    </p>
                  </div>
                  <div className="stats-studios-header-actions">
                    <div className="stats-view-switch" role="tablist" aria-label="Сортировка студий">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={devsSortMode === 'rating'}
                        className={devsSortMode === 'rating' ? 'active' : ''}
                        onClick={() => setDevsSortMode('rating')}
                        title="Сортировать студии по среднему баллу"
                      >
                        По среднему баллу
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={devsSortMode === 'count'}
                        className={devsSortMode === 'count' ? 'active' : ''}
                        onClick={() => setDevsSortMode('count')}
                        title="Сортировать студии по количеству игр"
                      >
                        По количеству игр
                      </button>
                    </div>
                    {sortedDevs.length > 0 && (
                      <span className="stats-accent-pill">
                        Топ-{sortedDevs.length} студий
                      </span>
                    )}
                  </div>
                </div>

                {sortedDevs.length > 0 ? (
                  <div key={devsSortMode} className="stats-studios-list">
                    {sortedDevs.map((dev, i) => {
                      const rank = i + 1;
                      const isTop3 = i < 3;
                      const rankClass = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : '';
                      const rowClass = `stats-studio-row ${rankClass} ${isTop3 ? 'top-3-row' : 'compact-row'}`;
                      return (
                        <div key={`${devsSortMode}-${dev.name}`} className={rowClass}>
                          <div className="stats-studio-main">
                            <div className={`stats-studio-rank ${rankClass}`}>
                              {rank}
                            </div>

                            {dev.bestGame && (
                              <div className="stats-studio-thumb-wrap">
                                {dev.bestGame.image ? (
                                  <img
                                    src={dev.bestGame.image}
                                    alt={dev.bestGame.title}
                                    className="stats-studio-thumb"
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="stats-studio-thumb-placeholder">
                                    <span>🎮</span>
                                  </div>
                                )}
                                {dev.bestGameRating && (
                                  <span className="stats-studio-thumb-badge" title={`Оценка шедевра: ${dev.bestGameRating}`}>
                                    ★ {dev.bestGameRating}
                                  </span>
                                )}
                              </div>
                            )}

                            <div className="stats-studio-details">
                              <div className="stats-studio-title-row">
                                <h3 className="stats-studio-name">{dev.name}</h3>
                              </div>

                              {dev.bestGame && (
                                <div className="stats-studio-best-game">
                                  <span className="stats-studio-best-label">Шедевр:</span>
                                  <span className="stats-studio-best-title">«{dev.bestGame.title}»</span>
                                  {dev.bestGame.year && (
                                    <span className="stats-studio-best-year">({dev.bestGame.year} г.)</span>
                                  )}
                                </div>
                              )}

                              {dev.topGenres && dev.topGenres.length > 0 && (
                                <div className="stats-studio-genres">
                                  {dev.topGenres.map(genre => (
                                    <span key={genre} className="stats-studio-genre-tag">{genre}</span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="stats-studio-metrics">
                            <div className={`stats-studio-metric-cell ${devsSortMode === 'count' ? 'highlight' : ''}`}>
                              <span className="stats-studio-metric-val">{formatGameCount(dev.count)}</span>
                              <span className="stats-studio-metric-lbl">в коллекции</span>
                            </div>

                            <div className="stats-studio-metric-divider" aria-hidden="true" />

                            <div className={`stats-studio-metric-cell ${devsSortMode === 'rating' ? 'highlight' : ''}`}>
                              <span className="stats-studio-metric-val">
                                {dev.avgRating !== '—' ? `★ ${dev.avgRating}` : '—'}
                              </span>
                              <span className="stats-studio-metric-lbl">средний балл</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="stats-chart-empty" style={{ minHeight: '180px', padding: '36px 16px' }}>
                    <span className="stats-chart-empty-icon">🏢</span>
                    <span>
                      {devsSortMode === 'rating'
                        ? 'В коллекции пока нет студий с 2 или более играми для расчёта среднего балла. Переключитесь на «По количеству игр».'
                        : 'В коллекции пока нет студий для отображения'}
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </MotionConfig>
  );
};
