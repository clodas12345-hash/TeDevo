import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { enforceOfflinePreviewGuard } from './services/appRuntime';

enforceOfflinePreviewGuard();

createRoot(document.getElementById('root')!).render(<App />);
