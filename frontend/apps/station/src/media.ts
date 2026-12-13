import { t } from './language';
import { Room, RoomEvent, Track } from 'livekit-client';
import type { Ticket } from './api';

export type Source = { id: 'host' | 'guest'; stream: MediaStream };
export type Stage = { sources: Source[] };
export const emptyStage: Stage = { sources: [] };

export async function preview(audioOnly: boolean) {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error(
      t('Откройте студию через HTTPS или localhost.', 'Use HTTPS or localhost.')
    );
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: audioOnly
        ? false
        : {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 25 },
          },
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch {
    throw new Error(
      audioOnly
        ? t(
            'Проверьте микрофон и разрешения браузера.',
            'Check your microphone permissions.'
          )
        : t(
            'Проверьте доступ к камере и микрофону или выберите «Только звук».',
            'Check permissions or select Audio only.'
          )
    );
  }
}

export function release(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

export class Session {
  private room = new Room({ disconnectOnPageLeave: true });
  private closed = false;
  private sources: Source[] = [];

  constructor(
    public readonly call: string,
    private readonly update: (s: Stage) => void,
    private readonly lost: () => void
  ) {
    this.room
      .on(RoomEvent.TrackSubscribed, this.refresh)
      .on(RoomEvent.TrackUnsubscribed, () => queueMicrotask(this.refresh))
      .on(RoomEvent.TrackUnpublished, () => queueMicrotask(this.refresh))
      .on(RoomEvent.ParticipantConnected, this.refresh)
      .on(RoomEvent.ParticipantDisconnected, this.refresh)
      .on(RoomEvent.Reconnected, this.refresh)
      .on(RoomEvent.Disconnected, () => {
        if (!this.closed) this.lost();
      });
  }

  private refresh = () => {
    if (this.closed) return;
    const sources: Source[] = [];
    for (const peer of this.room.remoteParticipants.values()) {
      if (peer.identity !== 'guest' && peer.identity !== 'host') continue;
      const tracks: MediaStreamTrack[] = [];
      for (const pub of peer.trackPublications.values()) {
        if (pub.track) tracks.push(pub.track.mediaStreamTrack);
      }
      if (!tracks.length) continue;
      const previous = this.sources.find((s) => s.id === peer.identity);
      const attached = previous?.stream.getTracks();
      if (
        previous &&
        attached?.length === tracks.length &&
        tracks.every((track) => attached.includes(track))
      ) {
        sources.push(previous);
      } else {
        sources.push({ id: peer.identity, stream: new MediaStream(tracks) });
      }
    }
    sources.sort((a, b) => b.id.localeCompare(a.id));
    this.sources = sources;
    this.update({ sources });
  };

  async connect(ticket: Ticket, stream?: MediaStream) {
    await this.room.connect(ticket.url, ticket.token);
    if (this.closed) {
      await this.room.disconnect(false);
      return;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        if (this.closed) return;
        await this.publish(track);
      }
    }
    this.refresh();
  }
  publish(track: MediaStreamTrack) {
    return this.room.localParticipant.publishTrack(track, {
      source:
        track.kind === 'video' ? Track.Source.Camera : Track.Source.Microphone,
      videoCodec: 'vp8',
      simulcast: false,
      videoEncoding: { maxBitrate: 1800000, maxFramerate: 25 },
    });
  }
  async unpublish(track: MediaStreamTrack) {
    await this.room.localParticipant.unpublishTrack(track, false);
  }
  close() {
    this.closed = true;
    void this.room.disconnect(false);
  }
}
