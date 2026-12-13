// Mix the visible program locally. Never stop the original camera or remote tracks.
export function recordProgram(
  stage: HTMLElement,
  finished: (url: string) => void
) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.captureStream || !window.MediaRecorder)
    throw new Error('Запись не поддерживается этим браузером.');
  const audio = new AudioContext();
  const mix = audio.createMediaStreamDestination();
  const bus = audio.createGain();
  bus.connect(mix);
  const nodes = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
  function draw() {
    const videos = Array.from(stage.querySelectorAll('video'));
    const width = canvas.width / Math.max(1, videos.length);
    ctx!.fillStyle = '#10161b';
    ctx!.fillRect(0, 0, 1280, 720);
    const active = new Set<MediaStreamTrack>();
    videos.forEach((v, i) => {
      const stream = v.srcObject as MediaStream | null;
      for (const track of stream?.getAudioTracks() || []) {
        active.add(track);
        if (!nodes.has(track)) {
          const node = audio.createMediaStreamSource(new MediaStream([track]));
          node.connect(bus);
          nodes.set(track, node);
        }
      }
      if (v.readyState >= 2 && v.videoWidth) {
        const scale = Math.max(width / v.videoWidth, 720 / v.videoHeight);
        const w = width / scale,
          h = 720 / scale;
        ctx!.drawImage(
          v,
          (v.videoWidth - w) / 2,
          (v.videoHeight - h) / 2,
          w,
          h,
          width * i,
          0,
          width,
          720
        );
      } else {
        ctx!.fillStyle = '#c9fcdc';
        ctx!.font = '32px sans-serif';
        ctx!.fillText(v.title, i * width + 28, 380);
      }
    });
    bus.gain.setTargetAtTime(
      1 / Math.max(1, active.size),
      audio.currentTime,
      0.01
    );
    nodes.forEach((node, track) => {
      if (!active.has(track)) {
        node.disconnect();
        nodes.delete(track);
      }
    });
  }
  const output = canvas.captureStream(25);
  output.addTrack(mix.stream.getAudioTracks()[0]);
  const chunks: Blob[] = [];
  let timer: number;
  function cleanup() {
    clearInterval(timer);
    output.getTracks().forEach((t) => t.stop());
    void audio.close();
  }
  try {
    const recorder = new MediaRecorder(output);
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = () => {
      cleanup();
      finished(
        chunks.length
          ? URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }))
          : ''
      );
    };
    draw();
    timer = window.setInterval(draw, 40);
    recorder.start(1000);
    return () => {
      if (recorder.state !== 'inactive') recorder.stop();
    };
  } catch (e) {
    cleanup();
    throw e;
  }
}
