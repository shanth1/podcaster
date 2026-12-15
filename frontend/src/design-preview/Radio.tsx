import { useState } from 'react';
import { t } from '../language';
import { SignalField, type Display } from '../signaliki/SignalField';

export function Radio(display: Display) {
  const [code, setCode] = useState('');
  const tuned = code === '731904';
  const error = code.length === 6 && !tuned;
  return (
    <>
      <div className="field dial">
        <SignalField
          shape="ring"
          level={tuned ? 1 : code.length / 9}
          {...display}
        />
        <svg
          aria-hidden="true"
          viewBox="-100 -100 200 200"
          fill="none"
          stroke="var(--edge)"
        >
          <circle r="95" strokeDasharray="0.8 4.174" />
          <circle r="98" strokeWidth="3" strokeDasharray="1 50.31" />
          {Array.from({ length: 6 }, (_, i) => (
            <path
              key={i}
              d="M-19-91h38"
              strokeWidth={i < code.length ? 4 : 1}
              stroke={i < code.length ? 'var(--dial)' : 'var(--line)'}
              transform={`rotate(${i * 60})`}
            />
          ))}
        </svg>
        <span className="frequency sl-meta">
          {tuned ? '✓ 6 / 6' : '· ' + code.length + ' / 6 ·'}
        </span>
      </div>
      <div className="console">
        <div className="sl-meta">
          {t('Радио · Одна волна для двоих', 'Radio · One wave for two')}
        </div>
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
