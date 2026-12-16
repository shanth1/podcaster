import { Action, Segments } from '../controls';

type Props = {
  english: boolean;
  changeLanguage: () => void;
  dark: boolean;
  toggleTheme: () => void;
  motion: boolean;
  reduced: boolean;
  toggleMotion: () => void;
  labels: { language: string; motion: string; theme: string };
};

export function Toolbar({
  english,
  changeLanguage,
  dark,
  toggleTheme,
  motion,
  reduced,
  toggleMotion,
  labels,
}: Props) {
  const lang = english ? 'en' : 'ru';
  return (
    <nav>
      <Action
        variant="quiet"
        aria-label={labels.motion}
        title={labels.motion}
        disabled={reduced}
        onClick={toggleMotion}
      >
        {motion ? 'Ⅱ' : '▷'}
      </Action>
      <Action
        variant="quiet"
        aria-label={labels.theme}
        title={labels.theme}
        onClick={toggleTheme}
      >
        {dark ? '☼' : '◐'}
      </Action>
      <Segments
        compact
        label={labels.language}
        value={lang}
        options={[
          { value: 'ru', label: 'RU', lang: 'ru' },
          { value: 'en', label: 'EN', lang: 'en' },
        ]}
        onChange={(v) => {
          if (v !== lang) changeLanguage();
        }}
      />
    </nav>
  );
}
