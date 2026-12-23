import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {startSync} from './sync/syncClient.ts';

startSync();

createRoot(document.getElementById('root')!).render(<App />);
