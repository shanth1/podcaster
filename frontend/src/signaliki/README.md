# Signaliki UI

Общая библиотека React для интерфейсов Сигналиков. [Дизайн-код](../../../design/DESIGN.md) задаёт правила, [автономное демо](../design-preview/README.md) показывает поведение. Откройте «Компоненты» или добавьте `#components` к адресу макета.

## Подключение

Внутри репозитория импортируйте нужную группу через её `index.ts`, например `import { Indicator } from '../signaliki/indicators'`. Оберните экран в `Surface`. При сборке из исходников CSS подключится через импорты компонентов.

Для отдельного проекта выполните `yarn design:lib` в `frontend`. В `tmp/signaliki` появится локальный ESM-пакет `@signaliki/ui` с декларациями TypeScript и одной таблицей стилей. Сборка не публикуется. Приложение предоставляет React 19. Для переноса используйте всю папку пакета, включая общие файлы JS и `types`. Например, упакуйте каталог командой `npm pack ./tmp/signaliki` из корня и установите архив в проект со сборщиком. Подключите CSS пакета один раз.

```tsx
import '@signaliki/ui/style.css';
import { Surface } from '@signaliki/ui/surface';
import { Indicator } from '@signaliki/ui/indicators';
import { Action } from '@signaliki/ui/controls';

export function Receiver({ ready, reset }: { ready: boolean; reset: () => void }) {
  return (
    <Surface theme="dark" motion={false}>
      <Indicator state={ready ? 'active' : 'idle'} label={ready ? 'Настроено' : 'Ожидание'} />
      <Action disabled={!ready} onClick={reset}>Сбросить</Action>
    </Surface>
  );
}
```

## Точки входа

| Группа | Компоненты | Контракт |
| --- | --- | --- |
| [surface](surface/index.ts) | Surface, Toolbar, useMediaQuery, Stack, Cluster, SplitLayout, MediaFrame, InlineNotice | Тема и разрешение движения приходят от приложения. Область `.sl` ограничивает стили. Акцент задаёт CSS-переменная `--accent` |
| [icons](icons/index.ts) | Icon, IconName | Изображения для кнопок и ссылок из `@signaliki/ui/icons`. SVG наследует цвет и скрыт от диктора. Команда задаёт доступное имя |
| [controls](controls/index.ts) | Action, ActionLink, Segments, RangeControl, DigitField, Field, SelectControl, IconAction | Команда и переход используют нативные элементы. Переключатель получает значение и варианты. Диапазон возвращает число. Поле цифр сохраняет ведущие нули |
| [indicators](indicators/index.ts) | Indicator, SegmentMeter | Состояние и переводимая подпись, числовое значение от нуля до положительного максимума. Не вкладывайте интерактивные элементы в индикатор |
| [station](station/index.ts) | Station, ModuleArt, StationModule, Dock, Layout | Схема на четыре отсека и список используют одни и те же имена, показания и выбранный отсек. Приложение задаёт их через names, data и selected. Для своей схемы доступны кнопка, рисунок и стык. Геометрию определяет владелец схемы. [Пример](../../../design/apps/home.md) |
| [graphics](graphics/index.ts) | SignalField, Starfield, Tuner | Приёмник показывает заполненность шести делений и совпадение кода, сами цифры остаются у приложения. Поле принимает форму, уровень от 0 до 1, тему и флаг движения. Родитель определяет размер. Фон декоративный, не перехватывает ввод |
| [instruments](instruments/index.ts) | Gauge, Cassette | Шкала принимает короткую подпись, значение, положительный максимум и единицу. Кассета показывает долю ленты от 0 до 1 и флаг вращения. Таймер и звук принадлежат плееру |

Тексты, маршруты, сеть, права и состояние предметной области остаются в приложении. Приватные данные в графику не передавайте. Для разных продуктов задавайте акцент на контейнере с `data-signal`. При остановленном движении приборы отображают новое значение после ввода. Пример настройки тем и подписей доступен в [каталоге](../design-preview/pages/catalog/Catalog.tsx).

`SplitLayout` с `hasAside` сохраняет обе панели в DOM. Свойство `compact` выбирает видимые панели на узком экране. `MediaFrame` принимает кадр, необязательный слой и подпись. Свойство `fill` на `SplitLayout` и `MediaFrame` заполняет оставшуюся высоту во flex-колонке. По умолчанию кадр имеет пропорции 16:9. Передавайте в `IconAction` переведённый `label` и ключ `icon`. Для полей передавайте `label`, `hint` и `error` из состояния формы.
