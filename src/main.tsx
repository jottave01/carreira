import {createRoot} from 'react-dom/client';
import 'flag-icons/css/flag-icons.min.css';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        void reg.update();
      });
    })
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(<App />);
