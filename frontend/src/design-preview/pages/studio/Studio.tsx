import './studio.css';
import { t } from '../../shared/i18n';
import { useState } from 'react';
import { SignalField, type Display } from '../../../signaliki/graphics';
import { Gauge } from '../../../signaliki/instruments';
import { Action, Segments } from '../../../signaliki/controls';
import { Indicator } from '../../../signaliki/indicators';
import type { Broadcast } from '../../entities/broadcast';
import { Mixer } from '../../features/mixer';

export function Studio({ model, ...display }: Display & { model: Broadcast }) {
  const { mix, record, setRecord, scene, setScene } = model;
  const [view, setView] = useState('broadcast');
  const names = [t('Ведущий', 'Host'), t('Гость', 'Guest')];
  const scenes = [t('Диалог', 'Dialogue'), ...names];
  return (
    <>
      <div className="desk">
        <div className="strip sl-meta">
          <span>
            {t('Сцена', 'Scene')} / {scenes[scene]}
          </span>
          <span role="status" className={record ? 'recording' : ''}>
            <Indicator
              state={record ? 'active' : 'idle'}
              label={
                record
                  ? t('Запись', 'Recording')
                  : t('Без записи', 'Not recording')
              }
            />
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
        <Segments
          label={t('Управление', 'Controls')}
          value={view}
          onChange={setView}
          options={[
            { value: 'broadcast', label: t('Эфир', 'Broadcast') },
            { value: 'mixer', label: t('Микшер', 'Mixer') },
          ]}
        />
        {view === 'mixer' ? (
          <Mixer model={model} channels={names} />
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
            <Action onClick={() => setRecord(!record)}>
              {record
                ? t('Остановить запись', 'Stop recording')
                : t('Начать запись', 'Start recording')}
            </Action>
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
