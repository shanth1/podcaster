import {
  ConnectionQuality,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
import type { Ticket } from './api';

export type ParticipantRole = 'host' | 'guest';
export type EndReason =
  | 'kicked'
  | 'call_closed'
  | 'publisher_transferred'
  | 'network_failed'
  | 'access_revoked';
export type ConnectionPhase =
  | 'idle'
  | 'joining'
  | 'connected'
  | 'reconnecting'
  | 'ended';
export type Source = {
  id: string;
  role: ParticipantRole;
  screen?: boolean;
  stream: MediaStream;
  local?: boolean;
  micMuted: boolean;
  cameraMuted: boolean;
  quality: ConnectionQuality | 'unknown';
};
export type Stage = { sources: Source[] };
export const emptyStage: Stage = { sources: [] };

export function release(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function participantRole(identity: string): ParticipantRole | undefined {
  if (identity === 'host') return 'host';
  if (identity.startsWith('guest-') && identity.length > 6) return 'guest';
  return undefined;
}

function disconnectReason(reason?: DisconnectReason): EndReason {
  switch (reason) {
    case DisconnectReason.PARTICIPANT_REMOVED:
      return 'kicked';
    case DisconnectReason.ROOM_DELETED:
      return 'call_closed';
    case DisconnectReason.DUPLICATE_IDENTITY:
      return 'publisher_transferred';
    default:
      return 'network_failed';
  }
}

type SessionEvents = {
  update: (stage: Stage) => void;
  connection: (phase: 'joining' | 'connected' | 'reconnecting') => void;
  ended: (reason: EndReason) => void;
};

export class Session {
  private room = new Room({ disconnectOnPageLeave: true });
  private closed = false;
  private sources: Source[] = [];

  constructor(
    public readonly call: string,
    private readonly events: SessionEvents
  ) {
    this.room
      .on(RoomEvent.TrackSubscribed, this.refresh)
      .on(RoomEvent.TrackUnsubscribed, () => queueMicrotask(this.refresh))
      .on(RoomEvent.TrackUnpublished, () => queueMicrotask(this.refresh))
      .on(RoomEvent.TrackMuted, this.refresh)
      .on(RoomEvent.TrackUnmuted, this.refresh)
      .on(RoomEvent.ParticipantConnected, this.refresh)
      .on(RoomEvent.ParticipantDisconnected, this.refresh)
      .on(RoomEvent.ConnectionQualityChanged, this.refresh)
      .on(RoomEvent.Reconnecting, () => {
        if (!this.closed) this.events.connection('reconnecting');
      })
      .on(RoomEvent.Reconnected, () => {
        if (!this.closed) this.events.connection('connected');
        this.refresh();
      })
      .on(RoomEvent.Disconnected, (reason) => {
        if (!this.closed) this.events.ended(disconnectReason(reason));
      });
  }

  private refresh = () => {
    if (this.closed) return;
    const sources: Source[] = [];
    for (const peer of this.room.remoteParticipants.values()) {
      const role = participantRole(peer.identity);
      if (!role) continue;
      const all = [...peer.trackPublications.values()];
      const desktop = all.find(
        (pub) =>
          pub.source === Track.Source.ScreenShare && pub.track && !pub.isMuted
      );
      if (desktop?.track) {
        const id = peer.identity + '/screen';
        const track = desktop.track.mediaStreamTrack;
        const prior = this.sources.find((source) => source.id === id);
        sources.push({
          id,
          role,
          screen: true,
          stream:
            prior?.stream.getVideoTracks()[0] === track
              ? prior.stream
              : new MediaStream([track]),
          micMuted: true,
          cameraMuted: false,
          quality: peer.connectionQuality || 'unknown',
        });
      }
      const publications = all.filter(
        (pub) =>
          pub.source === Track.Source.Camera ||
          pub.source === Track.Source.Microphone
      );
      const tracks = publications.flatMap((publication) =>
        publication.track ? [publication.track.mediaStreamTrack] : []
      );
      const audio = publications.find(
        (publication) => publication.kind === Track.Kind.Audio
      );
      const video = publications.find(
        (publication) => publication.kind === Track.Kind.Video
      );
      const next: Source = {
        id: peer.identity,
        role,
        stream: new MediaStream(tracks),
        micMuted: !audio || audio.isMuted,
        cameraMuted: !video || video.isMuted,
        quality: peer.connectionQuality || 'unknown',
      };
      const previous = this.sources.find(
        (source) => source.id === peer.identity
      );
      const attached = previous?.stream.getTracks();
      if (
        previous &&
        attached?.length === tracks.length &&
        tracks.every((track) => attached.includes(track))
      ) {
        next.stream = previous.stream;
      }
      // Participants remain visible with both devices muted.
      sources.push(next);
    }
    sources.sort((a, b) =>
      a.role === b.role ? a.id.localeCompare(b.id) : a.role === 'host' ? -1 : 1
    );
    this.sources = sources;
    this.events.update({ sources });
  };

  async connect(ticket: Ticket, stream?: MediaStream) {
    this.events.connection('joining');
    await this.room.connect(ticket.url, ticket.token);
    if (this.closed) {
      await this.room.disconnect(false);
      return;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        if (this.closed) return;
        const muted = track.kind === 'audio' && !track.enabled;
        const publication = await this.publish(track);
        if (muted && !this.closed) await publication.mute();
      }
    }
    if (this.closed) return;
    this.events.connection('connected');
    this.refresh();
  }
  async shareScreen(track: MediaStreamTrack) {
    await this.room.localParticipant.publishTrack(track, {
      source: Track.Source.ScreenShare,
      videoCodec: 'vp8',
      simulcast: false,
      screenShareEncoding: { maxBitrate: 2500000, maxFramerate: 15 },
    });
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
  async replace(old: MediaStreamTrack, next: MediaStreamTrack) {
    const publication = this.publication(old);
    if (publication?.track) await publication.track.replaceTrack(next, true);
    else await this.publish(next);
  }
  async unpublish(track: MediaStreamTrack) {
    await this.room.localParticipant.unpublishTrack(track, false);
  }
  async setMuted(track: MediaStreamTrack, muted: boolean) {
    const publication = this.publication(track);
    if (publication) {
      if (muted) await publication.mute();
      else await publication.unmute();
    }
    track.enabled = !muted;
  }
  private publication(track: MediaStreamTrack) {
    return Array.from(
      this.room.localParticipant.trackPublications.values()
    ).find((publication) => publication.track?.mediaStreamTrack === track);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    void this.room.disconnect(false);
  }
}
