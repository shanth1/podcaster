import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useState, useEffect } from 'react';
import { t, changeLanguage, useLanguage } from './language';
import { ActionLink } from './signaliki/controls';
import { Starfield } from './signaliki/graphics';
import { Surface, Toolbar, useMediaQuery } from './signaliki/surface';
import { Home } from './Home';
import './app.css';

document.documentElement.style.setProperty('--site-accent', __SITE__.accent);

const Room = lazy(() => import('./Room'));
const home = location.pathname === '/';
const signal =
  location.pathname === '/studio'
    ? 'studio'
    : location.pathname === '/guest'
      ? 'radio'
      : 'station';

export function App() {
  const english = useLanguage();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [paused, setPaused] = useState(
    () => localStorage.getItem('motion') === 'off'
  );
  const [dark, setDark] = useState(
    () =>
      (localStorage.getItem('theme') ??
        (matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark')) === 'dark'
  );
  const motion = !reduced && !paused;
  const theme = dark ? 'dark' : 'light';
  const name = t('сигналики', 'signaliki');
  useEffect(() => {
    if (home) document.title = name + ' · ' + __SITE__.title;
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute(
        'content',
        getComputedStyle(document.querySelector('.sl')!).backgroundColor
      );
  }, [theme, name]);
  return (
    <Surface className="sl-shell" theme={theme} motion={motion}>
      <Starfield dense={home} />
      <header>
        {home ? (
          <strong className="sl-word">{name}</strong>
        ) : (
          <ActionLink variant="quiet" href={'/?module=' + signal}>
            ← {t('Модули', 'Modules')}
          </ActionLink>
        )}
        <span className="sl-meta sl-tag">
          {__SITE__.title} · {__SITE__.tag}
        </span>
        <Toolbar
          english={english}
          changeLanguage={changeLanguage}
          dark={dark}
          motion={motion}
          reduced={reduced}
          toggleTheme={() => {
            localStorage.setItem('theme', dark ? 'light' : 'dark');
            setDark(!dark);
          }}
          toggleMotion={() => {
            localStorage.setItem('motion', paused ? 'on' : 'off');
            setPaused(!paused);
          }}
          labels={{
            language: t('Язык', 'Language'),
            theme: dark
              ? t('Светлая тема', 'Light theme')
              : t('Тёмная тема', 'Dark theme'),
            motion: reduced
              ? t('Движение отключено системой', 'Motion disabled by system')
              : motion
                ? t('Остановить движение', 'Pause motion')
                : t('Включить движение', 'Enable motion'),
          }}
        />
      </header>
      {home ? (
        <Home />
      ) : (
        <main className="room" data-signal={signal}>
          <Suspense
            fallback={<p role="status">{t('Подключение…', 'Connecting…')}</p>}
          >
            <Room theme={theme} motion={motion} />
          </Suspense>
        </main>
      )}
    </Surface>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
