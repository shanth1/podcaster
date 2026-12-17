import { useState } from 'react';
import { names, type Desk, type Config, type Mix } from './api';
import { t } from './language';
import { RangeControl } from './signaliki/controls';
import { Gauge } from './signaliki/instruments';

function formatLevel(value: number) {
  if (value === 0) return t('0% · −∞ dB', '0% · −∞ dB');
  const db = 40 * Math.log10(value / 100);
  return `${value}% · ${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

function Channel({
  name,
  value,
  change,
  busy,
}: {
  name: string;
  value: number;
  change: (v: number) => void;
  busy: boolean;
}) {
  const [draft, setDraft] = useState<number>();
  const commit = () => {
    if (!busy && draft !== undefined && draft !== value) change(draft);
    setDraft(undefined);
  };
  return (
    <div className="channel">
      <Gauge label={name} value={draft ?? value} max={200} />
      <RangeControl
        label={t('Громкость', 'Level') + ' · ' + name}
        max={200}
        step={5}
        value={draft ?? value}
        disabled={busy}
        format={formatLevel}
        onChange={(next) => {
          // Zero is also the mute command. Send it immediately instead of
          // depending on a pointer-up/blur event after a touch gesture.
          if (next === 0 && value !== 0 && !busy) {
            setDraft(undefined);
            change(0);
          } else {
            setDraft(next);
          }
        }}
        onPointerUp={commit}
        onPointerCancel={() => setDraft(undefined)}
        onKeyUp={commit}
        onBlur={commit}
      />
      <small className="sl-meta" data-in-mix={(draft ?? value) > 0}>
        {(draft ?? value) > 0
          ? t('В миксе', 'In mix')
          : t('Вне микса · 0%', 'Out of mix · 0%')}
      </small>
    </div>
  );
}

export function Mixer({
  config,
  desk,
  update,
  busy,
  live,
  offline,
}: {
  config: Config;
  desk: Desk;
  update: (mix: Mix) => void;
  busy: boolean;
  live: boolean;
  offline: boolean;
}) {
  const m = desk.mix;
  const applied = m.applied === m.revision;
  return (
    <div className="mixer stack">
      <div className="selector">
        <label>
          {t('Сцена', 'Scene')}
          <select
            value={m.scene}
            disabled={busy}
            onChange={(e) => update({ ...m, scene: e.target.value })}
          >
            {config.scenes.map((s) => (
              <option value={s.id} key={s.id}>
                {t(s.name, s.en)}
              </option>
            ))}
          </select>
        </label>
        <small
          className="sl-meta"
          aria-live="polite"
          data-mix={offline ? 'unknown' : applied ? 'applied' : 'pending'}
        >
          {offline
            ? t('Данные устарели', 'Out of date')
            : !live
              ? t('Настройки эфира', 'Program settings')
              : !applied
                ? t('Применяем…', 'Applying…')
                : m.fallback
                  ? t('Резервная сетка', 'Grid fallback')
                  : t('Применено', 'Applied')}
        </small>
      </div>
      <div className="channels">
        {(['host', 'guest'] as const).map((k) => (
          <Channel
            key={k}
            name={names[k]}
            value={m[k]}
            change={(v) => update({ ...m, [k]: v })}
            busy={busy}
          />
        ))}
      </div>
      <p>
        {t(
          'Перцептивное усиление в эфире и записи. 100% — исходный уровень, 200% — +12 dB. На звук в звонке не влияет.',
          'Perceptual broadcast and recording gain. 100% is unity, 200% is +12 dB. Call audio stays unchanged.'
        )}
      </p>
    </div>
  );
}
