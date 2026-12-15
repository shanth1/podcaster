import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { changeLanguage, t, useLanguage } from '../language';
import '../signaliki/theme.css';
import './preview.css';
import './instruments.css';
import { MapView } from './Map';
import { projectFromHash, projectNames, type Project } from './projects';
import { ProjectView } from './Views';

function useQuery(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const handleChange = () => setMatches(media.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [query]);
  return matches;
}

export function Preview() {
  useLanguage();
  const wide = useQuery('(min-width: 720px)');
  const reduced = useQuery('(prefers-reduced-motion: reduce)');
  const [dark, setDark] = useState(
    () => !matchMedia('(prefers-color-scheme: light)').matches
  );
  const [paused, setPaused] = useState(false);
  const [selected, select] = useState<Project>(projectFromHash() ?? 'station');
  const [inside, setInside] = useState(!!projectFromHash());
  const page = useRef<HTMLDivElement>(null);
  const theme = dark ? 'dark' : 'light';
  const motion = !paused && !reduced;
  const title = projectNames()[selected];
  useEffect(() => {
    function handleHashChange() {
      const id = projectFromHash();
      if (id) select(id);
      setInside(!!id);
      requestAnimationFrame(() => {
        page.current
          ?.querySelector<HTMLElement>('h1')
          ?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      });
    }
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);
  const motionLabel = reduced
    ? t('Движение отключено системой', 'Motion disabled by system')
    : motion
      ? t('Остановить движение', 'Pause motion')
      : t('Включить движение', 'Enable motion');
  const themeLabel = dark
    ? t('Светлая тема', 'Light theme')
    : t('Тёмная тема', 'Dark theme');
  return (
    <div
      className="sl preview"
      data-theme={theme}
      data-motion={motion ? 'on' : 'off'}
      ref={page}
    >
      <header>
        {inside ? (
          <button
            className="plain back"
            onClick={() => {
              location.hash = '';
            }}
          >
            ← {t('Модули', 'Modules')}
          </button>
        ) : (
          <strong className="word">{t('сигналики', 'signaliki')}</strong>
        )}
        <span className="sl-meta">{t('макет', 'demo')}</span>
        <nav>
          <button
            className="plain"
            aria-label={motionLabel}
            title={motionLabel}
            disabled={reduced}
            onClick={() => setPaused(!paused)}
          >
            {motion ? 'Ⅱ' : '▷'}
          </button>
          <button
            className="plain"
            aria-label={themeLabel}
            title={themeLabel}
            onClick={() => setDark(!dark)}
          >
            {dark ? '☼' : '◐'}
          </button>
          <button className="plain lang" onClick={changeLanguage}>
            {t('EN', 'RU')}
          </button>
        </nav>
      </header>
      {inside ? (
        <main className="project" aria-label={title} data-signal={selected}>
          <ProjectView
            key={selected}
            project={selected}
            theme={theme}
            motion={motion}
          />
        </main>
      ) : (
        <MapView
          selected={selected === 'podcasts' ? 'station' : selected}
          select={select}
          wide={wide}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Preview />);
