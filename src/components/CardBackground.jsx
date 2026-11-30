import React, { memo, useEffect, useRef, useState } from 'react';
import { getCoverUrlSync, loadCoverImage } from '../lib/cover-cache.js';
import { getCardDisplay, toCssUrl } from '../lib/format.js';

const observedCallbacks = new WeakMap();
let sharedCardObserver = null;

function getSharedCardObserver() {
  if (sharedCardObserver || typeof IntersectionObserver === 'undefined') {
    return sharedCardObserver;
  }
  sharedCardObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        const cb = observedCallbacks.get(entry.target);
        observedCallbacks.delete(entry.target);
        sharedCardObserver.unobserve(entry.target);
        cb?.();
      }
    }
  }, {
    rootMargin: '350px 0px'
  });
  return sharedCardObserver;
}

function observeCardElement(el, onIntersect) {
  const observer = getSharedCardObserver();
  if (!observer) {
    onIntersect();
    return () => {};
  }
  observedCallbacks.set(el, onIntersect);
  observer.observe(el);
  return () => {
    observedCallbacks.delete(el);
    observer.unobserve(el);
  };
}

export const CardBackground = memo(({ game, view, priority = false }) => {
  const display = getCardDisplay(game, view);
  const containerRef = useRef(null);
  const [inView, setInView] = useState(() => priority);
  const [imageUrl, setImageUrl] = useState(() => {
    if (priority && game?.image) return game.image;
    const syncUrl = getCoverUrlSync(game?.imagePath);
    return syncUrl || (priority ? game?.image : null);
  });

  useEffect(() => {
    if (priority && game?.image && game.image !== imageUrl) {
      setImageUrl(game.image);
    }
  }, [priority, game?.image, imageUrl]);

  useEffect(() => {
    if (priority || inView) return undefined;
    const el = containerRef.current;
    if (!el) return undefined;
    return observeCardElement(el, () => setInView(true));
  }, [priority, inView]);

  useEffect(() => {
    if (!inView) return undefined;
    const syncUrl = getCoverUrlSync(game?.imagePath);
    if (syncUrl) {
      setImageUrl(syncUrl);
      return undefined;
    }

    let isCancelled = false;
    loadCoverImage(game?.imagePath, game?.image).then((url) => {
      if (!isCancelled && url) {
        setImageUrl(url);
      }
    });

    return () => { isCancelled = true; };
  }, [inView, game?.imagePath, game?.image]);

  return (
    <div
      ref={containerRef}
      className={`card-bg-layer ${imageUrl ? 'is-loaded' : ''}`}
      style={{
        backgroundImage: toCssUrl(imageUrl),
        backgroundPosition: `${display.x}% ${display.y}%`,
        transform: `scale(${display.scale / 100})`,
        transformOrigin: `${display.x}% ${display.y}%`
      }}
      aria-hidden="true"
    />
  );
});

CardBackground.displayName = 'CardBackground';
