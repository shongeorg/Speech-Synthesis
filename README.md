# Speech Book

An electronic book reader built with Vite and vanilla JavaScript. It loads a
book from a plain text file, splits it into real-looking pages with page-turn
animations, and reads the current page aloud with the Web Speech API while
highlighting the word being spoken.

## Features

- Paginated book with animated page turns and Previous / Next controls.
- Two-page spread on desktop, one page on tablet and mobile.
- Reading position and selected voice are stored in `localStorage`.
- Speech continues automatically when a page finishes.
- The current word is highlighted through the CSS Custom Highlight API.
- Timer-based highlight fallback for voices that do not emit `boundary`
  events (notably remote Google voices in Chrome).
- Keyboard controls: <kbd>←</kbd> / <kbd>→</kbd> turn pages, <kbd>Space</kbd>
  starts or stops reading.
- Responsive layout down to 320px, dark color scheme, keyboard-friendly focus
  states, and reduced-motion support.
- No UI or CSS frameworks. Vite is only a dev dependency.

## Requirements

- Node.js 20.19+ or 22.12+
- A browser with the Web Speech API and a voice for the book's language

## Getting started

```sh
npm install
npm run dev
```

Open <http://localhost:5173/>.

To test the production build:

```sh
npm run build
npm run preview
```

The book text lives in `public/books/knjaz-sveta.txt` and is fetched at runtime,
so it is not bundled into the JavaScript.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Build for production into `dist/` |
| `npm run preview` | Serve the production build locally |

## How it works

1. The text file is parsed into paragraph blocks. Standalone page numbers are
   skipped and short standalone lines become chapter headings.
2. A hidden measuring element lays out the blocks with the same width and
   typography as a real page. Blocks are grouped into pages by measured height,
   and paragraphs that are taller than a page are split and measured again.
3. The page mode (one or two pages) comes from the computed CSS display of the
   right page, so the breakpoint is defined only in CSS.
4. Every page turn animates a clone with the Web Animations API. When
   `prefers-reduced-motion: reduce` is set, pages change instantly.
5. The progress is stored as a character offset rather than a page number, so
   the position survives repagination after a resize.
6. For speech, text and highlight offsets are built from the same text nodes.
   The selected voice is stored by `voiceURI`, and `utterance.lang` is set from
   `voice.lang`.
7. Local voices emit `boundary` events with word positions. Remote Google
   voices in Chrome often skip them, so the app estimates word timing and
   advances the highlight on a timer. A real `boundary` event cancels the
   fallback and takes over.
8. If a voice cannot pronounce the book's language, it finishes almost
   instantly without word boundaries. The app detects this and stops instead of
   flipping through every page.

If the CSS Custom Highlight API is unavailable, speech still works and the app
simply runs without highlighting.

## Project structure

```text
index.html                    App markup
src/main.js                   Book loading, pagination, page turns, speech
src/style.css                 Layout, book paper theme, flip and highlight styles
public/books/knjaz-sveta.txt  Book text
public/                       Other static assets
```

## Notes

- The interface language is English (`<html lang="en">`); the book container is
  marked with `lang="ru"`.
- The highlight color is chosen for readable contrast against the page text.
- `legacy-scan` from `modern-web-guidance` should report no findings.
