const el = (id) => document.getElementById(id);
const room = el('room');
const scene = el('scene');
const toggle = el('toggle');
const fail = el('fail');
const labels = {
  idle: 'В ожидании',
  starting: 'Запуск',
  live: 'В эфире',
  stopping: 'Остановка',
  ended: 'Завершён',
  failed: 'Потеря сигнала',
};
let events, state, timer;
let connected = false;
let pending = false;
const base = () => '/api/rooms/' + room.value;
const endpoint = () => base() + '/broadcast/' + state.runId;
const poster = () => {
  el('frame').src = '/api/scenes/' + scene.value + '/poster.svg';
};

function render() {
  const phase = state?.phase;
  const active = phase === 'starting' || phase === 'live';
  const locked = !connected || pending || phase === 'stopping';
  el('phase').dataset.phase = phase || '';
  el('phase').textContent = connected ? labels[phase] : 'Подключение…';
  scene.disabled = active || locked;
  fail.disabled = locked || phase !== 'live';
  toggle.disabled = locked;
  toggle.classList.toggle('stop', active);
  toggle.textContent = active ? 'Остановить' : 'Запустить эфир';
  el('source').textContent = phase === 'live' ? 'SIM / 5 FPS' : 'ПРЕВЬЮ';
}

function subscribe() {
  events?.close();
  clearInterval(timer);
  state = null;
  connected = false;
  el('notice').textContent = '';
  render();
  poster();
  document.querySelectorAll('iframe').forEach((panel) => {
    panel.src = panel.dataset.panel + '?room=' + room.value;
  });
  events = new EventSource(base() + '/events');
  events.onmessage = ({ data }) => {
    const next = JSON.parse(data);
    if (next.room !== room.value) return;
    connected = true;
    if (next.version !== state?.version || next.runId !== state?.runId) {
      clearInterval(timer);
      state = next;
      if (state.scene) scene.value = state.scene;
      if (state.phase === 'live') {
        const update = () => {
          el('frame').src = endpoint() + '/frame.svg?t=' + Date.now();
        };
        update();
        timer = setInterval(update, 200);
      } else poster();
    }
    render();
  };
  events.onerror = () => {
    connected = false;
    render();
  };
}

async function send(action) {
  pending = true;
  room.disabled = true;
  el('notice').textContent = '';
  render();
  try {
    const start = action === 'start';
    const res = await fetch(
      start ? base() + '/broadcast' : endpoint() + '/' + action,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: start ? JSON.stringify({ scene: scene.value }) : undefined,
      }
    );
    if (!res.ok) throw new Error(String(res.status));
  } catch (error) {
    el('notice').textContent =
      'Команда не выполнена. Проверьте состояние комнаты. ' + error.message;
  } finally {
    pending = false;
    room.disabled = false;
    render();
  }
}
toggle.onclick = () =>
  send(['live', 'starting'].includes(state.phase) ? 'stop' : 'start');
fail.onclick = () => send('fail');
room.onchange = subscribe;
scene.onchange = poster;
subscribe();
