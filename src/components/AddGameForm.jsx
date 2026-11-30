import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ADD_GAME_RATINGS } from '../lib/constants.js';
import { compressCover, submit as submitGameSubmission } from '../lib/game-submission.js';
import { siteSupabase } from '../lib/supabase.js';
import { normalizeSearchPart } from '../lib/game-aliases.js';
import { formatUserError, normalizeCardDisplay } from '../lib/format.js';
import {
  EVALUATION_CRITERIA,
  EvaluationSystemModal,
  getStoredEvaluationSystem,
  hasEvaluationSystem
} from '../lib/evaluation-system.jsx';
import { CardPreview } from './CardPreview.jsx';
import { GameCatalogSearch } from './GameCatalogSearch.jsx';

export const AddGameForm = ({
  game = null,
  submission = null,
  reviews = {},
  onComplete,
  onLibraryCountChange
}) => {
  const isEdit = Boolean(game);
  const initialReleaseYear = Number(game?.releaseYear || game?.year || '');
  const initialCatalogGame = game?.catalogId
    ? {
      id: game.catalogId,
      title: game.title || '',
      studio: game.developer || '',
      release_year: Number.isFinite(initialReleaseYear) && initialReleaseYear > 0 ? initialReleaseYear : null,
      genres: game.genres || []
    }
    : null;
  const [catalogGame, setCatalogGame] = useState(initialCatalogGame);
  const [catalogId, setCatalogId] = useState(initialCatalogGame?.id || '');
  const catalogInitialQuery = game && !initialCatalogGame ? (game.title || '') : '';
  const [fields, setFields] = useState(() => ({
    title: game?.title || '',
    developer: game?.developer || '',
    releaseYear: game?.releaseYear || game?.year || '',
    playtimeHours: game?.playtimeHours || '',
    review: game?.review || reviews?.[game?.id] || ''
  }));
  const [ratings, setRatings] = useState(() => (
    Object.fromEntries(
      ADD_GAME_RATINGS.map(([key]) => [
        key,
        game?.ratings && typeof game.ratings[key] === 'number' ? game.ratings[key] : null
      ])
    )
  ));
  const [editingRatingKey, setEditingRatingKey] = useState(null);
  const [selectedGenres, setSelectedGenres] = useState(() => game?.genres || []);
  const [cardDisplay, setCardDisplay] = useState(() => normalizeCardDisplay(game?.cardDisplay));
  const [previewView, setPreviewView] = useState('list');
  const [coverBlob, setCoverBlob] = useState(null);
  const [coverPreview, setCoverPreview] = useState(() => game?.image || '');
  const [coverSize, setCoverSize] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [statusError, setStatusError] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [evaluationSystem, setEvaluationSystem] = useState(() => getStoredEvaluationSystem(null));
  const [evaluationOpen, setEvaluationOpen] = useState(false);
  const [evalModalOpen, setEvalModalOpen] = useState(false);
  const [moderatorMode, setModeratorMode] = useState(null);
  const [userLibraryGames, setUserLibraryGames] = useState([]);
  const previewUrlRef = useRef('');
  const coverTaskRef = useRef(0);
  const submitLockRef = useRef(false);
  const ratingsContainerRef = useRef(null);
  const editingRatingKeyRef = useRef(null);
  editingRatingKeyRef.current = editingRatingKey;

  const beginRatingEdit = (key) => {
    setRatings(current => ({ ...current, [key]: current[key] ?? 7 }));
    setEditingRatingKey(key);
  };

  useEffect(() => {
    if (!editingRatingKey) return undefined;

    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.documentElement.classList.add('rating-editing');
    document.documentElement.style.overflow = 'hidden';

    let accumulatedDelta = 0;
    let lastWheelTime = 0;

    const handleWindowWheel = (event) => {
      event.preventDefault();
      event.stopPropagation();

      const now = Date.now();
      if (now - lastWheelTime > 250) {
        accumulatedDelta = 0;
      }
      lastWheelTime = now;
      accumulatedDelta += event.deltaY;

      if (Math.abs(accumulatedDelta) >= 30 || Math.abs(event.deltaY) >= 30) {
        const step = accumulatedDelta < 0 || event.deltaY < 0 ? 1 : -1;
        accumulatedDelta = 0;
        setRatings(current => {
          const cur = typeof current[editingRatingKey] === 'number' ? current[editingRatingKey] : 7;
          const next = Math.max(1, Math.min(10, Math.round(cur + step)));
          return { ...current, [editingRatingKey]: next };
        });
      }
    };

    const handleTouchMove = (event) => {
      if (event.cancelable) event.preventDefault();
    };

    document.addEventListener('wheel', handleWindowWheel, { passive: false, capture: true });
    document.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });

    return () => {
      document.removeEventListener('wheel', handleWindowWheel, { capture: true });
      document.removeEventListener('touchmove', handleTouchMove, { capture: true });
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.documentElement.classList.remove('rating-editing');
    };
  }, [editingRatingKey]);

  useEffect(() => {
    const container = ratingsContainerRef.current;
    if (!container) return undefined;

    let accumulatedDelta = 0;
    let lastWheelTime = 0;

    const handleRatingsWheel = (event) => {
      if (editingRatingKeyRef.current) return;
      const rateLabel = event.target.closest('.add-game-rate');
      if (!rateLabel) return;
      const key = rateLabel.dataset.key;
      if (!key) return;

      event.preventDefault();
      event.stopPropagation();

      const now = Date.now();
      if (now - lastWheelTime > 250) {
        accumulatedDelta = 0;
      }
      lastWheelTime = now;
      accumulatedDelta += event.deltaY;

      if (Math.abs(accumulatedDelta) >= 30 || Math.abs(event.deltaY) >= 30) {
        const step = accumulatedDelta < 0 || event.deltaY < 0 ? 1 : -1;
        accumulatedDelta = 0;
        setRatings(current => {
          const cur = typeof current[key] === 'number' ? current[key] : 7;
          const next = Math.max(1, Math.min(10, Math.round(cur + step)));
          return { ...current, [key]: next };
        });
      }
    };

    container.addEventListener('wheel', handleRatingsWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleRatingsWheel);
  }, []);

  const ratedValues = Object.entries(ratings)
    .filter(([k, v]) => ADD_GAME_RATINGS.some(([key]) => key === k) && typeof v === 'number' && !isNaN(v) && v >= 1 && v <= 10)
    .map(([, v]) => v);

  const areAllRatingsSet = ADD_GAME_RATINGS.every(([key]) => typeof ratings[key] === 'number' && !isNaN(ratings[key]) && ratings[key] >= 1 && ratings[key] <= 10);

  const averageRating = ratedValues.length > 0
    ? (() => {
      const formatted = (ratedValues.reduce((sum, value) => sum + value, 0) / ratedValues.length).toFixed(1);
      return formatted.endsWith('.0') ? formatted.slice(0, -2) : formatted;
    })()
    : '-';

  const isTitleValid = Boolean(fields.title && fields.title.trim().length > 0);
  const isDeveloperValid = Boolean(catalogId) || Boolean(fields.developer && fields.developer.trim().length > 0);
  const isYearValid = Boolean(
    fields.releaseYear !== '' &&
    fields.releaseYear !== null &&
    fields.releaseYear !== undefined &&
    String(fields.releaseYear).trim().length > 0 &&
    !isNaN(Number(fields.releaseYear)) &&
    Number(fields.releaseYear) >= 1950 &&
    Number(fields.releaseYear) <= 2100
  );
  const isPlaytimeValid = Boolean(
    fields.playtimeHours !== '' &&
    fields.playtimeHours !== null &&
    fields.playtimeHours !== undefined &&
    String(fields.playtimeHours).trim().length > 0 &&
    !isNaN(Number(fields.playtimeHours)) &&
    Number(fields.playtimeHours) >= 0
  );
  const hasCover = Boolean(coverBlob || (isEdit && (coverPreview || game?.imagePath || game?.image)));
  const isFormValid = Boolean(catalogId) && isTitleValid && isDeveloperValid && isYearValid && isPlaytimeValid && hasCover && areAllRatingsSet;

  const navigateBack = () => {
    if (!busy && !compressing) window.location.assign(submission ? './submissions' : './');
  };

  useEffect(() => {
    siteSupabase?.auth?.getSession().then(async ({ data }) => {
      const user = data?.session?.user;
      if (!user) return;
      setCurrentUser(user);
      const sys = getStoredEvaluationSystem(user.id) || user.user_metadata?.evaluation_system || null;
      if (sys) setEvaluationSystem(sys);
      const [profileRes, libraryRes] = await Promise.all([
        siteSupabase.from('profiles').select('is_moderator').eq('id', user.id).maybeSingle(),
        siteSupabase.from('games').select('id, catalog_id, title').eq('owner_id', user.id)
      ]);
      setModeratorMode(Boolean(profileRes.data && profileRes.data.is_moderator));
      if (!libraryRes.error && Array.isArray(libraryRes.data)) {
        setUserLibraryGames(libraryRes.data);
        onLibraryCountChange?.(libraryRes.data.length);
      }
    }).catch(() => setModeratorMode(false));
  }, []);

  useEffect(() => {
    const handleEvalUpdate = (e) => {
      if (e.detail) setEvaluationSystem(e.detail);
    };
    window.addEventListener('site:evaluation_system_updated', handleEvalUpdate);
    return () => window.removeEventListener('site:evaluation_system_updated', handleEvalUpdate);
  }, []);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  const setValue = (key, value) => {
    const finalValue = key === 'review' && typeof value === 'string' ? value.slice(0, 310) : value;
    setFields(current => ({ ...current, [key]: finalValue }));
  };

  const selectCatalogGame = (row) => {
    const studio = row.studio || '';
    const releaseYear = row.release_year === null || row.release_year === undefined ? '' : String(row.release_year);
    setCatalogGame({
      id: row.id,
      title: row.title,
      studio,
      release_year: row.release_year ?? null,
      genres: Array.isArray(row.genres) ? row.genres : []
    });
    setCatalogId(row.id);
    setFields(current => ({ ...current, title: row.title, developer: studio, releaseYear }));
    setSelectedGenres(Array.isArray(row.genres) ? row.genres : []);
    setStatus('');
    setStatusError(false);
  };

  const clearCatalogGame = () => {
    setCatalogGame(null);
    setCatalogId('');
    setFields(current => ({ ...current, title: '', developer: '', releaseYear: '' }));
    setSelectedGenres([]);
  };

  const chooseCover = async file => {
    if (!file) return;
    const taskId = ++coverTaskRef.current;
    setCoverBlob(null);
    setCoverSize('');
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = '';
    setCoverPreview('');
    if (!file.type.startsWith('image/')) {
      setCompressing(false);
      setStatus('Выберите файл изображения.');
      setStatusError(true);
      return;
    }
    setCoverBlob(null);
    setCompressing(true);
    setCoverSize('Сжимаю изображение…');
    setStatus('');
    setStatusError(false);
    try {
      const compressed = await compressCover(file);
      if (taskId !== coverTaskRef.current) return;
      const previewUrl = URL.createObjectURL(compressed);
      previewUrlRef.current = previewUrl;
      setCoverBlob(compressed);
      setCoverPreview(previewUrl);
      setCoverSize(compressed === file
        ? `Исходный файл сохранён без изменений: ${(compressed.size / 1024).toFixed(0)} КБ.`
        : `После сжатия: ${(compressed.size / 1024).toFixed(0)} КБ из 200 КБ.`);
    } catch (error) {
      if (taskId !== coverTaskRef.current) return;
      setCoverSize('');
      setStatus(formatUserError(error, 'Не удалось обработать обложку.'));
      setStatusError(true);
    } finally {
      if (taskId === coverTaskRef.current) setCompressing(false);
    }
  };

  const submit = async event => {
    event.preventDefault();
    if (submitLockRef.current) return;

    const trimmedTitle = (fields.title || '').trim();
    const trimmedDeveloper = (fields.developer || '').trim();
    const trimmedReleaseYear = String(fields.releaseYear || '').trim();
    const trimmedPlaytimeHours = String(fields.playtimeHours || '').trim();
    const trimmedReview = (fields.review || '').trim();

    const trimmedFields = {
      ...fields,
      title: trimmedTitle,
      developer: trimmedDeveloper,
      releaseYear: trimmedReleaseYear,
      playtimeHours: trimmedPlaytimeHours,
      review: trimmedReview
    };
    setFields(trimmedFields);

    const isTValid = Boolean(trimmedTitle.length > 0);
    const isDValid = Boolean(trimmedDeveloper.length > 0);
    const isYValid = Boolean(
      trimmedReleaseYear.length > 0 &&
      !isNaN(Number(trimmedReleaseYear)) &&
      Number(trimmedReleaseYear) >= 1950 &&
      Number(trimmedReleaseYear) <= 2100
    );
    const isPValid = Boolean(
      trimmedPlaytimeHours.length > 0 &&
      !isNaN(Number(trimmedPlaytimeHours)) &&
      Number(trimmedPlaytimeHours) >= 0
    );

    if (!catalogId) {
      setStatus('Выберите игру из каталога: свободное название добавить нельзя.');
      setStatusError(true);
      return;
    }
    if (trimmedReview.length > 310) {
      setStatus('Описание игры не должно превышать 310 символов.');
      setStatusError(true);
      return;
    }
    if (!isTValid || !isDValid || !isYValid || !isPValid || !hasCover) {
      setStatus('Укажите время прохождения и добавьте обложку: остальные данные берутся из каталога.');
      setStatusError(true);
      return;
    }
    if (!areAllRatingsSet) {
      setStatus('Поставьте оценки по всем критериям (сейчас стоят прочерки "-").');
      setStatusError(true);
      return;
    }
    submitLockRef.current = true;
    setBusy(true);
    setStatus(isEdit ? 'Сохраняю изменения…' : 'Отправляю карточку…');
    setStatusError(false);
    try {
      const result = await submitGameSubmission(siteSupabase, {
        ...trimmedFields,
        catalogId,
        genres: selectedGenres,
        ratings,
        cardDisplay
      }, coverBlob, isEdit ? game : null, submission);
      onComplete(result);
    } catch (error) {
      setStatus(formatUserError(error, 'Не удалось отправить карточку.'));
      setStatusError(true);
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const excludedLibraryGameId = submission ? submission.game_id : game?.id;

  const libraryCatalogIds = useMemo(() => {
    const set = new Set();
    userLibraryGames.forEach(item => {
      if (item.catalog_id && (!excludedLibraryGameId || item.id !== excludedLibraryGameId)) set.add(item.catalog_id);
    });
    return set;
  }, [userLibraryGames, excludedLibraryGameId]);

  const libraryGameTitles = useMemo(() => {
    const set = new Set();
    userLibraryGames.forEach(item => {
      if (item.title && (!excludedLibraryGameId || item.id !== excludedLibraryGameId)) set.add(normalizeSearchPart(item.title));
    });
    return set;
  }, [userLibraryGames, excludedLibraryGameId]);

  const currentPreviewDisplay = cardDisplay[previewView];
  const previewGame = {
    title: fields.title,
    image: coverPreview,
    ratings,
    cardDisplay
  };

  const updatePreviewDisplay = (type, value) => {
    setCardDisplay(current => {
      const viewDisplay = current[previewView] || { x: 50, y: 50, scale: 100 };
      if (type === 'position') {
        return {
          ...current,
          [previewView]: {
            ...viewDisplay,
            x: Number(value.x),
            y: Number(value.y)
          }
        };
      }
      if (type === 'scale') {
        return {
          ...current,
          [previewView]: {
            ...viewDisplay,
            scale: Number(value)
          }
        };
      }
      return {
        ...current,
        [previewView]: {
          ...viewDisplay,
          [type]: Number(value)
        }
      };
    });
  };

  return (
    <section className="add-game-form-shell" aria-labelledby="add-game-title">
      <form onSubmit={submit}>
        <div className="add-game-top-grid">
          <div className="add-game-details" aria-label="Данные игры">
            <div className="add-fields">
              <div className="add-field add-field-catalog">
                <span className="add-field-label">Название *</span>
                <GameCatalogSearch
                  selected={catalogGame}
                  initialQuery={catalogInitialQuery}
                  disabled={Boolean((submission ? submission.game_id : isEdit) && catalogId)}
                  libraryCatalogIds={libraryCatalogIds}
                  libraryGameTitles={libraryGameTitles}
                  onSelect={selectCatalogGame}
                  onClear={clearCatalogGame}
                />
              </div>
            </div>
            <div className="add-fields">
              <label className="add-field" htmlFor="add-game-developer">Студия
                <input
                  id="add-game-developer"
                  name="developer"
                  type="text"
                  readOnly
                  value={fields.developer}
                  placeholder="Из каталога"
                  title="Студия берётся из каталога игр"
                />
              </label>
              <label className="add-field" htmlFor="add-game-release-year">Год выхода
                <input
                  id="add-game-release-year"
                  name="releaseYear"
                  type="number"
                  readOnly
                  value={fields.releaseYear}
                  placeholder="Из каталога"
                  title="Год выхода берётся из каталога игр"
                />
              </label>
            </div>
            <div className="add-fields add-game-meta-fields">
              <label className="add-field" htmlFor="add-game-playtime-hours">Ваше время прохождения, ч. *
                <input
                  id="add-game-playtime-hours"
                  name="playtimeHours"
                  type="number"
                  min="0"
                  max="999999"
                  step="1"
                  required
                  value={fields.playtimeHours}
                  onChange={event => setValue('playtimeHours', event.target.value)}
                  onBlur={event => setValue('playtimeHours', String(event.target.value).trim())}
                  placeholder="Например, 40"
                />
              </label>
            </div>
            <div className="add-game-genre-block">
              <span className="add-game-section-label">Жанры</span>
              {catalogGame ? (
                selectedGenres.length > 0 ? (
                  <div className="add-game-genres add-game-genres-readonly">
                    {selectedGenres.map(genre => (
                      <span key={genre} className="add-game-genre selected">{genre}</span>
                    ))}
                  </div>
                ) : (
                  <p className="add-game-hint">В каталоге у этой игры не указаны жанры.</p>
                )
              ) : (
                <p className="add-game-hint">Жанры подставятся из каталога выбранной игры.</p>
              )}
            </div>
          </div>

          <div className="add-game-cover-block">
            <span className="add-game-section-label">Обложка *</span>
            <label
              htmlFor="add-game-cover"
              className={`add-game-drop ${dragging ? 'dragging' : ''}`}
              onDragOver={event => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={event => { event.preventDefault(); setDragging(false); chooseCover(event.dataTransfer.files[0]); }}
            >
              <input
                id="add-game-cover"
                name="coverFile"
                type="file"
                accept="image/*"
                onChange={event => chooseCover(event.target.files[0])}
              />
              {coverPreview && <img className="add-game-cover" src={coverPreview} alt="Предпросмотр сжатой обложки" />}
              <span>{coverPreview ? 'Заменить картинку' : 'Выбрать или перетащить картинку'}</span>
            </label>
            <p className="add-game-hint">{isEdit ? 'Можно оставить текущую обложку. Большие файлы сжимаются до 200 КБ. Рекомендуемое соотношение сторон - 16:9' : 'Большие файлы сжимаются до 200 КБ. Рекомендуемое соотношение сторон - 16:9'}</p>
            {coverSize && <p className="add-game-hint">{coverSize}</p>}
          </div>
        </div>

        <div className="add-game-editor-grid">
          <div className="add-game-review-column">
            <div className="add-game-evaluation-toggle-wrap">
              <button
                type="button"
                className={`add-game-evaluation-toggle-btn ${evaluationOpen ? 'is-open' : ''}`}
                onClick={() => setEvaluationOpen(prev => !prev)}
                aria-expanded={evaluationOpen}
              >
                <span className="add-game-evaluation-toggle-title">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                    <line x1="16" y1="13" x2="8" y2="13"></line>
                    <line x1="16" y1="17" x2="8" y2="17"></line>
                    <polyline points="10 9 9 9 8 9"></polyline>
                  </svg>
                  Моя система оценивания
                </span>
                <span className="add-game-evaluation-toggle-chevron" aria-hidden="true">
                  {evaluationOpen ? '▲' : '▼'}
                </span>
              </button>

              {evaluationOpen && (
                <div className="add-game-evaluation-panel" role="region" aria-label="Моя система оценивания">
                  {hasEvaluationSystem(evaluationSystem) ? (
                    <>
                      <div className="add-game-evaluation-list">
                        {EVALUATION_CRITERIA.filter(c => Boolean(evaluationSystem[c.key]?.trim())).map(c => (
                          <div key={c.key} className="add-game-evaluation-item">
                            <span className="add-game-evaluation-item-name">{c.label}:</span>
                            <span className="add-game-evaluation-item-desc">{evaluationSystem[c.key]}</span>
                          </div>
                        ))}
                      </div>
                      <div className="add-game-evaluation-panel-actions">
                        <button
                          type="button"
                          className="add-game-evaluation-edit-btn"
                          onClick={() => setEvalModalOpen(true)}
                        >
                          ✎ Настроить систему оценивания
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="add-game-evaluation-empty">
                      <p>Система оценивания пока не заполнена.</p>
                      <button
                        type="button"
                        className="add-game-evaluation-edit-btn"
                        onClick={() => setEvalModalOpen(true)}
                      >
                        + Описать систему оценивания
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <label className="add-game-review-block" htmlFor="add-game-review">
              <div className="add-game-review-header">
                <span className="add-game-section-label">Обзор</span>
                <span className={`add-game-review-counter ${(fields.review || '').length >= 310 ? 'at-limit' : ''}`} aria-live="polite">
                  {(fields.review || '').length} / 310
                </span>
              </div>
              <textarea
                id="add-game-review"
                name="review"
                maxLength={310}
                value={fields.review}
                onChange={event => setValue('review', event.target.value)}
                onBlur={event => setValue('review', event.target.value.trim())}
                placeholder="Ваш обзор игры"
              />
            </label>
          </div>

          <div className="add-game-ratings-block">
            <span className="add-game-section-label">Оценки</span>
            <div className="add-game-ratings" ref={ratingsContainerRef}>
              {ADD_GAME_RATINGS.map(([key, label]) => {
                const isSet = typeof ratings[key] === 'number' && !isNaN(ratings[key]);
                const inputId = `add-game-rate-${key}`;
                return (
                  <div className="add-game-rate" key={key} data-key={key}>
                    <label htmlFor={inputId}>{label}</label>
                    <input
                      id={inputId}
                      name={`rating_${key}`}
                      type="range"
                      min="1"
                      max="10"
                      value={isSet ? ratings[key] : 7}
                      className={!isSet ? 'untouched' : ''}
                      title={!isSet ? 'Нажмите или переместите ползунок, чтобы поставить оценку' : `Оценка: ${ratings[key]}`}
                      onPointerDown={() => {
                        if (!isSet) {
                          setRatings(current => ({ ...current, [key]: current[key] ?? 7 }));
                        }
                      }}
                      onKeyDown={() => {
                        if (!isSet) {
                          setRatings(current => ({ ...current, [key]: current[key] ?? 7 }));
                        }
                      }}
                      onChange={event => {
                        const val = Number(event.target.value);
                        setRatings(current => ({ ...current, [key]: val }));
                      }}
                    />
                    <output
                      htmlFor={inputId}
                      tabIndex={0}
                      role="button"
                      className={!isSet ? 'untouched' : ''}
                      aria-label={`Оценка ${label}: ${isSet ? Math.round(ratings[key]) : 'не задана'}. Нажмите Enter для ручного ввода`}
                      title="Двойной клик или Enter — ввести оценку; колесо — изменить на 1"
                      onDoubleClick={() => beginRatingEdit(key)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === 'F2' || event.key === ' ') {
                          event.preventDefault();
                          beginRatingEdit(key);
                        }
                      }}
                    >
                      {isSet ? Math.round(ratings[key]) : '-'}
                    </output>
                    {editingRatingKey === key && (
                      <input
                        id={`add-game-rate-num-${key}`}
                        name={`ratingNum_${key}`}
                        className="add-game-rating-number"
                        type="number"
                        min="1"
                        max="10"
                        step="1"
                        value={ratings[key] ?? 7}
                        autoFocus
                        aria-label={`Числовая оценка: ${label}`}
                        onChange={event => {
                          const nextValue = Number(event.target.value);
                          if (!Number.isNaN(nextValue)) {
                            setRatings(current => ({ ...current, [key]: Math.max(1, Math.min(10, Math.round(nextValue))) }));
                          }
                        }}
                        onBlur={() => setEditingRatingKey(null)}
                        onKeyDown={event => {
                          if (event.key === 'Enter' || event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            setEditingRatingKey(null);
                          }
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="add-game-average"><span>Средняя оценка</span><strong>{averageRating}</strong></div>
          </div>
        </div>

        <section className="add-game-preview" aria-label="Предпросмотр карточки">
          <div className="add-game-preview-title">Предпросмотр карточки</div>
          <div className="add-game-preview-toolbar">
            <div className="add-game-preview-switcher" role="group" aria-label="Режим предпросмотра карточки">
              <button type="button" className={previewView === 'list' ? 'active' : ''} onClick={() => setPreviewView('list')} aria-pressed={previewView === 'list'}>Список</button>
              <button type="button" className={previewView === 'grid' ? 'active' : ''} onClick={() => setPreviewView('grid')} aria-pressed={previewView === 'grid'}>Сетка</button>
            </div>
            <div className="add-game-preview-controls-info">
              <button
                type="button"
                className="add-game-preview-scale-badge"
                onClick={() => {
                  const currentScale = Number(currentPreviewDisplay.scale) || 100;
                  const nextScale = currentScale >= 200 ? 100 : Math.min(200, currentScale + 25);
                  updatePreviewDisplay('scale', nextScale);
                }}
                title="Нажмите, чтобы изменить масштаб (+25%), или крутите колёсико мыши над карточкой"
                aria-label={`Масштаб обложки ${currentPreviewDisplay.scale}%. Нажмите для изменения на 25%`}
              >
                Масштаб: {currentPreviewDisplay.scale}%
              </button>
              {(currentPreviewDisplay.x !== 50 || currentPreviewDisplay.y !== 50 || currentPreviewDisplay.scale !== 100) && (
                <button
                  type="button"
                  className="add-game-preview-reset-btn"
                  onClick={() => {
                    setCardDisplay(current => ({
                      ...current,
                      [previewView]: { x: 50, y: 50, scale: 100 }
                    }));
                  }}
                  title="Сбросить масштаб и положение обложки для текущего вида"
                >
                  Сбросить
                </button>
              )}
            </div>
          </div>
          <div className="add-game-preview-stage">
            <CardPreview
              game={previewGame}
              view={previewView}
              interactive={true}
              onUpdateDisplay={updatePreviewDisplay}
            />
          </div>
          <div className="add-game-preview-mobile-axes" aria-label="Позиционирование обложки">
            <div className="add-game-preview-axis">
              <label htmlFor="add-game-preview-x" className="add-game-preview-axis-label">По горизонтали</label>
              <button
                type="button"
                className="add-game-preview-axis-step"
                aria-label="Сместить влево"
                disabled={(currentPreviewDisplay.x ?? 50) <= 0}
                onClick={() => updatePreviewDisplay('x', Math.max(0, (currentPreviewDisplay.x ?? 50) - 5))}
              >
                ‹
              </button>
              <input
                id="add-game-preview-x"
                name="previewPosX"
                type="range"
                min="0"
                max="100"
                step="1"
                aria-label="Позиция по горизонтали"
                value={currentPreviewDisplay.x ?? 50}
                onChange={event => updatePreviewDisplay('x', Number(event.target.value))}
              />
              <button
                type="button"
                className="add-game-preview-axis-step"
                aria-label="Сместить вправо"
                disabled={(currentPreviewDisplay.x ?? 50) >= 100}
                onClick={() => updatePreviewDisplay('x', Math.min(100, (currentPreviewDisplay.x ?? 50) + 5))}
              >
                ›
              </button>
              <output className="add-game-preview-axis-value">{currentPreviewDisplay.x ?? 50}%</output>
            </div>
            <div className="add-game-preview-axis">
              <label htmlFor="add-game-preview-y" className="add-game-preview-axis-label">По вертикали</label>
              <button
                type="button"
                className="add-game-preview-axis-step"
                aria-label="Сместить вверх"
                disabled={(currentPreviewDisplay.y ?? 50) <= 0}
                onClick={() => updatePreviewDisplay('y', Math.max(0, (currentPreviewDisplay.y ?? 50) - 5))}
              >
                ‹
              </button>
              <input
                id="add-game-preview-y"
                name="previewPosY"
                type="range"
                min="0"
                max="100"
                step="1"
                aria-label="Позиция по вертикали"
                value={currentPreviewDisplay.y ?? 50}
                onChange={event => updatePreviewDisplay('y', Number(event.target.value))}
              />
              <button
                type="button"
                className="add-game-preview-axis-step"
                aria-label="Сместить вниз"
                disabled={(currentPreviewDisplay.y ?? 50) >= 100}
                onClick={() => updatePreviewDisplay('y', Math.min(100, (currentPreviewDisplay.y ?? 50) + 5))}
              >
                ›
              </button>
              <output className="add-game-preview-axis-value">{currentPreviewDisplay.y ?? 50}%</output>
            </div>
          </div>
          <p className="add-game-hint add-game-hint-desktop">Перетаскивайте изображение мышью для позиционирования, крутите колёсико или нажмите кнопку масштаба для масштабирования. Старайтесь сохранить масштаб на 100%.</p>
          <p className="add-game-hint add-game-hint-mobile">Настройте масштаб нажатием на кнопку масштаба (+25%). Старайтесь сохранить масштаб на 100%.</p>
        </section>

        {status && <p className={`add-game-status ${statusError ? 'error' : ''}`} role="status">{status}</p>}
        <div className="add-game-actions">
          <button type="button" className="btn" onClick={navigateBack} disabled={busy || compressing}>Отмена</button>
          <button
            type="submit"
            className="btn primary"
            disabled={busy || compressing || !isFormValid}
            title={!isFormValid
              ? (!areAllRatingsSet
                ? 'Поставьте оценки по всем критериям (сейчас стоят прочерки "-")'
                : 'Выберите игру из каталога, укажите время прохождения и добавьте обложку')
              : ''}
          >
            {busy
              ? (isEdit ? 'Сохраняю…' : 'Отправка…')
              : compressing
                ? 'Сжимаю обложку…'
                : isEdit
                  ? (moderatorMode || submission?.status === 'pending' ? 'Сохранить изменения' : 'Отправить изменения на проверку')
                  : moderatorMode
                    ? 'Добавить в каталог'
                    : 'Отправить на проверку'}
          </button>
        </div>
      </form>
      <EvaluationSystemModal
        isOpen={evalModalOpen}
        onClose={() => setEvalModalOpen(false)}
        user={currentUser}
        onSave={(updated) => {
          setEvaluationSystem(updated);
        }}
      />
    </section>
  );
};
