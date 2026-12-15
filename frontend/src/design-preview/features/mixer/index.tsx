import { t } from '../../shared/i18n';
import type { MixerControls } from '../../entities/broadcast';
import { Action, RangeControl } from '../../../signaliki/controls';

export function Mixer({
  channels,
  model,
}: {
  channels: string[];
  model: MixerControls;
}) {
  const { mix, muted, setGain, setMuted } = model;
  return (
    <>
      {channels.map((name, i) => (
        <RangeControl
          key={i}
          label={name}
          value={mix[i]}
          max={200}
          step={5}
          format={(n) => n + '%'}
          disabled={!i && muted}
          onChange={(v) => setGain(i, v)}
        />
      ))}
      <Action onClick={() => setMuted(!muted)}>
        {muted
          ? t('Включить микрофон', 'Unmute mic')
          : t('Выключить микрофон', 'Mute mic')}
      </Action>
    </>
  );
}
