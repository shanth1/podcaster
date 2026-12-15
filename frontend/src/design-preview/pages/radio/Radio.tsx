import { useState } from 'react';
import { t } from '../../shared/i18n';
import type { Display } from '../../../signaliki/graphics';
import { Action, DigitField } from '../../../signaliki/controls';
import { Tuner } from '../../features/tuning';

const sample = '731904';
export function Radio(display: Display) {
  const [code, setCode] = useState('');
  const tuned = code === sample;
  const error = code.length === sample.length && !tuned;
  return (
    <>
      <Tuner {...display} count={code.length} tuned={tuned} />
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
        <DigitField
          label={t('Тестовый код', 'Sample code') + ' · 731 904'}
          length={sample.length}
          value={code}
          onChange={setCode}
          error={
            error
              ? t('Проверьте все шесть цифр.', 'Check all six digits.')
              : undefined
          }
        />
        <Action onClick={() => setCode(tuned ? '' : sample)}>
          {tuned ? t('Сбросить', 'Reset') : t('Вставить код', 'Use sample')}
        </Action>
        <p>
          {t(
            'Макет без связи и шифрования.',
            'Demo without connection or encryption.'
          )}
        </p>
      </div>
    </>
  );
}
