import { useEffect, useState } from 'react';
import { modules, type Module } from '../entities/module';

const routes = [...modules, 'podcasts', 'components'] as const;
function readRoute() {
  return routes.find((id) => location.hash === '#' + id);
}
export function useRoute() {
  const [route, setRoute] = useState(readRoute);
  const [selected, select] = useState<Module>('station');
  useEffect(() => {
    function handleHashChange() {
      const id = readRoute();
      setRoute(id);
      if (id && id !== 'components') select(id === 'podcasts' ? 'station' : id);
    }
    window.addEventListener('hashchange', handleHashChange);
    handleHashChange();
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);
  useEffect(() => {
    document
      .querySelector<HTMLElement>('main h1')
      ?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [route]);
  return { route, selected, select };
}
