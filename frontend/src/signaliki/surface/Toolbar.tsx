import { IconAction, Segments } from '../controls';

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
      <IconAction
        icon={motion ? 'pause' : 'play'}
        label={labels.motion}
        disabled={reduced}
        onClick={toggleMotion}
      />
      <IconAction
        icon={dark ? 'sun' : 'moon'}
        label={labels.theme}
        onClick={toggleTheme}
      />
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
