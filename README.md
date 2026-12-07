# Speech Synthesis

A small text-to-speech app built with Vite and vanilla JavaScript. It speaks
text with the Web Speech API and highlights the word that is currently being
spoken.

## Features

- Select a remote **Google** voice or a **Local** system voice.
- Type or edit text in a `contenteditable` field.
- Generate a random English phrase with the **Random** button.
- Speak, stop, and reset playback.
- Highlight the current word with the CSS Custom Highlight API.
- Timer-based highlight fallback for voices that do not emit `boundary`
  events (notably remote Google voices in Chrome).
- Responsive layout down to 320px, dark color scheme, keyboard-friendly focus
  states, and reduced-motion support.
- No UI or CSS frameworks. Vite is only a dev dependency.

## Requirements

- Node.js 20.19+ or 22.12+
- A browser with the Web Speech API and at least one installed voice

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

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Build for production into `dist/` |
| `npm run preview` | Serve the production build locally |

## How it works

1. Voices are loaded from `speechSynthesis.getVoices()` and split into two
   selects: remote/Google voices and local system voices.
2. The selected voice is stored by `voiceURI`, not by display name, and
   `utterance.lang` is set from `voice.lang`.
3. The text is collected from the editable field's text nodes, so speech text
   and highlight offsets use the same source even in multi-line content.
4. Word boundaries are highlighted through `CSS.highlights` when the browser
   supports the API.
5. Local voices emit `boundary` events with word positions. Remote Google
   voices in Chrome often skip them, so the app estimates word timing and
   advances the highlight on a timer. A real `boundary` event cancels the
   fallback and takes over.

If the CSS Custom Highlight API is unavailable, speech still works and the app
simply runs without highlighting.

## Project structure

```text
index.html        App markup
src/main.js       Speech synthesis, voice loading, highlight logic
src/style.css     Layout, theme, focus and speaking styles
public/           Static assets
```

## Notes

- The interface language is English (`<html lang="en">`).
- The highlight color is chosen for readable contrast against the text.
- `legacy-scan` from `modern-web-guidance` should report no findings.
