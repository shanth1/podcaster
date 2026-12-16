import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import { t, useLanguage } from './language';
import { Shell } from './Shell';
import { Home } from './Home';
import './app.css';

document.documentElement.style.setProperty('--site-accent', __SITE__.accent);

const Room = lazy(() => import('./Room'));
const home = location.pathname === '/';
const signal = location.pathname === '/watch' ? 'station' : 'studio';

export function App() {
  useLanguage();
  return (
    <Shell
      dense={home}
      backTo={home ? undefined : '/?module=' + signal}
      title={
        home ? t('сигналики', 'signaliki') + ' · ' + __SITE__.title : undefined
      }
      tag={__SITE__.title + ' · ' + __SITE__.tag}
    >
      {(display) =>
        home ? (
          <Home />
        ) : (
          <main className="room" data-signal={signal}>
            <Suspense
              fallback={<p role="status">{t('Подключение…', 'Connecting…')}</p>}
            >
              <Room {...display} />
            </Suspense>
          </main>
        )
      }
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
