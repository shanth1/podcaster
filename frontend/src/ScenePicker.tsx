import { engineLabel } from './engineLabel';
import { useRef, useState, useLayoutEffect } from 'react';
import type { Config, Desk, Mix, Panel, Engine, VideoSource } from './api';
import { t } from './language';
import { names } from './roles';
import { Action, SelectControl } from './signaliki/controls';
import './scenes.css';

type Props = {
  desk: Desk;
  busy: boolean;
  live: boolean;
  update: (mix: Mix) => void;
};
export function RenderSettings({ desk, busy, live, update }: Props) {
  const m = desk.mix;
  const modes = ['auto', 'server', 'cpu', 'gpu'] as const;
  return (
    <details className="render-settings">
      <summary>
        {t('Рендер', 'Rendering')} · {engineLabel(m.engine)}
      </summary>
      <SelectControl
        label={t('Сборка кадра', 'Frame composition')}
        value={m.engine}
        disabled={busy}
        onChange={(e) => update({ ...m, engine: e.target.value as Engine })}
      >
        {modes.map((id) => (
          <option
            key={id}
            value={id}
            disabled={id !== 'auto' && !desk.engines?.[id]}
          >
            {engineLabel(id)}
            {id !== 'auto' && !desk.engines?.[id]
              ? t(' · недоступен', ' · unavailable')
              : ''}
          </option>
        ))}
      </SelectControl>
      <p className="hint">
        {m.engine === 'auto'
          ? t(
              'Приоритет у GPU. При сбое Bevy тот же воркер продолжит на CPU.',
              'Prefers GPU. If Bevy fails, the same worker continues on CPU.'
            )
          : m.engine === 'gpu'
            ? t(
                'Только GPU. Сбой Bevy остановит программу.',
                'GPU only. Bevy failure will stop the program.'
              )
            : m.engine === 'server'
              ? t(
                  'На сервере нужен запущенный CPU-воркер.',
                  'Requires a worker running on the server.'
                )
              : t(
                  'Без Bevy. Приоритет у серверного воркера.',
                  'Without Bevy. Prefers the server worker.'
                )}
      </p>
      {live && (
        <p className="hint">
          {t(
            'Сменить режим можно после остановки программы.',
            'Stop the program to change mode.'
          )}
        </p>
      )}
    </details>
  );
}

function Diagram({
  panels,
  sources,
  effect,
}: {
  panels: Panel[];
  sources: VideoSource[];
  effect: Mix['effect'];
}) {
  return (
    <svg
      viewBox="0 0 1280 720"
      aria-hidden="true"
      className="scene-map"
      data-effect={effect}
    >
      {panels.map(
        ({ Source: i, X: x, Y: y, Width: w, Height: h, Cube: c }, index) => {
          const screen = sources[i]?.kind === 'screen';
          const size = Math.min(154, h * 0.58, w * 0.45);
          return (
            <g
              key={index}
              transform={`translate(${x} ${y})`}
              fill={
                screen ? 'var(--aqua)' : i === 0 ? 'var(--blue)' : '#444b62'
              }
              stroke="var(--night)"
              strokeWidth={12}
            >
              {c ? (
                <g transform="translate(50 24)">
                  <path d="M310 10 616 120 566 504 270 646 10 452 28 126Z" />
                  <path
                    d="M28 126 316 264 616 120 M316 264 270 646"
                    fill="none"
                  />
                </g>
              ) : (
                <rect width={w} height={h} rx={18} />
              )}
              <text
                x={c ? w * 0.28 : w / 2}
                y={c ? h * 0.52 : h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                stroke="none"
                fill={i === 0 || screen ? 'var(--night)' : 'var(--paper)'}
                fontSize={size}
              >
                {i + 1}
              </text>
            </g>
          );
        }
      )}
    </svg>
  );
}

function sourceName({ kind, owner }: VideoSource) {
  const name =
    owner === 'host'
      ? names.host
      : names.guest + ' ' + owner.slice(6, 10).toUpperCase();
  return kind === 'screen' ? t('Экран · ', 'Screen · ') + name : name;
}

export function ScenePicker({
  config,
  desk,
  busy,
  live,
  update,
}: Props & { config: Config }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Mix>();
  const open = !!draft;
  useLayoutEffect(() => {
    if (open) ref.current?.showModal();
  }, [open]);
  const m = desk.mix;
  const current = config.scenes.find((s) => s.id === m.scene);
  const layout = (id: string) => desk.layouts?.[id] ?? [];
  const stale = draft && draft.revision !== m.revision;
  function move(i: number, to: number) {
    if (!draft) return;
    const sources = draft.sources.slice();
    sources.splice(to, 0, ...sources.splice(i, 1));
    setDraft({ ...draft, sources });
  }
  return (
    <>
      <Action
        className="scene-open"
        variant="secondary"
        aria-haspopup="dialog"
        data-current-scene={m.scene}
        data-sources={m.sources.length}
        onClick={() => {
          setDraft(m);
        }}
      >
        <Diagram
          panels={layout(m.scene)}
          sources={m.sources}
          effect={m.effect}
        />
        <span>
          {t('Сцены', 'Scenes')} · {current && t(current.name, current.en)}{' '}
          {m.effect === 'mono'
            ? t('· Ч/Б', '· B&W')
            : m.effect === 'sepia'
              ? t('· Сепия', '· Sepia')
              : ''}
        </span>
      </Action>
      <dialog
        ref={ref}
        className="scene-dialog"
        aria-labelledby="scene-title"
        onClose={() => setDraft(undefined)}
      >
        {draft && (
          <>
            <div className="strip scene-heading">
              <h2 id="scene-title">{t('Сцены', 'Scenes')}</h2>
              <Action variant="quiet" onClick={() => ref.current?.close()}>
                {t('Отмена', 'Cancel')}
              </Action>
            </div>
            <div className="scene-body">
              <div>
                <p className="hint">
                  {draft.sources.length >= 2
                    ? t(
                        'Номера на схемах совпадают с порядком источников.',
                        'Numbers match the source order.'
                      )
                    : t(
                        'Для сравнения показан пример с четырьмя источниками.',
                        'Example with four sources for comparison.'
                      )}
                </p>
                <div className="scene-gallery">
                  {config.scenes.map((s) => {
                    const panels = layout(s.id);
                    const selected = draft.scene === s.id;
                    return (
                      <Action
                        key={s.id}
                        data-scene={s.id}
                        variant="secondary"
                        aria-pressed={selected}
                        onClick={() => setDraft({ ...draft, scene: s.id })}
                      >
                        <Diagram
                          panels={panels}
                          sources={draft.sources}
                          effect={draft.effect}
                        />
                        <span>
                          {selected ? '✓ ' : ''}
                          {t(s.name, s.en)}
                        </span>
                      </Action>
                    );
                  })}
                </div>
              </div>
              <div className="scene-order">
                <h3>{t('Порядок в кадре', 'Source order')}</h3>
                <p className="hint">
                  {t(
                    'Первый занимает главное место. Звук меняется в микшере.',
                    'The first source takes the main slot. Adjust audio in the mixer.'
                  )}
                </p>
                {draft.sources.map((src, i) => {
                  const label = sourceName(src);
                  const visible = layout(draft.scene).some(
                    (p) => p.Source === i
                  );
                  return (
                    <div
                      key={src.owner + src.kind}
                      data-kind={src.kind}
                      className="source-row"
                    >
                      <b>{i + 1}</b>
                      <span>
                        {label}
                        {!visible && (
                          <small>{t('Вне кадра', 'Off camera')}</small>
                        )}
                      </span>
                      {(
                        [
                          [0, '⇈', t('На первое место', 'Move to first')],
                          [i - 1, '↑', t('Выше', 'Move up')],
                          [i + 1, '↓', t('Ниже', 'Move down')],
                        ] as const
                      ).map(([to, icon, title]) => (
                        <Action
                          key={title}
                          variant="quiet"
                          title={title}
                          aria-label={title + ' · ' + label}
                          disabled={
                            to === i || to < 0 || to >= draft.sources.length
                          }
                          onClick={() => move(i, to)}
                        >
                          {icon}
                        </Action>
                      ))}
                    </div>
                  );
                })}
                <SelectControl
                  label={t('Цвет программы', 'Program color')}
                  value={draft.effect}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      effect: e.target.value as Mix['effect'],
                    })
                  }
                >
                  <option value="">{t('Без эффекта', 'No effect')}</option>
                  <option value="mono">
                    {t('Чёрно-белый', 'Black and white')}
                  </option>
                  <option value="sepia">{t('Сепия', 'Sepia')}</option>
                </SelectControl>
              </div>
            </div>
            <div className="strip scene-footer">
              {stale ? (
                <>
                  <span role="alert">
                    {t(
                      'Состав или микс изменился. Загрузите текущие настройки.',
                      'Sources or mix changed. Reload current settings.'
                    )}
                  </span>
                  <Action variant="secondary" onClick={() => setDraft(m)}>
                    {t('Обновить', 'Reload')}
                  </Action>
                </>
              ) : (
                <>
                  <span className="hint">
                    {busy
                      ? t(
                          'Нет связи или выполняется команда',
                          'Offline or command pending'
                        )
                      : live
                        ? t(
                            'Изменится текущая программа',
                            'Changes the current program'
                          )
                        : t('Настройки следующего запуска', 'For the next run')}
                  </span>
                  <Action
                    disabled={busy}
                    onClick={() => {
                      update(draft);
                      ref.current?.close();
                    }}
                  >
                    {t('Применить', 'Apply')}
                  </Action>
                </>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
