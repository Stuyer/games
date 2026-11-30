import React, { useEffect, useRef, useState } from 'react';
import { siteSupabase } from '../lib/supabase.js';
import { filterAndSortCatalogResults, formatUserError } from '../lib/format.js';
import { normalizeSearchPart, splitSearchWords } from '../lib/game-aliases.js';

let memoryGameCatalogCache = null;

export const GameCatalogSearch = ({
  selected,
  initialQuery = '',
  disabled = false,
  libraryCatalogIds = new Set(),
  libraryGameTitles = new Set(),
  onSelect,
  onClear
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const wasSelectedRef = useRef(Boolean(selected));

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    if (wasSelectedRef.current && !selected) {
      inputRef.current?.focus();
    }
    wasSelectedRef.current = Boolean(selected);
  }, [selected]);

  useEffect(() => {
    if (selected) return undefined;
    const term = query.trim();
    const queryWords = splitSearchWords(term);
    if (!queryWords.length) {
      setResults([]);
      setBusy(false);
      setSearched(false);
      setError('');
      setOpen(false);
      return undefined;
    }
    let active = true;
    setBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        if (!siteSupabase) throw new Error('Сервис временно недоступен.');
        const normalizedTerm = normalizeSearchPart(term);
        const { data, error: rpcError } = await siteSupabase.rpc('search_game_catalog', {
          p_query: term,
          p_limit: 40
        });
        if (rpcError) throw rpcError;
        if (!active) return;

        let filtered = filterAndSortCatalogResults(
          data,
          queryWords,
          normalizedTerm,
          15,
          libraryCatalogIds,
          libraryGameTitles
        );

        if (!filtered.length && (normalizedTerm.length < 2 || queryWords.length > 1)) {
          if (!memoryGameCatalogCache) {
            let { data: catalogRows, error: catalogError } = await siteSupabase
              .from('game_catalog')
              .select('id, title, studio, release_year, genres')
              .eq('is_stub', false);
            if (catalogError && String(catalogError.message || '').includes('is_stub')) {
              ({ data: catalogRows, error: catalogError } = await siteSupabase
                .from('game_catalog')
                .select('id, title, studio, release_year, genres'));
            }
            if (!catalogError && Array.isArray(catalogRows)) {
              memoryGameCatalogCache = catalogRows;
            }
          }
          if (!active) return;
          if (memoryGameCatalogCache) {
            filtered = filterAndSortCatalogResults(
              memoryGameCatalogCache,
              queryWords,
              normalizedTerm,
              15,
              libraryCatalogIds,
              libraryGameTitles
            );
          }
        }

        setResults(filtered);
        setError('');
        setSearched(true);
        setOpen(true);
        setActiveIndex(-1);
      } catch (searchError) {
        if (!active) return;
        setResults([]);
        setError(formatUserError(searchError, 'Не удалось выполнить поиск по каталогу.'));
        setSearched(true);
        setOpen(true);
      } finally {
        if (active) setBusy(false);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
      setBusy(false);
    };
  }, [query, selected, libraryCatalogIds, libraryGameTitles]);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  const choose = (row) => {
    if (!row) return;
    setOpen(false);
    setActiveIndex(-1);
    setQuery('');
    onSelect?.(row);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open && results.length) {
        setOpen(true);
        return;
      }
      if (results.length) setActiveIndex(current => (current + 1) % results.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length) setActiveIndex(current => (current <= 0 ? results.length - 1 : current - 1));
      return;
    }
    if (event.key === 'Enter') {
      if (open && activeIndex >= 0 && results[activeIndex]) {
        event.preventDefault();
        choose(results[activeIndex]);
      } else if (open && results.length === 1) {
        event.preventDefault();
        choose(results[0]);
      }
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  if (selected) {
    const meta = [selected.studio, selected.release_year].filter(value => value !== '' && value !== null && value !== undefined).join(' · ');
    const isAlreadyInLibrary = !disabled && (
      (selected.id && libraryCatalogIds.has(selected.id)) ||
      (selected.title && libraryGameTitles.has(normalizeSearchPart(selected.title)))
    );
    return (
      <div className={`catalog-selected ${isAlreadyInLibrary ? 'is-in-library' : ''}`} ref={rootRef}>
        <div className="catalog-selected-main">
          <span className="catalog-selected-title">{selected.title}</span>
          {meta && <span className="catalog-selected-meta">{meta}</span>}
          {isAlreadyInLibrary && (
            <span className="catalog-warning-badge" role="alert">
              ⚠️ Эта игра уже есть в вашей библиотеке
            </span>
          )}
        </div>
        {!disabled && (
          <button type="button" className="catalog-selected-change" onClick={() => onClear?.()}>
            Изменить
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="catalog-search" ref={rootRef}>
      <div className="catalog-search-row">
        <input
          id="add-game-catalog-search"
          name="catalogQuery"
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="game-catalog-results"
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? `game-catalog-option-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck="false"
          maxLength={120}
          disabled={disabled}
          value={query}
          aria-label="Название игры из каталога"
          placeholder="Начните вводить название игры"
          onChange={event => setQuery(event.target.value)}
          onFocus={() => { if (results.length) setOpen(true); }}
          onKeyDown={handleKeyDown}
        />
        {busy && <span className="catalog-search-busy" aria-hidden="true">…</span>}
      </div>
      {open && (
        <div className="catalog-results" id="game-catalog-results" role="listbox" aria-label="Результаты поиска игры">
          {results.map((row, index) => {
            const meta = [row.studio, row.release_year].filter(value => value !== '' && value !== null && value !== undefined).join(' · ');
            const isRowInLibrary = !disabled && (
              (row.id && libraryCatalogIds.has(row.id)) ||
              (row.title && libraryGameTitles.has(normalizeSearchPart(row.title)))
            );
            return (
              <button
                key={row.id}
                id={`game-catalog-option-${index}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`catalog-option ${index === activeIndex ? 'active' : ''} ${isRowInLibrary ? 'is-in-library' : ''}`}
                onMouseDown={event => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(row)}
              >
                <span className="catalog-option-title">{row.title}</span>
                {meta && <span className="catalog-option-meta">{meta}</span>}
                {Array.isArray(row.genres) && row.genres.length > 0 && (
                  <span className="catalog-option-genres">{row.genres.join(' · ')}</span>
                )}
                {isRowInLibrary && (
                  <span className="catalog-option-badge-in-library">Уже в библиотеке</span>
                )}
              </button>
            );
          })}
          {!busy && error && <p className="catalog-empty catalog-empty-error">{error}</p>}
          {!busy && !error && searched && results.length === 0 && (
            <p className="catalog-empty">
              Игры нет в каталоге. Справочник пополняется вручную — напишите автору: @zvuxoed.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
