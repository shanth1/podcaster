import { useState } from 'react';
import { names, type Desk, type Config, type Mix } from './api';
import { t } from './language';
import { Action, RangeControl } from './signaliki/controls';
import { Gauge } from './signaliki/instruments';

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
  const [restore, setRestore] = useState(100);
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
        format={(v) => v + '%'}
        onChange={setDraft}
        onPointerUp={commit}
        onPointerCancel={() => setDraft(undefined)}
        onKeyUp={commit}
        onBlur={commit}
      />
      <Action
        variant="secondary"
        disabled={busy}
        aria-label={
          (value ? t('Отключить', 'Mute') : t('Вернуть', 'Unmute')) +
          ' · ' +
          name
        }
        onClick={() => {
          if (value) setRestore(value);
          change(value ? 0 : restore);
        }}
      >
        {value
          ? t('Убрать из микса', 'Mute in mix')
          : t('Вернуть в микс', 'Restore in mix')}
      </Action>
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
          'Усиление в эфире и записи. На звук в звонке не влияет.',
          'Gain for the broadcast and recording. Call audio stays unchanged.'
        )}
      </p>
    </div>
  );
}
