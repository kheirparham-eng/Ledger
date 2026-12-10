import React from 'react';
import ReactDOM from 'react-dom/client';
// Vazirmatn Variable is bundled with the app (3 local woff2 subsets, ~103 KB)
// so the Persian interface renders correctly with no network access at all.
import '@fontsource-variable/vazirmatn';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
