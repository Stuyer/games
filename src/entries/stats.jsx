import React from 'react';
import '../styles/tokens.css';
import '../styles/layout.css';
import '../styles/modals.css';
import '../styles/stats.css';
import { loadCatalogData } from '../lib/supabase.js';
import { StatsPage } from '../pages/StatsPage.jsx';
import { getMountRoot, renderLoadError } from './render-error.jsx';

const root = getMountRoot();

loadCatalogData()
  .then(({ games, catalogProfile, sessionUserId }) => {
    root.render(
      <StatsPage
        games={games}
        catalogProfile={catalogProfile}
        sessionUserId={sessionUserId}
      />
    );
  })
  .catch((error) => renderLoadError(root, error));
