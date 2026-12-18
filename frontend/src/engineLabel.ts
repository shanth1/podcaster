import type { Engine } from './api';
import { t } from './language';

export function engineLabel(id: Engine) {
  switch (id) {
    case 'auto':
      return t('Авто', 'Auto');
    case 'gpu':
      return 'GPU · Bevy';
    case 'server':
      return t('CPU сервера', 'Server CPU');
    case 'cpu':
      return t('CPU воркера', 'Worker CPU');
  }
}
