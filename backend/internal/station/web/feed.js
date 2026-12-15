// Leave HTTP/1.1 connections free for navigation, frames and commands across tabs.
const slots = ['podcaster.events.1', 'podcaster.events.2'];

export function subscribe(path, eventsPath, onData, onError) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let timer;

  async function poll() {
    if (signal.aborted) return;
    try {
      const res = await fetch(path, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (!signal.aborted) onData(data);
    } catch {
      if (!signal.aborted) onError();
    }
    if (!signal.aborted) timer = setTimeout(poll, 900);
  }

  function stream() {
    return new Promise((resolve) => {
      const events = new EventSource(eventsPath);
      function finish() {
        clearTimeout(timer);
        events.close();
        signal.removeEventListener('abort', finish);
        resolve();
      }
      signal.addEventListener('abort', finish);
      events.onerror = finish;
      events.onmessage = ({ data }) => {
        clearTimeout(timer);
        timer = setTimeout(finish, 25000);
        onData(JSON.parse(data));
      };
      timer = setTimeout(finish, 3000);
    });
  }

  async function connect() {
    if (navigator.locks && window.EventSource) {
      for (const name of slots) {
        const used = await navigator.locks.request(
          name,
          { ifAvailable: true },
          async (lock) => {
            if (!lock || signal.aborted) return false;
            await stream();
            return true;
          }
        );
        if (used || signal.aborted) break;
      }
    }
    await poll();
  }

  connect().catch(poll);
  return () => {
    lifetime.abort();
    clearTimeout(timer);
  };
}
