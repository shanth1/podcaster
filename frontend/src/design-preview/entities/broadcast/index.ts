import { useState } from 'react';
export type Broadcast = ReturnType<typeof useBroadcast>;
export type Status = Pick<Broadcast, 'mix' | 'record'>;
export type MixerControls = Pick<
  Broadcast,
  'mix' | 'muted' | 'setGain' | 'setMuted'
>;

export function useBroadcast() {
  const [levels, setLevels] = useState([100, 75]);
  const [scene, setScene] = useState(0);
  const [muted, setMuted] = useState(false);
  const [record, setRecord] = useState(false);
  const mix = levels.map((gain, i) => (!i && muted ? 0 : gain));
  function setGain(index: number, value: number) {
    setLevels((previous) =>
      previous.map((gain, i) => (i === index ? value : gain))
    );
  }
  return {
    mix,
    muted,
    record,
    scene,
    setGain,
    setMuted,
    setRecord,
    setScene,
  };
}
