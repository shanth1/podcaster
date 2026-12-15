import { useState } from 'react';
import { t } from '../language';
import { SignalField } from '../signaliki/SignalField';
import type { Project } from './Ships';

type Display = { theme: 'dark' | 'light'; motion: boolean };

function Radio(display: Display) {
  const [code, setCode] = useState('');
  const tuned = code === '731904';
  const error = code.length === 6 && !tuned;
  return (
    <>
      <div className="field">
        <SignalField
          shape="ring"
          level={tuned ? 1 : code.length / 9}
          {...display}
        />
        <span className="frequency sl-meta">
          {tuned ? '✓ 6 / 6' : '· ' + code.length + ' / 6 ·'}
        </span>
      </div>
      <div className="console">
        <div className="sl-meta">RADIO / 07</div>
        <h1 tabIndex={-1} aria-live="polite">
          {tuned
            ? t('На одной волне', 'Tuned in')
            : error
              ? t('Коды не совпали', 'Codes do not match')
              : t('Поймать волну', 'Tune in')}
        </h1>
        <label htmlFor="sample">
          {t('Тестовый код', 'Sample code')} · 731 904
        </label>
        <input
          id="sample"
          placeholder="······"
          autoComplete="off"
          inputMode="numeric"
          value={code}
          aria-invalid={error}
          aria-describedby="hint"
          onChange={(event) =>
            setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
          }
        />
        <button
          className="sl-action"
          onClick={() => setCode(tuned ? '' : '731904')}
        >
          {tuned ? t('Сбросить', 'Reset') : t('Вставить код', 'Use sample')}
        </button>
        <p id="hint">
          {error
            ? t('Проверьте все шесть цифр. ', 'Check all six digits. ')
            : ''}
          {t(
            'Макет без связи и шифрования.',
            'Demo without connection or encryption.'
          )}
        </p>
      </div>
    </>
  );
}

function Studio(display: Display) {
  const [levels, setLevels] = useState([100, 75]);
  const [scene, setScene] = useState(0);
  const [muted, setMuted] = useState(false);
  const [record, setRecord] = useState(false);
  const names = [t('Ведущий', 'Host'), t('Гость', 'Guest')];
  const mix = levels.map((value, i) => (!i && muted ? 0 : value));
  return (
    <>
      <div className="field">
        <SignalField
          shape="wave"
          level={(mix[0] + mix[1]) / 400}
          {...display}
        />
      </div>
      <div className="console">
        <div className="sl-meta" role="status">
          ● {t('Демоэфир', 'Demo stream')} /{' '}
          {record ? t('Запись', 'Recording') : t('Без записи', 'Not recording')}
        </div>
        <h1 tabIndex={-1}>{t('Пульт', 'Controls')}</h1>
        <label htmlFor="scene">{t('Сцена', 'Scene')}</label>
        <select
          id="scene"
          value={scene}
          onChange={(event) => setScene(Number(event.target.value))}
        >
          {[t('Диалог', 'Dialogue'), ...names].map((name, i) => (
            <option key={i} value={i}>
              {name}
            </option>
          ))}
        </select>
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
        <button onClick={() => setRecord(!record)}>
          {record
            ? t('Остановить запись', 'Stop recording')
            : t('Начать запись', 'Start recording')}
        </button>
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

export function ProjectView({
  project,
  ...display
}: Display & { project: Project }) {
  const [active, setActive] = useState(false);
  if (project === 'radio') return <Radio {...display} />;
  if (project === 'studio') return <Studio {...display} />;
  const station = project === 'station';
  const archive = project === 'podcasts';
  return (
    <>
      <div className="field">
        <SignalField
          shape={station ? 'planet' : archive ? 'wave' : 'ring'}
          level={archive ? 0.65 : 0.1}
          {...display}
          motion={display.motion && (!station || !active)}
        />
      </div>
      <div className="console">
        <div className="sl-meta">
          {station
            ? t('● Демоэфир', '● Demo stream')
            : archive
              ? t('Выпуск 03 / 18 мин', 'Episode 03 / 18 min')
              : t('! Сбой', '! Fault')}
        </div>
        <h1 tabIndex={-1}>
          {station
            ? t('Ночная смена', 'Night shift')
            : archive
              ? t('Эхо города', 'City echoes')
              : t('Игротека недоступна', 'Arcade unavailable')}
        </h1>
        <p>
          {station
            ? t(
                'Музыка и разговоры после полуночи. Макет заставки без звука и видео.',
                'Music and conversation after midnight. Silent placeholder demo.'
              )
            : archive
              ? t(
                  'Звуки последнего трамвая и истории тех, кто едет домой. Пример описания выпуска.',
                  'The last tram and the stories of those heading home. Sample episode description.'
                )
              : t(
                  'Модуль не отвечает. Остальные проекты работают.',
                  'No response from this module. Other projects are available.'
                )}
        </p>
        {station && display.motion && (
          <button className="sl-action" onClick={() => setActive(!active)}>
            {active
              ? t('Продолжить заставку', 'Resume animation')
              : t('Остановить заставку', 'Pause animation')}
          </button>
        )}
      </div>
    </>
  );
}
