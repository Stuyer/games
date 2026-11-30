import React from 'react';
import '../styles/tokens.css';
import '../styles/layout.css';
import '../styles/catalog.css';
import '../styles/modals.css';
import { loadCatalogData } from '../lib/supabase.js';
import { CatalogPage } from '../pages/CatalogPage.jsx';
import { getMountRoot, renderLoadError } from './render-error.jsx';

const root = getMountRoot();

loadCatalogData()
  .then(({ games, reviews, catalogProfile, sessionUserId }) => {
    root.render(
      <CatalogPage
        initialGames={games}
        initialReviews={reviews}
        initialCatalogProfile={catalogProfile}
        initialSessionUserId={sessionUserId}
      />
    );
  })
  .catch((error) => renderLoadError(root, error));
