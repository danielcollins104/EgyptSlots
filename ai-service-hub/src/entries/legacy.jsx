import React from 'react';
import ReactDOM from 'react-dom/client';
import '../styles/base.css';
import '../styles/legacy.css';
import LegacyApp from '../pages/LegacyApp';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LegacyApp />
  </React.StrictMode>
);
