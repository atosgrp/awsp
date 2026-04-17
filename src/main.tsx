import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider } from './contexts/AuthContext';
import { initializeFirebase } from './lib/firebase';

initializeFirebase()
  .then(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <ErrorBoundary>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  })
  .catch((error) => {
    console.error('Failed to initialize Firebase:', error);
    document.getElementById('root')!.innerHTML =
      '<div style="padding: 20px; color: red; font-family: sans-serif;">Failed to load application. Please try again later.</div>';
  });
