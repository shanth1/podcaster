import { t } from '../../shared/i18n';
import { Segments } from '../../../signaliki/controls';

export function Poll({
  choice,
  onChoose,
  options,
}: {
  choice?: number;
  onChoose: (i: number) => void;
  options: string[];
}) {
  return (
    <>
      <Segments
        label={t('Тема часа', 'Topic')}
        value={choice}
        options={options.map((label, i) => ({ label, value: i }))}
        onChange={onChoose}
      />
      <p>
        {t(
          'Пробное голосование. Выбор виден только вам.',
          'Sample poll. Only you can see your choice.'
        )}
      </p>
    </>
  );
}
