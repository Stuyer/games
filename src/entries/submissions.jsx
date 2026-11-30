import React from 'react';
import '../styles/tokens.css';
import '../styles/layout.css';
import '../styles/modals.css';
import '../styles/submissions.css';
import { loadCatalogData } from '../lib/supabase.js';
import { UserSubmissionsPage } from '../pages/UserSubmissionsPage.jsx';
import { getMountRoot, renderLoadError } from './render-error.jsx';

const root = getMountRoot();

loadCatalogData({ loadGames: false })
  .then(() => {
    root.render(<UserSubmissionsPage />);
  })
  .catch((error) => renderLoadError(root, error));
