import { Icon } from '../../../signaliki/icons';
import { useState } from 'react';
import { t } from '../../shared/i18n';
import {
  Action,
  ActionLink,
  DigitField,
  Field,
  IconAction,
  SelectControl,
  RangeControl,
  Segments,
} from '../../../signaliki/controls';
import {
  Indicator,
  SegmentMeter,
  type IndicatorState,
} from '../../../signaliki/indicators';
import { StationModule } from '../../../signaliki/station';
import { SignalField, type Display } from '../../../signaliki/graphics';
import { Gauge, Cassette } from '../../../signaliki/instruments';
import { ModuleArt } from '../../entities/module';
import {
  Stack,
  Cluster,
  MediaFrame,
  SplitLayout,
  InlineNotice,
} from '../../../signaliki/surface';
import './catalog.css';

export function Catalog(display: Display) {
  const [state, setState] = useState<IndicatorState>('active');
  const [value, setValue] = useState(65);
  const [position, setPosition] = useState(35);
  const [sharing, setSharing] = useState(false);
  const [muted, setMuted] = useState(false);
  const [source, setSource] = useState('mic');
  const [digits, setDigits] = useState('');
  const [running, setRunning] = useState(false);
  const [selected, select] = useState(true);
  const states = {
    idle: t('Готов', 'Ready'),
    active: t('В работе', 'Active'),
    update: t('Новое', 'New'),
    fault: t('Сбой', 'Fault'),
    unknown: t('Нет данных', 'Unknown'),
  };
  return (
    <main className="catalog">
      <h1 tabIndex={-1}>{t('Компоненты', 'Components')}</h1>
      <p>
        {t(
          'Меняйте состояние, тему и движение. Все примеры работают локально.',
          'Try different states, themes and motion. Examples run locally.'
        )}
      </p>
      <section>
        <h2>StationModule · Indicator</h2>
        <div className="gallery-row">
          <StationModule
            signal="station"
            name={t('Отсек', 'Module')}
            state={state}
            status={states[state]}
            selected={selected}
            onSelect={() => select(!selected)}
          >
            <ModuleArt project="station" />
          </StationModule>
          <div className="states">
            {(Object.keys(states) as IndicatorState[]).map((id) => (
              <Action
                key={id}
                variant="secondary"
                aria-pressed={id === state}
                onClick={() => setState(id)}
              >
                <Indicator state={id} label={states[id]} />
              </Action>
            ))}
          </div>
        </div>
      </section>
      <section data-signal="studio">
        <h2>Gauge · SegmentMeter · RangeControl · SignalField</h2>
        <div className="gallery-row">
          <div className="instruments">
            <Gauge max={100} value={value} label={t('Уровень', 'Level')} />
            <div className="trace">
              <SignalField {...display} shape="wave" level={value / 100} />
            </div>
          </div>
          <div>
            <RangeControl
              label={t('Уровень', 'Level')}
              max={100}
              value={value}
              onChange={setValue}
            />
            <SegmentMeter
              label={t('Уровень', 'Level')}
              value={value}
              max={100}
            />
          </div>
        </div>
      </section>
      <section data-signal="radio">
        <h2>DigitField · Action · ActionLink</h2>
        <div className="gallery-row">
          <DigitField
            label={t('Четыре цифры', 'Four digits')}
            length={4}
            value={digits}
            onChange={setDigits}
            error={
              digits.length === 4 && digits !== '1200'
                ? t('Введите 1200', 'Enter 1200')
                : undefined
            }
            hint={t('Пример · 1200', 'Sample · 1200')}
          />
          <div className="states">
            <Action disabled={!digits} onClick={() => setDigits('')}>
              {t('Очистить', 'Clear')}
            </Action>
            <ActionLink variant="secondary" href="#radio">
              {t('Открыть радио', 'Open radio')} <Icon name="open" />
            </ActionLink>
          </div>
        </div>
      </section>
      <section data-signal="studio">
        <h2>MediaFrame · SplitLayout · IconAction</h2>
        <SplitLayout
          hasAside
          fill
          main={
            <MediaFrame
              fill
              frame={
                <SignalField
                  {...display}
                  shape="wave"
                  level={muted ? 0 : value / 100}
                />
              }
              footer={
                <Cluster>
                  <IconAction
                    icon={sharing ? 'screenStop' : 'screenShare'}
                    aria-pressed={sharing}
                    label={
                      sharing
                        ? t('Остановить показ', 'Stop sharing')
                        : t('Показать экран', 'Share screen')
                    }
                    onClick={() => setSharing(!sharing)}
                  />
                  <IconAction
                    icon={muted ? 'micOff' : 'mic'}
                    label={
                      muted
                        ? t('Включить микрофон', 'Unmute microphone')
                        : t('Выключить микрофон', 'Mute microphone')
                    }
                    onClick={() => setMuted(!muted)}
                  />
                  <Indicator
                    state={muted ? 'idle' : 'active'}
                    label={
                      muted
                        ? t('Микрофон выключен', 'Microphone off')
                        : t('Микрофон включён', 'Microphone on')
                    }
                  />
                </Cluster>
              }
            />
          }
          aside={
            <Stack>
              <Field
                label={t('Название канала', 'Channel name')}
                defaultValue={t('Голос', 'Voice')}
              />
              <SelectControl
                label={t('Источник', 'Source')}
                value={source}
                onChange={(event) => setSource(event.target.value)}
              >
                <option value="mic">
                  {t('Встроенный микрофон', 'Built-in microphone')}
                </option>
                <option value="usb">
                  {t('Внешний микрофон', 'External microphone')}
                </option>
              </SelectControl>
              <InlineNotice tone="info">
                {t(
                  'Демонстрация без доступа к устройствам.',
                  'Demo without device access.'
                )}
              </InlineNotice>
            </Stack>
          }
        />
      </section>
      <section data-signal="podcasts">
        <h2>Cassette · Segments</h2>
        <div className="gallery-row">
          <Cassette
            progress={position / 100}
            playing={running}
            title={t('Проба', 'Sample')}
          />
          <div>
            <RangeControl
              label={t('Позиция', 'Position')}
              max={100}
              value={position}
              onChange={setPosition}
            />
            <Segments
              label={t('Катушки', 'Reels')}
              options={[
                { value: 'play', label: t('Пуск', 'Play') },
                { value: 'stop', label: t('Пауза', 'Pause') },
              ]}
              value={running ? 'play' : 'stop'}
              onChange={(mode) => setRunning(mode === 'play')}
            />
          </div>
        </div>
      </section>
    </main>
  );
}
