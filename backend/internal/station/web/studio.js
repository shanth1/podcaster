import { subscribe } from './feed.js';

const el = (id) => document.getElementById(id);
const viewer = document.body.dataset.role === 'viewer';
const room = el('room');
const scene = el('scene');
const frame = el('frame');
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
const waiting = {
  idle: 'Ведущий ещё не начал эфир',
  starting: 'Эфир скоро начнётся',
  stopping: 'Эфир завершается',
  ended: 'Эфир завершён',
  failed: 'Ждём восстановления сигнала',
};
let state, timer, unsubscribe;
let connected = false;
let pending = false;
const roomID = () => room?.value ?? document.body.dataset.room;
const base = () => '/api/rooms/' + roomID();
const endpoint = () => base() + '/broadcast/' + state.runId;

function poster() {
  frame.hidden = viewer;
  if (viewer) frame.removeAttribute('src');
  else frame.src = '/api/scenes/' + scene.value + '/poster.svg';
}

function render() {
  const phase = state?.phase;
  el('phase').dataset.phase = phase || '';
  el('phase').textContent = connected ? labels[phase] : 'Подключение…';
  el('source').textContent =
    phase === 'live' ? 'SIM / 5 FPS' : viewer ? '' : 'ПРЕВЬЮ';
  if (viewer) {
    el('waiting').hidden = phase === 'live';
    el('waiting').textContent = waiting[phase] || 'Подключаемся к комнате…';
    return;
  }
  const active = phase === 'starting' || phase === 'live';
  const locked = !connected || pending || phase === 'stopping';
  scene.disabled = active || locked;
  fail.disabled = locked || phase !== 'live';
  toggle.disabled = locked;
  toggle.classList.toggle('stop', active);
  toggle.textContent = active ? 'Остановить' : 'Запустить эфир';
}

function disconnect() {
  unsubscribe?.();
  clearInterval(timer);
}

function connect() {
  disconnect();
  state = null;
  connected = false;
  render();
  poster();
  const id = roomID();
  if (!viewer) {
    el('watch').href = '/watch?room=' + id;
    history.replaceState(null, '', location.pathname + '?room=' + id);
  }
  document.querySelectorAll('iframe').forEach((panel) => {
    const url =
      panel.dataset.panel +
      '?room=' +
      id +
      '&role=' +
      document.body.dataset.role;
    if (panel.getAttribute('src') !== url) panel.src = url;
  });
  unsubscribe = subscribe(
    base() + '/broadcast',
    base() + '/events',
    (next) => {
      if (next.room !== roomID()) return;
      if (!connected) el('notice').textContent = '';
      connected = true;
      if (next.version !== state?.version || next.runId !== state?.runId) {
        clearInterval(timer);
        state = next;
        if (!viewer && state.scene) scene.value = state.scene;
        if (state.phase === 'live') {
          const update = () => {
            frame.src = endpoint() + '/frame.svg?t=' + Date.now();
            frame.hidden = false;
          };
          update();
          timer = setInterval(update, 200);
        } else poster();
      }
      render();
    },
    () => {
      connected = false;
      el('notice').textContent = 'Нет связи с сервером. Повторяем подключение…';
      render();
    }
  );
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
        signal: AbortSignal.timeout(5000),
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
if (!viewer) {
  toggle.onclick = () =>
    send(['live', 'starting'].includes(state.phase) ? 'stop' : 'start');
  fail.onclick = () => send('fail');
  room.onchange = connect;
  scene.onchange = poster;
}
window.addEventListener('pagehide', disconnect);
window.addEventListener('pageshow', connect);
