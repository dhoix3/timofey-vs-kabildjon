import './styles.css';
import { GameApp } from './game/GameApp';

const app = new GameApp();
app.start();

// Prevent touch scroll/zoom gestures during play on mobile browsers.
document.addEventListener(
  'touchmove',
  (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('input, textarea')) return;
    e.preventDefault();
  },
  { passive: false },
);
