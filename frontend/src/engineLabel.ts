import type { Engine } from './api';
import { t } from './language';

export function engineLabel(id: Engine) {
  switch (id) {
    case 'auto':
      return t('Авто', 'Auto');
    case 'gpu':
      return t('GPU воркера', 'Worker GPU');
    case 'server':
      return t('CPU сервера', 'Server CPU');
    case 'cpu':
      return t('CPU воркера', 'Worker CPU');
  }
}
