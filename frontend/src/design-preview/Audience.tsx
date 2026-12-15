import { useEffect, useState } from 'react';
import { t } from '../language';
import { SignalField, type Display } from '../signaliki/SignalField';
import { Cassette } from '../signaliki/Cassette';

function ChannelSwitch({ live }: { live: boolean }) {
  return (
    <div className="switch">
      <a href="#station" aria-current={live ? 'page' : undefined}>
        {t('Прямой эфир', 'Live show')}
      </a>
      <a href="#podcasts" aria-current={!live ? 'page' : undefined}>
        {t('Подкасты', 'Podcasts')}
      </a>
    </div>
  );
}

export function Live(display: Display) {
  const [paused, setPaused] = useState(false);
  const [choice, choose] = useState<number>();
  const options = [
    t('Город ночью', 'City at night'),
    t('На орбите', 'In orbit'),
  ];
  return (
    <>
      <div className="field planet">
        <SignalField
          shape="planet"
          {...display}
          motion={display.motion && !paused}
        />
        {choice !== undefined && (
          <span className="sl-meta">
            {t('Ваш выбор', 'Your pick')} · {options[choice]}
          </span>
        )}
      </div>
      <div className="console">
        <ChannelSwitch live />
        <div className="sl-meta">
          {t(
            '● Демоэфир · Заставка без звука',
            '● Demo stream · Silent animation'
          )}
        </div>
        <h1 tabIndex={-1}>{t('Ночная смена', 'Night shift')}</h1>
        <p>
          {t(
            'Музыка и разговоры после полуночи. Выберите тему следующего часа.',
            'Music and conversation after midnight. Pick the theme for the next hour.'
          )}
        </p>
        <div className="choices">
          {options.map((name, i) => (
            <button
              key={i}
              aria-pressed={choice === i}
              onClick={() => choose(i)}
            >
              {choice === i ? '●' : '○'} {name}
            </button>
          ))}
        </div>
        <p>
          {t(
            'Пробное голосование. Выбор виден только вам.',
            'Sample poll. Only you can see your choice.'
          )}
        </p>
        {display.motion && (
          <button className="sl-action" onClick={() => setPaused(!paused)}>
            {paused
              ? t('Продолжить заставку', 'Resume animation')
              : t('Остановить заставку', 'Pause animation')}
          </button>
        )}
      </div>
    </>
  );
}

const duration = 18 * 60;
const clock = (time: number) =>
  [Math.floor(time / 60), time % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');

export function Episode() {
  const [time, setTime] = useState(0);
  const [running, setRunning] = useState(false);
  const playing = running && time < duration;
  const title = t('Эхо города', 'City echoes');
  const chapters = [
    { at: 0, name: t('Последний трамвай', 'The last tram') },
    { at: 325, name: t('Голоса в вагоне', 'Voices on board') },
    { at: 752, name: t('Конечная', 'End of the line') },
  ];
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(
      () => setTime((value) => Math.min(value + 1, duration)),
      1000
    );
    return () => window.clearInterval(id);
  }, [playing]);

  return (
    <>
      <div className="deck">
        <Cassette
          title={'03 / ' + title}
          playing={playing}
          progress={time / duration}
        />
        <label className="transport sl-meta">
          {clock(time)}
          <input
            aria-label={t('Позиция', 'Position')}
            aria-valuetext={clock(time)}
            type="range"
            min={0}
            max={duration}
            value={time}
            onChange={(event) => setTime(+event.target.value)}
          />
          {clock(duration)}
        </label>
      </div>
      <div className="console">
        <ChannelSwitch live={false} />
        <div className="sl-meta">
          {t('Выпуск 03 · Макет без звука', 'Episode 03 · Silent demo')}
        </div>
        <h1 tabIndex={-1}>{title}</h1>
        <p>
          {t(
            'Звуки последнего трамвая и истории тех, кто едет домой.',
            'The last tram and the stories of those heading home.'
          )}
        </p>
        <button
          className="sl-action"
          onClick={() => {
            if (time === duration) setTime(0);
            setRunning(!playing);
          }}
        >
          {playing
            ? t('Ⅱ Пауза', 'Ⅱ Pause')
            : t('▷ Запустить кассету', '▷ Play tape')}
        </button>
        <div className="chapters">
          {chapters.map(({ at, name }, i) => (
            <button
              key={at}
              aria-current={
                time >= at && time < (chapters[i + 1]?.at ?? duration + 1)
                  ? 'true'
                  : undefined
              }
              onClick={() => setTime(at)}
            >
              <span className="sl-meta">{clock(at)}</span> {name}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
