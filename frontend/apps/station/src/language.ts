import { useSyncExternalStore } from 'react';
const listeners = new Set<() => void>();
let english = localStorage.getItem('language') === 'en';
document.documentElement.lang = english ? 'en' : 'ru';
export const t = (ru: string, en: string) => (english ? en : ru);
export function changeLanguage() {
  english = !english;
  localStorage.setItem('language', t('ru', 'en'));
  document.documentElement.lang = t('ru', 'en');
  listeners.forEach((fn) => fn());
}
export function useLanguage() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => english
  );
}
