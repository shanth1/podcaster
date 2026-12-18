import { engineLabel } from './engineLabel';
import { Fragment, useState } from 'react';
import { names } from './roles';
import type { Desk, Config, Mix } from './api';
import { t } from './language';
import { ScenePicker, RenderSettings } from './ScenePicker';
import { RangeControl } from './signaliki/controls';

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
      <RangeControl
        label={t('Усиление в программе', 'Program gain') + ' · ' + name}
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
        <ScenePicker
          config={config}
          desk={desk}
          busy={busy}
          update={update}
          live={live}
        />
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
                  ? t('Резерв · CPU', 'Fallback · CPU')
                  : t('Применено', 'Applied')}
          {live &&
            !offline &&
            applied &&
            m.actual &&
            !m.fallback &&
            ' · ' + engineLabel(m.actual)}
        </small>
      </div>
      <RenderSettings
        config={config}
        desk={desk}
        busy={busy}
        update={update}
        live={live}
      />
      <div className="channels">
        {Object.keys(m.levels)
          .sort((a, b) =>
            a === 'host' ? -1 : b === 'host' ? 1 : a.localeCompare(b)
          )
          .map((identity) => {
            const participant = desk.participants?.find(
              (item) => item.identity === identity
            );
            const name =
              identity === 'host'
                ? names.host
                : names.guest +
                  ' ' +
                  (participant?.name || identity.slice(6, 10).toUpperCase());
            const screenLevel = m.screenLevels?.[identity];
            return (
              <Fragment key={identity}>
                <Channel
                  name={name}
                  value={m.levels[identity]}
                  change={(value) =>
                    update({ ...m, levels: { ...m.levels, [identity]: value } })
                  }
                  busy={busy}
                />
                {screenLevel !== undefined && (
                  <Channel
                    name={t('Экран · ', 'Screen · ') + name}
                    value={screenLevel}
                    change={(value) =>
                      update({
                        ...m,
                        screenLevels: { ...m.screenLevels, [identity]: value },
                      })
                    }
                    busy={busy}
                  />
                )}
              </Fragment>
            );
          })}
      </div>
    </div>
  );
}
