import test from 'node:test';
import assert from 'node:assert/strict';
import { GENRES, canonicalizeGenre, canonicalizeGenres } from '../src/lib/genres.js';
import { getGameSearchData, normalizeSearchPart } from '../src/lib/game-aliases.js';
import {
  calcRating,
  formatGameCount,
  formatRating,
  formatSubmissionCount,
  formatUserError,
  pluralizeRu,
  toCssUrl
} from '../src/lib/format.js';
import { sortStudiosByCount, sortStudiosByRating } from '../src/lib/stats-utils.js';
import {
  MAX_MEMORY_URLS,
  clearCoverCache,
  getCoverUrlSync,
  getMemoryUrlCacheSize,
  loadCoverImage
} from '../src/lib/cover-cache.js';

test('genres.js normalizes Action RPG variants to РПГ and avoids false positives', () => {
  assert.ok(GENRES.includes('РПГ'));
  assert.equal(canonicalizeGenre('Action RPG'), 'РПГ');
  assert.equal(canonicalizeGenre('Action-RPG'), 'РПГ');
  assert.equal(canonicalizeGenre('Экшен-РПГ'), 'РПГ');
  assert.equal(canonicalizeGenre('Adventure'), 'Приключение');
  assert.equal(canonicalizeGenre('Мирный симулятор'), null);
  assert.equal(canonicalizeGenre('Интерфейс'), null);

  const parsed = canonicalizeGenres(['Action-RPG', 'Horror', 'Неизвестный жанр']);
  assert.deepEqual(parsed.genres, ['РПГ', 'Хоррор']);
  assert.deepEqual(parsed.unmapped, ['Неизвестный жанр']);
});

test('game-aliases.js handles diacritics, Roman numerals, sequels, and exact rules', () => {
  assert.equal(normalizeSearchPart('Pokémon Йошкар-Ола'), 'pokemon йошкар-ола');

  const tlou2 = getGameSearchData({ title: 'The Last of Us Part II', developer: 'Naughty Dog' });
  assert.ok(tlou2.titleWords.includes('tlou2'));
  assert.ok(tlou2.titleWords.includes('tlouii'));
  assert.ok(!tlou2.titleWords.includes('tloui'));

  const rdr1 = getGameSearchData({ title: 'Red Dead Redemption', developer: 'Rockstar Games' });
  assert.ok(rdr1.titleWords.includes('rdr'));
  assert.ok(!rdr1.titleWords.includes('rdr2'));

  const apt1 = getGameSearchData({ title: 'A Plague Tale: Innocence', developer: 'Asobo Studio' });
  assert.ok(apt1.titleWords.includes('apt1'));
  assert.ok(!apt1.titleWords.includes('apt2'));

  const ctrl = getGameSearchData({ title: 'Control', developer: 'Remedy Entertainment' });
  assert.ok(ctrl.titleWords.includes('контрол'));
  const ctrlAlt = getGameSearchData({ title: 'Control Resonance', developer: 'Remedy' });
  assert.ok(!ctrlAlt.titleWords.includes('контрол'));
});

test('format.js pluralization, ratings, CSS URL escaping, and error sanitization', () => {
  assert.equal(pluralizeRu(1, 'игра', 'игры', 'игр'), 'игра');
  assert.equal(pluralizeRu(2, 'игра', 'игры', 'игр'), 'игры');
  assert.equal(pluralizeRu(5, 'игра', 'игры', 'игр'), 'игр');
  assert.equal(pluralizeRu(11, 'игра', 'игры', 'игр'), 'игр');
  assert.equal(pluralizeRu(12, 'игра', 'игры', 'игр'), 'игр');
  assert.equal(pluralizeRu(14, 'игра', 'игры', 'игр'), 'игр');
  assert.equal(pluralizeRu(21, 'игра', 'игры', 'игр'), 'игра');
  assert.equal(pluralizeRu(112, 'игра', 'игры', 'игр'), 'игр');

  assert.equal(formatGameCount(12), '12 игр');
  assert.equal(formatSubmissionCount(23), '23 заявки');

  const ratingsNine = {
    story: 9, graphics: 9, gameplay: 9, main_character: 9,
    characters: 9, atmosphere: 9, sound_design: 9
  };
  assert.equal(calcRating(ratingsNine), 9);
  assert.equal(formatRating(ratingsNine), '9');
  assert.equal(formatRating({ story: 9, graphics: 8 }), '8.5');

  assert.equal(toCssUrl('https://example.com/a"b\\c.webp'), 'url("https://example.com/a\\"b\\\\c.webp")');
  assert.equal(toCssUrl(''), 'none');

  assert.equal(formatUserError(new Error('Войдите в аккаунт')), 'Войдите в аккаунт');
  assert.equal(formatUserError(new Error('Invalid login credentials')), 'Неверный email или пароль.');
  assert.equal(
    formatUserError(new Error('duplicate key value violates unique constraint "games_pkey"'), 'Ошибка сохранения'),
    'Ошибка сохранения'
  );
});

test('stats-utils.js studio sorting prioritizes multi-game studios by rating and sorts by count', () => {
  const devs = [
    { name: 'SoloBest', count: 1, avgRating: '9.9', bestGameRating: '9.9' },
    { name: 'Remedy', count: 3, avgRating: '8.8', bestGameRating: '9.5' },
    { name: 'Capcom', count: 5, avgRating: '9.1', bestGameRating: '9.6' }
  ];
  assert.deepEqual(sortStudiosByRating(devs).map(d => d.name), ['Capcom', 'Remedy', 'SoloBest']);
  assert.deepEqual(sortStudiosByCount(devs).map(d => d.name), ['Capcom', 'Remedy', 'SoloBest']);
});

test('cover-cache.js enforces memory LRU cap and clears memory cache', async () => {
  await clearCoverCache();
  assert.equal(getMemoryUrlCacheSize(), 0);

  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let revokedCount = 0;

  globalThis.fetch = async (url) => ({
    ok: true,
    blob: async () => new Blob([url], { type: 'image/webp' })
  });
  URL.createObjectURL = (() => {
    let seq = 0;
    return () => `blob:test/${++seq}`;
  })();
  URL.revokeObjectURL = () => { revokedCount += 1; };

  try {
    for (let i = 0; i < MAX_MEMORY_URLS + 5; i += 1) {
      await loadCoverImage(`path/${i}.webp`, `https://cdn.test/${i}.webp`);
    }
    assert.equal(getMemoryUrlCacheSize(), MAX_MEMORY_URLS);
    assert.equal(revokedCount, 5);
    assert.equal(getCoverUrlSync('path/0.webp'), null);
    assert.ok(getCoverUrlSync(`path/${MAX_MEMORY_URLS + 4}.webp`)?.startsWith('blob:test/'));

    await clearCoverCache();
    assert.equal(getMemoryUrlCacheSize(), 0);
    assert.equal(revokedCount, MAX_MEMORY_URLS + 5);
  } finally {
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});
