import { useState } from 'react';
import { t } from '../language';
import {
  StationModule,
  Dock,
  type Layout,
  type ModuleState,
} from '../signaliki/StationModule';
import { Ship } from './Ships';
import { Sky, Truss } from './Orbit';
import { modules, projectNames, type Module } from './projects';

const desktop: Layout<Module> = {
  width: 1080,
  height: 540,
  hub: { x: 540, y: 302 },
  slots: {
    station: { x: 540, y: 302 },
    studio: { x: 540, y: 144, above: true },
    radio: { x: 284, y: 302 },
    arcade: { x: 796, y: 302 },
  },
};
const phone: Layout<Module> = {
  width: 460,
  height: 700,
  hub: { x: 230, y: 329 },
  slots: {
    station: { x: 230, y: 530 },
    studio: { x: 230, y: 164, above: true },
    radio: { x: 104, y: 329 },
    arcade: { x: 356, y: 329 },
  },
};

function directory(): Record<
  Module,
  { state: ModuleState; status: string; detail: string; action: string }
> {
  return {
    station: {
      state: 'active',
      status: t('В эфире', 'Live'),
      detail: t(
        'Ночная смена · Прямой эфир и подкасты',
        'Night shift · Live show and podcasts'
      ),
      action: t('Смотреть', 'Watch'),
    },
    radio: {
      state: 'idle',
      status: t('Для двоих', 'For two'),
      detail: t(
        'Настройте общую волну по коду из шести цифр.',
        'Tune in together with a six-digit code.'
      ),
      action: t('Настроить', 'Tune in'),
    },
    studio: {
      state: 'active',
      status: t('2 источника', '2 sources'),
      detail: t(
        'Управляйте сценой, звуком и записью эфира.',
        'Control the scene, audio mix and recording.'
      ),
      action: t('Открыть пульт', 'Open controls'),
    },
    arcade: {
      state: 'fault',
      status: t('Сбой', 'Fault'),
      detail: t(
        'Игровая зона временно недоступна.',
        'The games room is temporarily unavailable.'
      ),
      action: t('О сбое', 'Fault info'),
    },
  };
}

export function MapView({
  selected,
  select,
  wide,
}: {
  selected: Module;
  select: (id: Module) => void;
  wide: boolean;
}) {
  const [list, setList] = useState(false);
  const names = projectNames(),
    data = directory();
  const { width, height, hub, slots } = wide ? desktop : phone;
  const links = modules.map((id) => (
    <StationModule
      key={id}
      href={'#' + id}
      signal={id}
      name={names[id]}
      position={list ? undefined : { width, height, ...slots[id] }}
      state={data[id].state}
      status={data[id].status}
      selected={id === selected}
      onSelect={() => select(id)}
    >
      <Ship project={id} />
    </StationModule>
  ));
  return (
    <main className="map-view">
      <div className="map-bar">
        <h1 tabIndex={-1}>{t('Орбитальная станция', 'Orbital station')}</h1>
        <button className="plain" onClick={() => setList(!list)}>
          {list ? t('⊹ Станция', '⊹ Station') : t('☰ Список', '☰ List')}
        </button>
      </div>
      {list ? (
        <div className="project-list">{links}</div>
      ) : (
        <div className="board">
          <Sky />
          <div
            className="assembly"
            style={{ aspectRatio: width + '/' + height }}
          >
            <svg
              className="links"
              aria-hidden="true"
              viewBox={`0 0 ${width} ${height}`}
              stroke="var(--night)"
              strokeWidth="2"
              fill="var(--paper)"
            >
              <Truss
                width={width}
                y={wide ? hub.y : slots.studio.y}
                wide={wide}
              />
              {modules.map((id) => (
                <Dock
                  key={id}
                  from={hub}
                  to={slots[id]}
                  state={data[id].state}
                />
              ))}
              {!wide && (
                <g transform={`translate(${hub.x} ${hub.y})`}>
                  <circle r="32" />
                  <circle r="24" fill="var(--line)" />
                  <circle r="15" />
                  <path d="M-9 0H9M0-9V9" strokeWidth="4" />
                </g>
              )}
            </svg>
            {links}
          </div>
        </div>
      )}
      <div className="readout" data-signal={selected}>
        <div>
          <h2>{names[selected]}</h2>
          <p>{data[selected].detail}</p>
        </div>
        <a className="sl-action" href={'#' + selected}>
          {data[selected].action} ↗
        </a>
      </div>
    </main>
  );
}
