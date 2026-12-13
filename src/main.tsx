import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initializeStore } from './data/store';
import { initializeVaultSync } from './data/vaultSync';
import './styles.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('root element not found');

const root = createRoot(rootEl);
void initializeStore().then(() => {
  void initializeVaultSync();
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}).catch((error: unknown) => {
  console.error('Failed to initialize Lattice', error);
  root.render(<p role="alert">データベースを開けませんでした。Could not open the database.</p>);
});
