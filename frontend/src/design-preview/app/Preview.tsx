import { Icon } from '../../signaliki/icons';
import { useState } from 'react';
import { useRoute } from './useRoute';
import { t, useLanguage, changeLanguage } from '../shared/i18n';
import { Surface, Toolbar, useMediaQuery } from '../../signaliki/surface';
import { ActionLink } from '../../signaliki/controls';
import { Starfield } from '../../signaliki/graphics';
import { projectNames, type Project } from '../entities/module';
import { useBroadcast } from '../entities/broadcast';
import { Home } from '../pages/home';
import { Radio } from '../pages/radio';
import { Studio } from '../pages/studio';
import { Live, Episode } from '../pages/channel';
import { Lounge } from '../pages/lounge';
import { Catalog } from '../pages/catalog';
import './preview.css';

export function Preview() {
  const english = useLanguage();
  const { route, selected, select } = useRoute();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [paused, setPaused] = useState(false);
  const [dark, setDark] = useState(
    () => !matchMedia('(prefers-color-scheme: light)').matches
  );
  const motion = !reduced && !paused;
  const theme = dark ? 'dark' : 'light';
  const motionLabel = reduced
    ? t('Движение отключено системой', 'Motion disabled by system')
    : motion
      ? t('Остановить движение', 'Pause motion')
      : t('Включить движение', 'Enable motion');
  const themeLabel = dark
    ? t('Светлая тема', 'Light theme')
    : t('Тёмная тема', 'Dark theme');
  const model = useBroadcast();
  const [choice, choose] = useState<number>();
  const pages: Record<Project, React.ReactNode> = {
    radio: <Radio motion={motion} theme={theme} />,
    station: (
      <Live choice={choice} onChoose={choose} motion={motion} theme={theme} />
    ),
    podcasts: <Episode />,
    studio: <Studio model={model} motion={motion} theme={theme} />,
    arcade: <Lounge />,
  };
  return (
    <Surface className="sl-shell preview" theme={theme} motion={motion}>
      <Starfield dense={!route} />
      <header>
        {route ? (
          <ActionLink variant="quiet" className="back" href="#">
            <Icon name="back" />
            {t('Модули', 'Modules')}
          </ActionLink>
        ) : (
          <strong className="sl-word">{t('сигналики', 'signaliki')}</strong>
        )}
        <span className="sl-meta sl-tag">{t('макет', 'demo')}</span>
        <Toolbar
          english={english}
          changeLanguage={changeLanguage}
          dark={dark}
          toggleTheme={() => setDark(!dark)}
          motion={motion}
          reduced={reduced}
          toggleMotion={() => setPaused(!paused)}
          labels={{
            language: t('Язык', 'Language'),
            theme: themeLabel,
            motion: motionLabel,
          }}
        />
      </header>
      {route === 'components' ? (
        <Catalog theme={theme} motion={motion} />
      ) : route ? (
        <main
          className="project"
          data-signal={route}
          aria-label={projectNames()[route]}
        >
          {pages[route]}
        </main>
      ) : (
        <Home
          selected={selected}
          select={select}
          status={{ mix: model.mix, record: model.record }}
          voted={choice !== undefined}
        />
      )}
    </Surface>
  );
}
