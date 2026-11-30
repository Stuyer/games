import React from 'react';
import { createRoot } from 'react-dom/client';

export function getMountRoot() {
  const root = window.__siteReactRoot || createRoot(document.getElementById('root'));
  window.__siteReactRoot = root;
  return root;
}

export function renderLoadError(root, error) {
  console.error('Не удалось загрузить данные каталога:', error);
  root.render(
    <div style={{ padding: '40px', textAlign: 'center' }} role="alert">
      <div>Не удалось загрузить данные каталога.</div>
      <div style={{ marginTop: '12px', fontSize: '0.9em', opacity: 0.75 }}>Попробуйте перезагрузить страницу позже.</div>
    </div>
  );
}
