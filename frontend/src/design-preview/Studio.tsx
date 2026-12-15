import { useState } from 'react';
import { t } from '../language';
import { SignalField, type Display } from '../signaliki/SignalField';
import { Gauge } from '../signaliki/Gauge';

export function Studio(display: Display) {
  const [levels, setLevels] = useState([100, 75]);
  const [scene, setScene] = useState(0);
  const [muted, setMuted] = useState(false);
  const [record, setRecord] = useState(false);
  const [mixer, setMixer] = useState(false);
  const names = [t('Ведущий', 'Host'), t('Гость', 'Guest')];
  const scenes = [t('Диалог', 'Dialogue'), ...names];
  const mix = levels.map((level, i) => (!i && muted ? 0 : level));

  return (
    <>
      <div className="desk">
        <div className="strip sl-meta">
          <span>
            {t('Сцена', 'Scene')} / {scenes[scene]}
          </span>
          <span role="status" className={record ? 'recording' : ''}>
            {record
              ? t('● Запись', '● Recording')
              : t('○ Без записи', '○ Not recording')}
          </span>
        </div>
        <div className="meters">
          {mix.map((value, i) => (
            <Gauge key={i} value={value} max={200} label={names[i]} />
          ))}
        </div>
        <div className="scope">
          <SignalField
            shape="wave"
            level={(mix[0] + mix[1]) / 400}
            {...display}
          />
        </div>
      </div>
      <div className="console">
        <div className="sl-meta">
          {t('Рубка · Демоэфир', 'Bridge · Demo stream')}
        </div>
        <h1 tabIndex={-1}>{t('Ночная смена', 'Night shift')}</h1>
        <div className="switch">
          <button aria-pressed={!mixer} onClick={() => setMixer(false)}>
            {t('Эфир', 'Broadcast')}
          </button>
          <button aria-pressed={mixer} onClick={() => setMixer(true)}>
            {t('Микшер', 'Mixer')}
          </button>
        </div>
        {mixer ? (
          <>
            {names.map((name, i) => (
              <label className="gain" key={i}>
                <span>{name}</span>
                <output>{mix[i]}%</output>
                <input
                  aria-label={name}
                  type="range"
                  min="0"
                  max="200"
                  step="5"
                  disabled={!i && muted}
                  value={mix[i]}
                  onChange={(event) =>
                    setLevels(
                      levels.map((v, k) =>
                        k === i ? Number(event.target.value) : v
                      )
                    )
                  }
                />
              </label>
            ))}
            <button className="sl-action" onClick={() => setMuted(!muted)}>
              {muted
                ? t('Включить микрофон', 'Unmute mic')
                : t('Выключить микрофон', 'Mute mic')}
            </button>
          </>
        ) : (
          <>
            <label htmlFor="scene">{t('Сцена', 'Scene')}</label>
            <select
              id="scene"
              value={scene}
              onChange={(event) => setScene(Number(event.target.value))}
            >
              {scenes.map((name, i) => (
                <option key={i} value={i}>
                  {name}
                </option>
              ))}
            </select>
            <button className="sl-action" onClick={() => setRecord(!record)}>
              {record
                ? t('Остановить запись', 'Stop recording')
                : t('Начать запись', 'Start recording')}
            </button>
          </>
        )}
        <p>
          {t(
            'Симуляция. Устройства и эфир не подключены.',
            'Simulation. No devices or broadcast connected.'
          )}
        </p>
      </div>
    </>
  );
}
