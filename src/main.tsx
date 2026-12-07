import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initAutoZoom} from './utils/autoZoom';
import {DialogProvider} from './contexts/DialogContext';

// App-wide proportional scaling by window width (see autoZoom.ts).
initAutoZoom();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Mounted once at the root (not inside App) so every component in the
        tree — App itself included — can call useDialog() with no prop
        drilling. See DialogContext.tsx's header comment. */}
    <DialogProvider>
      <App />
    </DialogProvider>
  </StrictMode>,
);
