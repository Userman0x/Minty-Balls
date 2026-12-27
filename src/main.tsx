import { Buffer } from 'buffer';
import { createRoot } from 'react-dom/client';
import './index.css';

if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = Buffer;
}

import App from './App.tsx';

createRoot(document.getElementById('root')!).render(<App />);
