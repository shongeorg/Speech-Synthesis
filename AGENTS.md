# AGENTS.md

## Проєкт

Speech-Synthesis: маленький TTS-застосунок на Vite + vanilla JS, без фреймворків.
Озвучка через Web Speech API (`speechSynthesis`), поточне слово підсвічується через CSS Custom Highlight API.
Мова інтерфейсу: англійська (`lang="en"`).

Структура: `index.html`, `src/main.js`, `src/style.css`, `public/`.

## Скіли (обов'язково)

Перед будь-якою роботою з HTML, CSS, a11y чи формами використай скіл **modern-web-guidance**
(дисципліни: html, css, css-layout, accessibility, forms, performance).
Не пиши з пам'яті те, що вже має гайд.

```
npx modern-web-guidance@latest search "<опис задачі>"
npx modern-web-guidance@latest retrieve "<id гайда>"
npx modern-web-guidance@latest legacy-scan .
```

Наприкінці кожної задачі запусти `legacy-scan` і виправ знайдене.

## Стек і обмеження

- Тільки vanilla JS (ES modules). Без UI-фреймворків і CSS-фреймворків.
- Нові залежності тільки за явною згодою. Існуючі краще прибирати, ніж додавати.
- Браузери: Baseline Widely available. Новіші фічі лише з feature detection або `@supports` і фолбеком.
- `@custom-media` не використовувати: нативної підтримки немає, а PostCSS у збірці немає.
- Брейкпоінти через range-синтаксис: `@media (width <= 90rem)`. Значення брейкпоінтів не дублювати без потреби.

## Правила для HTML і CSS

- Семантична розмітка. Кожен `<label>` має `for`.
- Поле на `contenteditable` отримує `role="textbox"`, `aria-multiline="true"` і `aria-label`.
- Логічні властивості (`padding-inline`, `margin-inline`), `rem`, `min()` / `clamp()`, `dvh` замість `vh`.
- Ширина блоків не фіксована в `px`: `width: min(450px, 100% - 2rem)` і подібне.
- `:root { color-scheme: dark; }`.
- `outline: none` не використовувати. Для фокусу `:focus-visible`.
- Без `transition: all`, без `!important` (якщо не доведено, що без нього неможливо).
- Анімації тільки з `@media (prefers-reduced-motion: reduce)` для відключення.
- Нативний nesting замість довгих селекторів.

## Правила для JS

- `CSS.highlights` перевіряти до `new Highlight()`. Без підтримки застосунок має працювати, просто без підсвітки.
- Події через `addEventListener`, не `onclick =`.
- `console.log` не лишати в коді.
- Текст для озвучки і позиції підсвітки рахувати з одного джерела (текстові вузли).
  `innerText` і `textContent` розходяться в багаторядковому `contenteditable`.
- `event.charLength` може бути `undefined`. Потрібен фолбек (кінець слова регуляркою `/\S+/`).
- Голос вибирати за `voiceURI`, не за `name`. Ставити `utterance.lang = voice.lang`.
- Віддалені голоси (Google) у Chrome можуть не слати `boundary`. Застосунок не повинен ламатися без цих подій.
- Генерація випадкового тексту: без `@faker-js/faker`, достатньо масиву коротких англійських фраз.

## Відомі проблеми (TODO)

- [ ] Форма `width: 450px` дає горизонтальний скрол на 320px
- [ ] `new Highlight()` викликається до перевірки `CSS.highlights`
- [ ] Зсув підсвітки в багаторядковому тексті (`innerText` vs `textContent`)
- [ ] Немає фолбека для `charLength`
- [ ] Вибір голосу за `name`, не `lang`/`voiceURI`
- [ ] Залежність `@faker-js/faker` заради однієї фрази
- [ ] `<label>` без `for`, `contenteditable` без ролі й підпису
- [ ] `outline: none` на select і полі вводу
- [ ] `transition: all`, `!important`, `margin-bottom: -12px` на label
- [ ] Немає `prefers-reduced-motion` для `pulse`, немає `color-scheme`, `100vh` замість `100dvh`

## Перевірка перед завершенням

- `npm run build` проходить без помилок
- 320px: немає горизонтального скролу
- Весь інтерфейс керується з клавіатури, фокус видно
- Працює з локальним голосом і без падінь, якщо `boundary` не приходить
- `legacy-scan` без зауважень

## Dev-сервер

- Не зупиняти `npm run dev` після перевірок, тестів чи на завершення задачі.
  Сервер має лишатися запущеним, поки користувач сам явно не попросить його зупинити.
- Якщо сервер треба перезапустити (зміна host/port), роби це одразу і перевіряй,
  що він знову відповідає на `http://localhost:5173/`.

## Формат роботи

- Працюй у гілці `dev`, у `main` не комітити.
- Один коміт на одну логічну зміну, повідомлення коротке й по суті.
- В кінці коротко опиши, що змінено і чому.
