import { StationModule, Dock, type Layout } from './StationModule';
import { useMediaQuery } from '../surface';
import { modules, type Selection } from './model';
import { ModuleArt } from './ModuleArt';
import './home.css';
import { Truss } from './Structure';
import type { IndicatorState } from '../indicators';
import './station.css';

const desktop: Layout<Selection> = {
  width: 1120,
  height: 550,
  hub: { x: 560, y: 308 },
  slots: {
    station: { x: 560, y: 308 },
    contact: { x: 680, y: 150, above: true },
    studio: { x: 440, y: 150, above: true },
    radio: { x: 287, y: 308 },
    arcade: { x: 833, y: 308 },
  },
};
const phone: Layout<Selection> = {
  width: 460,
  height: 710,
  hub: { x: 230, y: 342 },
  slots: {
    station: { x: 230, y: 540 },
    contact: { x: 348, y: 159, above: true },
    studio: { x: 112, y: 159, above: true },
    radio: { x: 104, y: 342 },
    arcade: { x: 356, y: 342 },
  },
};

type Props = {
  names: Record<Selection, string>;
  contact?: boolean;
  selected: Selection;
  select: (id: Selection) => void;
  list: boolean;
  data: Record<
    Selection,
    {
      state: IndicatorState;
      status: string;
      indicators?: React.ReactNode;
      guests?: number;
      recording?: boolean;
    }
  >;
};
export function Station({
  names,
  selected,
  select,
  list,
  data,
  contact,
}: Props) {
  const wide = useMediaQuery('(min-width:720px)');
  const { width, height, hub, slots: layout } = wide ? desktop : phone;
  const slots = contact
    ? layout
    : { ...layout, studio: { ...layout.studio, x: hub.x } };
  const visible: readonly Selection[] = contact
    ? [...modules, 'contact']
    : modules;
  const controls = visible.map((id) => (
    <StationModule
      key={id}
      signal={id}
      name={names[id]}
      position={list ? undefined : { width, height, ...slots[id] }}
      selected={selected === id}
      onSelect={() => select(id)}
      controls="selection"
      state={data[id].state}
      status={data[id].status}
      indicators={data[id].indicators}
    >
      <ModuleArt
        project={id}
        guests={data[id].guests}
        recording={data[id].recording}
      />
    </StationModule>
  ));
  if (list) return <div className="project-list">{controls}</div>;
  return (
    <div className="board">
      <div className="assembly" style={{ aspectRatio: width + '/' + height }}>
        <svg
          aria-hidden="true"
          className="structure"
          viewBox={`0 0 ${width} ${height}`}
          stroke="var(--muted)"
          fill="var(--bg)"
        >
          <Truss
            width={width}
            y={wide ? hub.y : contact ? slots.station.y : slots.studio.y}
            wide={wide}
          />
          {visible.map((id) => (
            <Dock key={id} from={hub} to={slots[id]} state={data[id].state} />
          ))}
          {!wide && (
            <g transform={`translate(${hub.x} ${hub.y})`}>
              <circle r="33" />
              <circle r="27" strokeDasharray="2 3" strokeWidth="5" />
              <circle r="18" />
              <path d="M-10 0H10M0-10V10" />
            </g>
          )}
        </svg>
        {controls}
      </div>
    </div>
  );
}
