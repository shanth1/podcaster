import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { t, useLanguage } from '../language';
import { Shell } from '../Shell';
import { Action, DigitField } from '../signaliki/controls';
import { Tuner, type Display } from '../signaliki/graphics';
import './radio.css';

// Public sample for the local template. No invitation or device is used.
const sample = '731904';

function Receiver(display: Display) {
  const [code, setCode] = useState('');
  const tuned = code === sample;
  const mismatch = !tuned && code.length === sample.length;
  return (
    <main className="receiver" data-signal="radio">
      <Tuner {...display} count={code.length} tuned={tuned} />
      <section>
        <div className="sl-meta">
          {t('Радио · Одна волна для двоих', 'Radio · One wave for two')}
        </div>
        <div role="status">
          <h1>
            {tuned
              ? t('На одной волне', 'Tuned in')
              : mismatch
                ? t('Коды не совпали', 'Codes do not match')
                : t('Настройтесь на волну', 'Tune in')}
          </h1>
        </div>
        <DigitField
          label={t('Ваш код Радио', 'Your Radio code')}
          length={sample.length}
          value={code}
          onChange={setCode}
          hint={
            mismatch
              ? undefined
              : t('Тестовый код', 'Sample code') +
                ' · ' +
                sample.slice(0, 3) +
                ' ' +
                sample.slice(3)
          }
          error={
            mismatch
              ? t('Проверьте все шесть цифр.', 'Check all six digits.')
              : undefined
          }
        />
        <Action onClick={() => setCode(tuned ? '' : sample)}>
          {tuned ? t('Сбросить', 'Reset') : t('Вставить код', 'Use sample')}
        </Action>
        <p>
          {t(
            'Локальный макет без связи и шифрования. Используйте только тестовый код.',
            'Local demo without a connection or encryption. Use the sample code only.'
          )}
        </p>
      </section>
    </main>
  );
}

export function Radio() {
  useLanguage();
  return (
    <Shell
      title={t('Радио · Сигналики', 'Radio · Signaliki')}
      tag={t('Радио / Демо', 'Radio / Demo')}
      backTo={location.pathname === '/radio' ? '/?module=radio' : undefined}
    >
      {(display) => <Receiver {...display} />}
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(<Radio />);
