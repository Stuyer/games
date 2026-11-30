import React from 'react';
import '../styles/tokens.css';
import '../styles/layout.css';
import '../styles/catalog.css';
import '../styles/modals.css';
import '../styles/add-game.css';
import { loadCatalogData } from '../lib/supabase.js';
import { AddGamePage } from '../pages/AddGamePage.jsx';
import { getMountRoot, renderLoadError } from './render-error.jsx';

const root = getMountRoot();

loadCatalogData({ skipGamesWithoutEdit: true })
  .then(({ games, reviews }) => {
    const editId = new URLSearchParams(window.location.search).get('edit');
    const game = editId ? games.find(item => item.id === editId) || null : null;
    root.render(<AddGamePage game={game} reviews={reviews} />);
  })
  .catch((error) => renderLoadError(root, error));
