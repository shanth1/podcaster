import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { changeLanguage, t, useLanguage } from '../language';
import './radio.css';

// Public demo value only. A real session must confirm keys between peers.
const sample = '731904';

export function Receiver() {
  useLanguage();
  const [digits, setDigits] = useState('');
  const tuned = digits === sample;
  const mismatch = !tuned && digits.length === sample.length;

  return (
    <main>
      <header>
        <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
          <path
            d="M2 12v6m5-10v14m5-19v24m5-17v10m5-14v18m5-12v6"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
        <strong>RADIO</strong>
        <span>{t('Демо', 'Demo')}</span>
        <button onClick={changeLanguage} aria-label={t('English', 'Русский')}>
          {t('EN', 'RU')}
        </button>
      </header>
      <div className={tuned ? 'screen tuned' : 'screen'} aria-hidden="true">
        <div className="signal" />
        <span>CH 07 · LUNA</span>
        <span>{tuned ? 'RX / LOCK' : 'RX / —'}</span>
      </div>
      <div className="scale" aria-hidden="true">
        <i style={{ left: tuned ? '50%' : 14 + digits.length * 12 + '%' }} />
      </div>
      <div role="status">
        <h1>
          {tuned
            ? t('На одной волне', 'Tuned in')
            : mismatch
              ? t('Коды не совпали', 'Codes do not match')
              : t('Настройтесь на волну', 'Tune in')}
        </h1>
        <p>
          {tuned
            ? t(
                'Приёмник показывает тестовый кадр.',
                'The receiver shows a test image.'
              )
            : mismatch
              ? t('Проверьте все шесть цифр.', 'Check all six digits.')
              : t(
                  'Введите шесть цифр или вставьте код.',
                  'Enter six digits or use the sample code.'
                )}
        </p>
      </div>
      <div className="sample">
        {t('Тестовый код', 'Sample code')}
        <b>
          {sample.slice(0, 3)} {sample.slice(3)}
        </b>
      </div>
      <label htmlFor="code">{t('Ваш код', 'Your code')}</label>
      <div className="controls">
        <input
          id="code"
          autoComplete="off"
          inputMode="numeric"
          placeholder="······"
          value={digits}
          aria-invalid={mismatch}
          onChange={(event) =>
            setDigits(
              event.target.value.replace(/\D/g, '').slice(0, sample.length)
            )
          }
        />
        <button onClick={() => setDigits(tuned ? '' : sample)}>
          {tuned ? t('Сбросить', 'Reset') : t('Вставить код', 'Use sample')}
        </button>
      </div>
      <footer>
        {t(
          'Локальный макет · Без связи и шифрования',
          'Local demo · No connection or encryption'
        )}
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Receiver />);
