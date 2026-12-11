import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Player from './Player.jsx';
import Host from './Host.jsx';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/host" element={<Host />} />
        <Route path="*" element={<Player />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
