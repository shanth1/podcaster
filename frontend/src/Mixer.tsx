import { useState } from 'react';
import { names, type Desk, type Config, type Mix } from './api';
import { t } from './language';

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
  const label = t('Громкость', 'Level') + ' · ' + name;
  const commit = () => {
    if (draft !== undefined) {
      change(draft);
      setDraft(undefined);
    }
  };
  return (
    <div className="channel">
      <label>
        {name}
        <input
          type="range"
          aria-label={label}
          min={0}
          max={200}
          step={5}
          value={draft ?? value}
          disabled={busy}
          onChange={(e) => setDraft(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
      </label>
      <output>{draft ?? value}%</output>
      <button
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
        {value ? t('Убрать звук', 'Mute') : t('Вернуть звук', 'Unmute')}
      </button>
    </div>
  );
}
export function Mixer({
  config,
  desk,
  update,
  busy,
  live,
}: {
  config: Config;
  desk: Desk;
  update: (mix: Mix) => void;
  busy: boolean;
  live: boolean;
}) {
  const m = desk.mix;
  return (
    <div className="mixer">
      <div className="selector">
        <label>
          {t('Сцена', 'Scene')}{' '}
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
          aria-live="polite"
          data-mix={m.applied === m.revision ? 'applied' : 'pending'}
        >
          {live
            ? m.fallback
              ? t('Резервная сетка', 'Grid fallback')
              : m.applied === m.revision
                ? t('Применено', 'Applied')
                : t('Применяем…', 'Applying…')
            : t('Настройки эфира', 'Program settings')}
        </small>
      </div>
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
  );
}
