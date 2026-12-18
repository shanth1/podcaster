import { Icon } from './signaliki/icons';
import { useState, useEffect, type ReactNode } from 'react';
import { t, changeLanguage, useLanguage } from './language';
import { ActionLink } from './signaliki/controls';
import { Starfield, type Display } from './signaliki/graphics';
import { Surface, Toolbar, useMediaQuery } from './signaliki/surface';

type Props = {
  backTo?: string;
  tag: string;
  title?: string;
  dense?: boolean;
  children: (display: Display) => ReactNode;
};

export function Shell({ backTo, tag, title, dense = false, children }: Props) {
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
    if (title) document.title = title;
    const root = document.documentElement;
    const background = getComputedStyle(
      document.querySelector('.sl-shell')!
    ).backgroundColor;
    root.style.backgroundColor = background;
    root.style.colorScheme = theme;
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute('content', background);
  }, [theme, title]);
  return (
    <Surface className="sl-shell" theme={theme} motion={motion}>
      <Starfield dense={dense} />
      <header>
        {!backTo ? (
          <strong className="sl-word">{name}</strong>
        ) : (
          <ActionLink variant="quiet" href={backTo}>
            <Icon name="back" />
            {t('Модули', 'Modules')}
          </ActionLink>
        )}
        <span className="sl-meta sl-tag">{tag}</span>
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
      {children({ theme, motion })}
    </Surface>
  );
}
