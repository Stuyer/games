import { CRITERIA_KEYS, LABELS_FULL } from './constants.js';
import { calcRating, formatGameCount, joinRussianList, pluralizeRu } from './format.js';

export const compareStudioMetrics = (a, b, primary = 'rating') => {
  const rateA = a.avgRating !== '—' ? Number(a.avgRating) : -1;
  const rateB = b.avgRating !== '—' ? Number(b.avgRating) : -1;
  const bestRateA = a.bestGameRating ? Number(a.bestGameRating) : -1;
  const bestRateB = b.bestGameRating ? Number(b.bestGameRating) : -1;
  if (primary === 'count') {
    return (
      b.count - a.count ||
      rateB - rateA ||
      bestRateB - bestRateA ||
      a.name.localeCompare(b.name)
    );
  }
  return (
    rateB - rateA ||
    b.count - a.count ||
    bestRateB - bestRateA ||
    a.name.localeCompare(b.name)
  );
};

export const sortStudiosByRating = (devs = []) => {
  const multiGameDevs = devs.filter(d => d.count > 1).sort((a, b) => compareStudioMetrics(a, b, 'rating'));
  const singleGameDevs = devs.filter(d => d.count <= 1).sort((a, b) => compareStudioMetrics(a, b, 'rating'));
  return [...multiGameDevs, ...singleGameDevs];
};

export const sortStudiosByCount = (devs = []) =>
  [...devs].sort((a, b) => compareStudioMetrics(a, b, 'count'));

export const computeCatalogStats = (games = []) => {
  if (!games || !games.length) return null;

  const totalGames = games.length;

  const scoredGames = games.map(g => ({
    game: g,
    rating: calcRating(g.ratings)
  })).filter(item => item.rating > 0);

  const avgRating = scoredGames.length
    ? (scoredGames.reduce((acc, curr) => acc + curr.rating, 0) / scoredGames.length).toFixed(1)
    : '0.0';

  const rawRatingBrackets = [];
  for (let s = 1.0; s < 10.0; s = Math.round((s + 0.5) * 10) / 10) {
    const next = Math.round((s + 0.5) * 10) / 10;
    const isLast = next >= 10.0;
    const high = Math.round((next - 0.1) * 10) / 10;
    const label = isLast ? `${s.toFixed(1)}–10` : `${s.toFixed(1)}–${high.toFixed(1)}`;
    rawRatingBrackets.push({
      label,
      min: s,
      max: isLast ? 10.05 : next
    });
  }

  const ratingBuckets = rawRatingBrackets.map(b => {
    const count = scoredGames.filter(s => s.rating >= b.min && s.rating < b.max).length;
    return {
      ...b,
      count,
      percent: scoredGames.length ? Math.round((count / scoredGames.length) * 100) : 0
    };
  }).filter(b => b.count > 0);

  const maxRatingCount = Math.max(0, ...ratingBuckets.map(b => b.count));
  const peakRatingBuckets = ratingBuckets.filter(b => b.count === maxRatingCount && maxRatingCount > 0);

  let peakRatingText = null;
  if (peakRatingBuckets.length === 1) {
    peakRatingText = `Чаще: ${peakRatingBuckets[0].label} (${peakRatingBuckets[0].percent}%)`;
  } else if (peakRatingBuckets.length > 1) {
    const bucketsJoined = joinRussianList(peakRatingBuckets.map(b => b.label));
    peakRatingText = `Чаще: ${bucketsJoined} (по ${peakRatingBuckets[0].percent}%)`;
  }

  const gamesWithYear = games.map(g => ({
    game: g,
    year: parseInt(g.year, 10)
  })).filter(item => !isNaN(item.year) && item.year > 1900);

  const minYear = gamesWithYear.length ? Math.min(...gamesWithYear.map(item => item.year)) : null;
  const maxYear = gamesWithYear.length ? Math.max(...gamesWithYear.map(item => item.year)) : null;

  const yearBuckets = [];
  if (minYear !== null && maxYear !== null) {
    for (let y = minYear; y <= maxYear; y++) {
      const matching = gamesWithYear.filter(item => item.year === y);
      const count = matching.length;
      const scored = matching.map(m => calcRating(m.game.ratings)).filter(r => r > 0);
      const avgScore = scored.length ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 10) / 10 : 0;
      yearBuckets.push({
        year: y,
        count,
        games: matching.map(m => m.game.title),
        percent: gamesWithYear.length ? Math.round((count / gamesWithYear.length) * 100) : 0,
        avgScore
      });
    }
  }

  const maxYearCount = Math.max(0, ...yearBuckets.map(b => b.count));
  const peakYears = yearBuckets.filter(b => b.count === maxYearCount && maxYearCount > 0);

  let peakYearsText = null;
  if (peakYears.length === 1) {
    peakYearsText = `Пик: ${peakYears[0].year} г. (${formatGameCount(maxYearCount)})`;
  } else if (peakYears.length > 1) {
    const yearsJoined = joinRussianList(peakYears.map(p => p.year));
    peakYearsText = `Пик: ${yearsJoined} (по ${formatGameCount(maxYearCount)})`;
  }

  const scoredYears = yearBuckets.filter(b => b.count > 0 && b.avgScore > 0);
  const minAvgYear = scoredYears.length ? Math.min(...scoredYears.map(b => b.avgScore)) : 0;
  const maxAvgYear = scoredYears.length ? Math.max(...scoredYears.map(b => b.avgScore)) : 0;

  const genreMap = {};
  games.forEach(g => {
    (g.genres || []).forEach(genre => {
      if (!genre) return;
      const trimmed = genre.trim();
      if (trimmed) genreMap[trimmed] = (genreMap[trimmed] || 0) + 1;
    });
  });

  const sortedGenres = Object.entries(genreMap).map(([name, count]) => ({
    name,
    count,
    percent: Math.round((count / totalGames) * 100)
  })).sort((a, b) => b.count - a.count);

  const maxGenreCount = sortedGenres.length > 0 ? sortedGenres[0].count : 0;
  const topGenres = sortedGenres.filter(g => g.count === maxGenreCount && maxGenreCount > 0);

  let topGenresText = null;
  if (topGenres.length === 1) {
    topGenresText = `Лидер: ${topGenres[0].name} (${topGenres[0].percent}% · ${formatGameCount(topGenres[0].count)})`;
  } else if (topGenres.length > 1) {
    const genresJoined = joinRussianList(topGenres.map(g => g.name));
    topGenresText = `Лидеры: ${genresJoined} (по ${topGenres[0].percent}% · по ${formatGameCount(topGenres[0].count)})`;
  }

  const gamesWithTime = games.map(g => {
    const h = parseInt(g.playtime, 10) || Number(g.playtimeHours) || 0;
    return { game: g, hours: h };
  }).filter(item => item.hours > 0);

  const totalHours = gamesWithTime.reduce((sum, item) => sum + item.hours, 0);
  const avgPlaytime = gamesWithTime.length ? Math.round(totalHours / gamesWithTime.length) : 0;

  const scatterPlaytimeRating = games.map(g => {
    const hours = parseInt(g.playtime, 10) || Number(g.playtimeHours) || 0;
    const rating = calcRating(g.ratings);
    if (hours > 0 && typeof rating === 'number' && rating > 0) {
      return {
        x: hours,
        y: Math.round(rating * 10) / 10,
        title: g.title || 'Без названия',
        developer: g.developer || '',
        year: g.year || '',
        game: g
      };
    }
    return null;
  }).filter(Boolean);

  const criteriaStats = CRITERIA_KEYS.map(key => {
    const scores = games.map(g => g.ratings ? g.ratings[key] : undefined).filter(v => typeof v === 'number');
    const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
    return {
      key,
      label: LABELS_FULL[key] || key,
      avg: Math.round(avg * 10) / 10
    };
  });

  const devMap = {};
  games.forEach(g => {
    const dev = (g.developer || '').trim();
    if (!dev) return;
    if (!devMap[dev]) devMap[dev] = { name: dev, games: [], ratings: [] };
    devMap[dev].games.push(g);
    const r = calcRating(g.ratings);
    if (r > 0) devMap[dev].ratings.push(r);
  });

  const allDevs = Object.values(devMap).map(d => {
    const scoredDevGames = d.games.map(g => ({
      game: g,
      rating: calcRating(g.ratings)
    })).sort((a, b) => b.rating - a.rating || (parseInt(b.game.year, 10) || 0) - (parseInt(a.game.year, 10) || 0));

    const topGameEntry = scoredDevGames[0] || null;
    const bestGame = topGameEntry ? topGameEntry.game : (d.games[0] || null);
    const bestGameRating = topGameEntry && topGameEntry.rating > 0 ? topGameEntry.rating.toFixed(1) : null;

    const genreSet = new Set();
    d.games.forEach(g => (g.genres || []).forEach(gen => gen && genreSet.add(gen.trim())));
    const topGenresList = Array.from(genreSet).slice(0, 3);

    return {
      name: d.name,
      count: d.games.length,
      avgRating: d.ratings.length ? (d.ratings.reduce((a, b) => a + b, 0) / d.ratings.length).toFixed(1) : '—',
      bestGame,
      bestGameRating,
      topGenres: topGenresList
    };
  });

  const topStudios = sortStudiosByRating(allDevs).slice(0, 3);

  return {
    totalGames,
    avgRating,
    ratingBuckets,
    maxRatingCount,
    peakRatingText,
    minYear,
    maxYear,
    yearBuckets,
    maxYearCount,
    peakYears,
    peakYearsText,
    minAvgYear,
    maxAvgYear,
    genres: sortedGenres,
    topGenresText,
    totalHours,
    avgPlaytime,
    scatterPlaytimeRating,
    criteriaStats,
    allDevs,
    topStudios
  };
};

export const generateGamerPortrait = (stats) => {
  if (!stats) return { line1: 'Истинный', line2: 'геймер' };

  const topGenre = (stats.genres && stats.genres[0]?.name) || '';
  const secondGenre = (stats.genres && stats.genres[1]?.name) || '';

  const criteria = (stats.criteriaStats || []).filter(c => c.key !== 'overall' && c.avg > 0);
  criteria.sort((a, b) => b.avg - a.avg);

  const strongestCrit = criteria[0]?.key || '';
  const totalHours = stats.totalHours || 0;
  const avgPlaytime = stats.avgPlaytime || 0;
  const avgRating = parseFloat(stats.avgRating) || 8.0;

  const genreLower = topGenre.toLowerCase();
  const secondLower = secondGenre.toLowerCase();

  if (strongestCrit === 'sound_design' && (genreLower.includes('хоррор') || genreLower.includes('horror') || secondLower.includes('хоррор'))) {
    return { line1: 'Страшный', line2: 'любитель музыки' };
  }
  if (strongestCrit === 'atmosphere' && (genreLower.includes('сюжет') || genreLower.includes('story') || genreLower.includes('рпг') || secondLower.includes('сюжет'))) {
    return { line1: 'Атмосферный', line2: 'сюжетоман' };
  }
  if (strongestCrit === 'atmosphere' && (genreLower.includes('хоррор') || genreLower.includes('horror') || genreLower.includes('выживан'))) {
    return { line1: 'Мрачный', line2: 'исследователь' };
  }
  if (strongestCrit === 'graphics' && (genreLower.includes('инди') || genreLower.includes('indie'))) {
    return { line1: 'Эстет', line2: 'пикселей' };
  }
  if (strongestCrit === 'gameplay' && (genreLower.includes('экшен') || genreLower.includes('action'))) {
    return { line1: 'Бескомпромиссный', line2: 'файтер' };
  }
  if (strongestCrit === 'story' && (genreLower.includes('рпг') || genreLower.includes('ролев'))) {
    return { line1: 'Хранитель', line2: 'летописей' };
  }
  if (strongestCrit === 'characters' && (genreLower.includes('приключ') || genreLower.includes('adventure'))) {
    return { line1: 'Душевный', line2: 'странник' };
  }
  if (strongestCrit === 'gameplay' && (genreLower.includes('стратег') || genreLower.includes('тактик'))) {
    return { line1: 'Великий', line2: 'тактик' };
  }
  if (strongestCrit === 'sound_design' && (genreLower.includes('приключ') || genreLower.includes('инди'))) {
    return { line1: 'Акустический', line2: 'скиталец' };
  }
  if (strongestCrit === 'graphics' && (genreLower.includes('фантаст') || genreLower.includes('кибер'))) {
    return { line1: 'Неоновый', line2: 'визионер' };
  }

  if (totalHours >= 2000) {
    return { line1: 'Неутомимый', line2: 'марафонец' };
  }
  if (avgRating <= 7.0 && stats.totalGames >= 5) {
    return { line1: 'Беспощадный', line2: 'критик' };
  }
  if (avgRating >= 9.2 && stats.totalGames >= 5) {
    return { line1: 'Восторженный', line2: 'энтузиаст' };
  }

  let adj = 'Увлечённый';
  switch (strongestCrit) {
    case 'atmosphere': adj = 'Атмосферный'; break;
    case 'story': adj = 'Вдумчивый'; break;
    case 'graphics': adj = 'Визуальный'; break;
    case 'gameplay': adj = 'Хардкорный'; break;
    case 'sound_design': adj = 'Мелодичный'; break;
    case 'characters': adj = 'Эмпатичный'; break;
    case 'main_character': adj = 'Харизматичный'; break;
    default:
      if (stats.minYear && stats.minYear < 2005) adj = 'Олдскульный';
      else if (avgPlaytime >= 50) adj = 'Терпеливый';
      else adj = 'Искушённый';
  }

  let noun = 'геймер';
  if (genreLower.includes('сюжет')) noun = 'сюжетоман';
  else if (genreLower.includes('экшен') || genreLower.includes('action')) noun = 'боевик';
  else if (genreLower.includes('рпг') || genreLower.includes('ролев')) noun = 'ролевик';
  else if (genreLower.includes('хоррор') || genreLower.includes('horror')) noun = 'борец со страхом';
  else if (genreLower.includes('инди') || genreLower.includes('indie')) noun = 'ценитель инди';
  else if (genreLower.includes('приключ') || genreLower.includes('adventure')) noun = 'первооткрыватель';
  else if (genreLower.includes('стратег') || genreLower.includes('тактик')) noun = 'стратег';
  else if (genreLower.includes('гонк') || genreLower.includes('racing')) noun = 'гонщик';
  else if (genreLower.includes('шутер') || genreLower.includes('shooter')) noun = 'стрелок';
  else if (genreLower.includes('выживан') || genreLower.includes('survival')) noun = 'выживальщик';
  else if (genreLower.includes('головолом') || genreLower.includes('puzzle')) noun = 'мыслитель';
  else if (genreLower.includes('платформер')) noun = 'акробат';
  else if (genreLower.includes('симулятор')) noun = 'виртуоз';
  else if (genreLower.includes('открытый мир')) noun = 'скиталец';

  return { line1: adj, line2: noun };
};

export const drawShareCardCanvas = (stats, catalogProfile, portrait) => {
  const width = 1200;
  const height = 1500;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const roundRect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  roundRect(0, 0, width, height, 60);
  ctx.clip();

  const radGrad = ctx.createRadialGradient(180, 0, 0, 180, 0, 1400);
  radGrad.addColorStop(0, '#3d3022');
  radGrad.addColorStop(0.55, '#1c1c1f');
  radGrad.addColorStop(1, '#141416');
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#4a3d2e';
  ctx.lineWidth = 3;
  roundRect(1.5, 1.5, width - 3, height - 3, 60);
  ctx.stroke();

  const padX = 72;
  const currentYear = new Date().getFullYear();
  const username = catalogProfile?.username || (new URLSearchParams(window.location.search).get('profile') || 'zvux');

  ctx.fillStyle = '#a5a5ad';
  ctx.font = '600 28px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(`БИБЛИОТЕКА @${username.toUpperCase()}`, padX, 90);

  const pillText = String(currentYear);
  ctx.font = '500 32px Inter, system-ui, sans-serif';
  const pillW = ctx.measureText(pillText).width + 48;
  const pillH = 50;
  const pillX = width - padX - pillW;
  const pillY = 65;
  ctx.fillStyle = '#2a241d';
  roundRect(pillX, pillY, pillW, pillH, 25);
  ctx.fill();
  ctx.strokeStyle = '#6b563f';
  ctx.lineWidth = 2;
  roundRect(pillX, pillY, pillW, pillH, 25);
  ctx.stroke();
  ctx.fillStyle = '#f2c48e';
  ctx.textAlign = 'center';
  ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 1);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#f2c48e';
  ctx.font = '700 28px Inter, system-ui, sans-serif';
  ctx.fillText('МОЙ ИГРОВОЙ ПОРТРЕТ', padX, 205);

  ctx.fillStyle = '#f4f4f5';
  ctx.font = '600 82px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(portrait.line1, padX, 235);
  ctx.fillText(portrait.line2, padX, 325);

  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 170px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#f4f4f5';
  const hoursNum = String(stats.totalHours || 0);
  ctx.fillText(hoursNum, padX, 600);
  const hoursW = ctx.measureText(hoursNum).width;
  ctx.font = '500 58px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#f2c48e';
  ctx.fillText(' ч', padX + hoursW, 600);

  const daysText = `≈ ${Math.round((stats.totalHours || 0) / 24)} суток игрового времени`;
  ctx.font = '500 34px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#f2c48e';
  ctx.fillText(daysText, padX, 648);

  const sparkYBottom = 640;
  const sparkMaxH = 110;
  const sparkBarW = 11;
  const sparkGap = 6;
  const sparkCount = 24;
  const sparkXStart = width - padX - (sparkCount * (sparkBarW + sparkGap));

  const yearBuckets = stats.yearBuckets || [];
  const maxBucketCount = Math.max(1, ...yearBuckets.map(b => b.count));
  for (let i = 0; i < sparkCount; i++) {
    const bucket = yearBuckets[yearBuckets.length - sparkCount + i];
    const count = bucket ? bucket.count : 0;
    const barH = count > 0 ? Math.max(14, Math.round((count / maxBucketCount) * sparkMaxH)) : 8;
    const barX = sparkXStart + i * (sparkBarW + sparkGap);
    const barY = sparkYBottom - barH;
    ctx.fillStyle = count > 0 ? '#f2c48e' : '#4a3d2e';
    roundRect(barX, barY, sparkBarW, barH, 3);
    ctx.fill();
  }

  const rowY = 705;
  const rowH = 115;
  ctx.strokeStyle = '#34343a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, rowY);
  ctx.lineTo(width - padX, rowY);
  ctx.moveTo(padX, rowY + rowH);
  ctx.lineTo(width - padX, rowY + rowH);
  ctx.stroke();

  const colW1 = 330;
  const colW2 = 330;
  ctx.beginPath();
  ctx.moveTo(padX + colW1, rowY);
  ctx.lineTo(padX + colW1, rowY + rowH);
  ctx.moveTo(padX + colW1 + colW2, rowY);
  ctx.lineTo(padX + colW1 + colW2, rowY + rowH);
  ctx.stroke();

  ctx.fillStyle = '#f4f4f5';
  ctx.font = '600 52px Inter, system-ui, sans-serif';
  ctx.fillText(String(stats.totalGames || 0), padX, rowY + 54);
  ctx.fillStyle = '#a5a5ad';
  ctx.font = '500 28px Inter, system-ui, sans-serif';
  ctx.fillText(pluralizeRu(stats.totalGames || 0, 'игра', 'игры', 'игр'), padX, rowY + 95);

  ctx.fillStyle = '#f4f4f5';
  ctx.font = '600 52px Inter, system-ui, sans-serif';
  ctx.fillText(String(stats.avgRating || '—'), padX + colW1 + 36, rowY + 54);
  ctx.fillStyle = '#a5a5ad';
  ctx.font = '500 28px Inter, system-ui, sans-serif';
  ctx.fillText('средняя оценка', padX + colW1 + 36, rowY + 95);

  const spanText = stats.minYear && stats.maxYear ? `${stats.minYear}–${String(stats.maxYear).slice(-2)}` : '—';
  ctx.fillStyle = '#f4f4f5';
  ctx.font = '600 52px Inter, system-ui, sans-serif';
  ctx.fillText(spanText, padX + colW1 + colW2 + 36, rowY + 54);
  ctx.fillStyle = '#a5a5ad';
  ctx.font = '500 28px Inter, system-ui, sans-serif';
  ctx.fillText('охват релизов', padX + colW1 + colW2 + 36, rowY + 95);

  const genresY = 880;
  ctx.fillStyle = '#a5a5ad';
  ctx.font = '600 28px Inter, system-ui, sans-serif';
  ctx.fillText('ЛЮБИМЫЕ ЖАНРЫ', padX, genresY);

  const topGenres = (stats.genres || []).slice(0, 3);
  topGenres.forEach((g, idx) => {
    const gy = genresY + 38 + idx * 46;
    ctx.fillStyle = '#ececec';
    ctx.font = '500 32px Inter, system-ui, sans-serif';
    ctx.fillText(g.name, padX, gy + 14);

    const barX = padX + 240;
    const barW = 680;
    const barH = 16;
    ctx.fillStyle = '#2a2a2f';
    roundRect(barX, gy, barW, barH, 8);
    ctx.fill();

    const fillW = Math.max(16, Math.round((g.percent / 100) * barW));
    ctx.fillStyle = '#f2c48e';
    roundRect(barX, gy, fillW, barH, 8);
    ctx.fill();

    ctx.fillStyle = '#a5a5ad';
    ctx.textAlign = 'right';
    ctx.fillText(`${g.percent}%`, width - padX, gy + 14);
    ctx.textAlign = 'left';
  });

  const chipsY = 1045;
  const baseAvg = typeof stats.avgRating === 'number' ? stats.avgRating : (parseFloat(stats.avgRating) || 8.0);
  const validCrits = (stats.criteriaStats || []).filter(c => c.key !== 'overall' && c.avg > 0)
    .map(c => ({ ...c, diff: Math.round((c.avg - baseAvg) * 10) / 10 }))
    .sort((a, b) => b.diff - a.diff);

  let chipCurX = padX;
  if (validCrits.length > 0) {
    const strongest = validCrits[0];
    const sDiff = strongest.diff >= 0 ? `+${strongest.diff}` : `${strongest.diff}`;
    const sText = `▲ ${strongest.label} ${sDiff}`;
    ctx.font = '600 28px Inter, system-ui, sans-serif';
    const sW = ctx.measureText(sText).width + 48;
    ctx.fillStyle = '#2a241d';
    roundRect(chipCurX, chipsY, sW, 52, 26);
    ctx.fill();
    ctx.strokeStyle = '#6b563f';
    ctx.lineWidth = 1.5;
    roundRect(chipCurX, chipsY, sW, 52, 26);
    ctx.stroke();
    ctx.fillStyle = '#f2c48e';
    ctx.fillText(sText, chipCurX + 24, chipsY + 36);
    chipCurX += sW + 20;

    const weakest = validCrits[validCrits.length - 1];
    if (weakest && weakest !== strongest) {
      const wDiff = weakest.diff >= 0 ? `+${weakest.diff}` : `${weakest.diff}`;
      const wText = `▼ ${weakest.label} ${wDiff}`;
      const wW = ctx.measureText(wText).width + 48;
      ctx.fillStyle = '#20242c';
      roundRect(chipCurX, chipsY, wW, 52, 26);
      ctx.fill();
      ctx.strokeStyle = '#3b4457';
      ctx.lineWidth = 1.5;
      roundRect(chipCurX, chipsY, wW, 52, 26);
      ctx.stroke();
      ctx.fillStyle = '#aab4c8';
      ctx.fillText(wText, chipCurX + 24, chipsY + 36);
    }
  }

  const studiosY = 1175;
  ctx.fillStyle = '#a5a5ad';
  ctx.font = '600 26px Inter, system-ui, sans-serif';
  ctx.fillText('ЛУЧШИЕ СТУДИИ', padX, studiosY);

  const topStudios = (stats.topStudios && stats.topStudios.length > 0)
    ? stats.topStudios.slice(0, 3)
    : sortStudiosByRating(stats.allDevs || []).slice(0, 3);

  if (topStudios.length === 0) {
    ctx.fillStyle = '#6e6e78';
    ctx.font = '500 28px Inter, system-ui, sans-serif';
    ctx.fillText('Студии ещё не добавлены', padX, studiosY + 44);
  } else {
    topStudios.forEach((dev, idx) => {
      const sy = studiosY + 44 + idx * 46;
      ctx.font = '600 28px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#f2c48e';
      ctx.fillText(String(idx + 1), padX, sy);

      ctx.fillStyle = '#ececec';
      ctx.font = '500 28px Inter, system-ui, sans-serif';
      const maxNameW = width - padX * 2 - 200;
      let devName = dev.name;
      while (devName.length > 3 && ctx.measureText(devName).width > maxNameW) {
        devName = devName.slice(0, -1);
      }
      if (devName !== dev.name) devName += '…';
      ctx.fillText(devName, padX + 38, sy);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#f2c48e';
      ctx.font = '600 28px Inter, system-ui, sans-serif';
      const ratingText = dev.avgRating !== '—' ? `★ ${dev.avgRating}` : '';
      ctx.fillText(ratingText, width - padX, sy);
      ctx.textAlign = 'left';
    });
  }

  const footerY = 1375;
  ctx.strokeStyle = '#34343a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, footerY);
  ctx.lineTo(width - padX, footerY);
  ctx.stroke();

  ctx.fillStyle = '#a5a5ad';
  ctx.font = '500 28px Inter, system-ui, sans-serif';
  ctx.fillText('Библиотека твоих воспоминаний', padX, footerY + 54);

  const siteDomain = window.location.hostname && window.location.hostname !== '127.0.0.1' && window.location.hostname !== 'localhost' ? window.location.hostname : 'zvuxgg.ru';
  ctx.fillStyle = '#f2c48e';
  ctx.textAlign = 'right';
  ctx.font = '600 30px Inter, system-ui, sans-serif';
  ctx.fillText(siteDomain, width - padX, footerY + 54);
  ctx.textAlign = 'left';

  return canvas;
};
