import { useState, useEffect } from 'react';
import { t } from './language';
import { post, request } from './api';

type Item = {
  id: string;
  title: string;
  bytes: number;
  modified: string;
  seconds: number;
  partial: boolean;
};
type List = { free: number; items: Item[] };
export const path = '/api/studio/recordings';
export function useArchive(state?: string) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<List>();
  const [error, setError] = useState('');
  const [play, setPlay] = useState('');
  const [refresh, reload] = useState(0);
  useEffect(() => {
    if (!open) return;
    let current = true;
    void request<List>(path)
      .then((data) => {
        if (current) {
          setList(data);
          setError('');
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [open, state, refresh]);
  async function edit(item: Item, remove: boolean) {
    const title = remove
      ? ''
      : window
          .prompt(t('Название записи', 'Recording name'), item.title)
          ?.trim();
    if (
      remove
        ? !window.confirm(
            t('Удалить запись', 'Delete recording') + ' «' + item.title + '»?'
          )
        : !title
    )
      return;
    try {
      await post(path + '/' + item.id + '/edit', { title, delete: remove });
      if (remove && play === item.id) setPlay('');
      reload((n) => n + 1);
    } catch (e) {
      if (e instanceof Error) setError(e.message);
    }
  }
  return { open, setOpen, list, error, play, setPlay, edit };
}
