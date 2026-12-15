import { useState } from 'react';
import { t } from '../language';
import {
  StationModule,
  Dock,
  type Point,
  type ModuleState,
} from '../signaliki/StationModule';
import { Ship, type Project } from './Ships';

import { ids, projectNames } from './projects';

const positions: Record<Project, [Point, Point]> = {
  station: [
    { x: 50, y: 13 },
    { x: 50, y: 20 },
  ],
  radio: [
    { x: 24, y: 43 },
    { x: 16, y: 42 },
  ],
  studio: [
    { x: 76, y: 43 },
    { x: 84, y: 42 },
  ],
  podcasts: [
    { x: 24, y: 76 },
    { x: 35, y: 72 },
  ],
  arcade: [
    { x: 76, y: 76 },
    { x: 65, y: 72 },
  ],
};
const links: [Project, Project][] = [
  ['radio', 'station'],
  ['station', 'studio'],
  ['radio', 'podcasts'],
  ['podcasts', 'arcade'],
  ['arcade', 'studio'],
];

function Sky() {
  return (
    <svg className="sky" aria-hidden="true" width="100%" height="100%">
      <g fill="none" stroke="var(--line)">
        <ellipse cx="50%" cy="53%" rx="47%" ry="37%" strokeDasharray="3 7" />
        <ellipse
          cx="50%"
          cy="50%"
          rx="36%"
          ry="48%"
          transform="rotate(-16)"
          style={{ transformOrigin: 'center' }}
        />
        <ellipse
          cx="50%"
          cy="50%"
          rx="63%"
          ry="24%"
          transform="rotate(-16)"
          style={{ transformOrigin: 'center' }}
        />
      </g>
      {Array.from({ length: 220 }, (_, i) => (
        <text
          key={i}
          x={1 + (Math.abs(Math.sin(i * 12.01) * 8675) % 98) + '%'}
          y={((i * 37.412838) % 99) + '%'}
          fontSize={i % 13 === 0 ? 15 : 10}
          fill="currentColor"
          className={i % 4 === 0 ? 'breathe' : ''}
          style={{ animationDelay: -i * 0.52 + 's' }}
        >
          {i % 13 === 0 ? '+' : i % 9 === 0 ? '○' : '.'}
        </text>
      ))}
    </svg>
  );
}

export function MapView({
  selected,
  select,
  wide,
}: {
  selected: Project;
  select: (id: Project) => void;
  wide: boolean;
}) {
  const [list, setList] = useState(false);
  const names = projectNames();
  const data: Record<Project, [ModuleState, string, string]> = {
    station: [
      'active',
      t('В эфире', 'On air'),
      t(
        'Ночная смена · Музыка и разговоры',
        'Night shift · Music and conversation'
      ),
    ],
    radio: [
      'idle',
      t('Настроить', 'Tune in'),
      t(
        'Одна волна для двоих. Введите тестовый код.',
        'One wave for two. Enter the sample code.'
      ),
    ],
    studio: [
      'active',
      t('2 источника', '2 sources'),
      t('Пульт ведущего · Сцена и микшер', 'Host controls · Scene and mixer'),
    ],
    podcasts: [
      'update',
      t('Новый выпуск', 'New episode'),
      t('Эхо города · Выпуск 03 · 18 мин', 'City echoes · Episode 03 · 18 min'),
    ],
    arcade: [
      'fault',
      t('Сбой', 'Fault'),
      t(
        'Связь с модулем потеряна. Игры временно недоступны.',
        'Module offline. Games temporarily unavailable.'
      ),
    ],
  };
  const action = {
    station: t('Смотреть', 'Watch'),
    radio: t('Настроить', 'Tune in'),
    studio: t('Открыть пульт', 'Open controls'),
    podcasts: t('О выпуске', 'Episode info'),
    arcade: t('О сбое', 'Fault info'),
  };
  const point = (id: Project) => positions[id][wide ? 1 : 0];
  return (
    <main className="map-view">
      <div className="map-bar">
        <h1 tabIndex={-1}>
          {t('Модули', 'Modules')}{' '}
          <span className="sl-meta">
            {' '}
            / {String(ids.length).padStart(2, '0')}
          </span>
        </h1>
        <button className="plain" onClick={() => setList(!list)}>
          {list ? t('⊹ Карта', '⊹ Map') : t('☰ Список', '☰ List')}
        </button>
      </div>
      <div className={list ? 'project-list' : 'board'}>
        {!list && (
          <>
            <Sky />
            <svg
              aria-hidden="true"
              className="links"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              {links.map(([from, to]) => (
                <Dock
                  key={from + to}
                  from={point(from)}
                  to={point(to)}
                  flowing={data[from][0] !== 'fault' && data[to][0] !== 'fault'}
                />
              ))}
            </svg>
          </>
        )}
        {ids.map((id) => (
          <StationModule
            key={id}
            signal={id}
            name={names[id]}
            position={list ? undefined : point(id)}
            state={data[id][0]}
            status={data[id][1]}
            selected={id === selected}
            onSelect={() => select(id)}
          >
            {!list && selected === id && (
              <svg className="echo" viewBox="-100 -100 200 200">
                {[70, 80, 90].map((r, k) => (
                  <g key={r} opacity={0.85 - k * 0.23}>
                    {Array.from({ length: 48 }, (_, i) => (
                      <text
                        key={i}
                        x="0"
                        y={-r}
                        transform={`rotate(${i * 7.5 + k * 3})`}
                      >
                        {(i + k) % 7 === 0
                          ? '+'
                          : (i + k) % 4 === 0
                            ? 'o'
                            : '.'}
                      </text>
                    ))}
                  </g>
                ))}
              </svg>
            )}
            <Ship project={id} />
          </StationModule>
        ))}
      </div>
      <div className="readout" data-signal={selected}>
        <div aria-live="polite">
          <h2>{names[selected]}</h2>
          <p>{data[selected][2]}</p>
        </div>
        <a className="sl-action" href={'#' + selected}>
          {action[selected]} ↗
        </a>
      </div>
    </main>
  );
}
