import React from 'react';
import ReactDOM from 'react-dom/client';
import '../styles/base.css';
import '../styles/hub.css';
import MainHubApp from '../pages/MainHubApp';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MainHubApp />
  </React.StrictMode>
);
