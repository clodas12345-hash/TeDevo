import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { enforceOfflinePreviewGuard } from './services/appRuntime';
import { ErrorBoundary } from './components/ErrorBoundary';

enforceOfflinePreviewGuard();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
