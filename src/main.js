import './style.css';

const synth = window.speechSynthesis;
const inputForm = document.querySelector('#tts-form');
const inputDiv = document.querySelector('#tts-input');
const googleSelect = document.querySelector('#google-voices');
const systemSelect = document.querySelector('#system-voices');
const stopBtn = document.querySelector('#stop-btn');
const genBtn = document.querySelector('#gen-btn');

const PHRASES = [
  'The sun rises over the city.',
  'The river flows past the old mill.',
  'A cat sleeps on the warm windowsill.',
  'Children are playing in the yard.',
  'We will go to the park on Sunday.',
  'A cup of tea warms the winter evening.',
  'The wind moves the yellow leaves.',
  'The town wakes up early in the morning.',
  'A book is lying on the table.',
  'Music drifts through the open window.',
];

const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DIV', 'DL', 'FIELDSET',
  'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5',
  'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION',
  'TABLE', 'UL',
]);

const supportsHighlights =
  typeof CSS !== 'undefined' &&
  'highlights' in CSS &&
  typeof Highlight === 'function';

const speechHighlight = supportsHighlights ? new Highlight() : null;
if (speechHighlight) {
  CSS.highlights.set('speech-now', speechHighlight);
}

let voices = [];
let lastUsedSelect = googleSelect;
let fallbackTimer = null;
let fallbackToken = 0;

function isBlockElement(element) {
  return BLOCK_TAGS.has(element.tagName);
}

function buildTextIndex(root) {
  const segments = [];
  let text = '';

  const appendBreak = () => {
    if (text && !text.endsWith('\n')) text += '\n';
  };

  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        segments.push({
          node: child,
          start: text.length,
          end: text.length + child.data.length,
        });
        text += child.data;
        continue;
      }

      if (child.nodeName === 'BR') {
        appendBreak();
        continue;
      }

      if (child.nodeType !== Node.ELEMENT_NODE) continue;

      const block = isBlockElement(child);
      if (block) appendBreak();
      walk(child);
      if (block) appendBreak();
    }
  };

  walk(root);
  return { text, segments };
}

function findRange(text, segments, charIndex, charLength) {
  if (!Number.isInteger(charIndex) || charIndex < 0) return null;

  let startIndex = charIndex;
  let length = charLength;

  if (!Number.isInteger(length) || length <= 0) {
    const match = /\S+/.exec(text.slice(startIndex));
    if (!match) return null;
    startIndex += match.index;
    length = match[0].length;
  }

  const lastSegment = segments[segments.length - 1];
  if (!lastSegment) return null;

  const endIndex = Math.min(startIndex + length, lastSegment.end);
  const startSegment = segments.find(
    ({ start, end }) => startIndex >= start && startIndex < end,
  );
  const endSegment = segments.findLast(
    ({ start, end }) => endIndex > start && endIndex <= end,
  );

  if (!startSegment || !endSegment) return null;

  const range = new Range();
  range.setStart(startSegment.node, startIndex - startSegment.start);
  range.setEnd(endSegment.node, endIndex - endSegment.start);
  return range;
}

function highlightRange(text, segments, charIndex, charLength) {
  if (!speechHighlight) return;
  const range = findRange(text, segments, charIndex, charLength);
  if (!range) return;
  speechHighlight.clear();
  speechHighlight.add(range);
}

function estimateWordDuration(word) {
  const base = 70 + word.length * 60;
  if (/[.!?]$/.test(word)) return base + 300;
  if (/[,;:]$/.test(word)) return base + 150;
  return base;
}

function stopFallbackHighlight() {
  fallbackToken += 1;
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

function startFallbackHighlight(text, segments) {
  stopFallbackHighlight();
  if (!speechHighlight) return;

  const words = [...text.matchAll(/\S+/g)].map((match) => ({
    index: match.index,
    text: match[0],
  }));
  if (!words.length) return;

  const token = fallbackToken;
  let position = 0;

  const scheduleNext = (delay) => {
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;
      if (token !== fallbackToken) return;

      const word = words[position];
      highlightRange(text, segments, word.index, word.text.length);
      position += 1;

      if (position < words.length) {
        scheduleNext(estimateWordDuration(word.text));
      }
    }, delay);
  };

  scheduleNext(400);
}

function clearHighlight() {
  stopFallbackHighlight();
  speechHighlight?.clear();
}

function reset() {
  synth.cancel();
  clearHighlight();
  stopBtn.classList.remove('speaking');
}

function gen() {
  reset();
  inputDiv.textContent = PHRASES[Math.floor(Math.random() * PHRASES.length)];
}

function loadVoices() {
  voices = synth.getVoices();
  if (!voices.length) return;

  googleSelect.replaceChildren();
  systemSelect.replaceChildren();

  for (const voice of voices) {
    const option = document.createElement('option');
    option.value = voice.voiceURI;
    option.textContent = `${voice.name} (${voice.lang})`;

    if (voice.name.includes('Google') || !voice.localService) {
      googleSelect.append(option);
    } else {
      systemSelect.append(option);
    }
  }
}

function activateSelect(select) {
  googleSelect.classList.toggle('active-select', select === googleSelect);
  systemSelect.classList.toggle('active-select', select === systemSelect);
  lastUsedSelect = select;
}

function getSelectedVoice() {
  const fallback = lastUsedSelect === googleSelect ? systemSelect : googleSelect;
  const select = lastUsedSelect.selectedOptions.length ? lastUsedSelect : fallback;
  const voiceURI = select.selectedOptions[0]?.value;
  return voices.find((voice) => voice.voiceURI === voiceURI);
}

googleSelect.addEventListener('change', () => activateSelect(googleSelect));
systemSelect.addEventListener('change', () => activateSelect(systemSelect));

genBtn.addEventListener('click', gen);
stopBtn.addEventListener('click', reset);

synth.addEventListener('voiceschanged', loadVoices);

loadVoices();
gen();

inputForm.addEventListener('submit', (event) => {
  event.preventDefault();

  const { text, segments } = buildTextIndex(inputDiv);
  if (!text.trim()) return;

  reset();

  const voice = getSelectedVoice();
  const utterance = new SpeechSynthesisUtterance(text);

  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = document.documentElement.lang;
  }

  utterance.addEventListener('start', () => {
    stopBtn.classList.add('speaking');
    startFallbackHighlight(text, segments);
  });

  utterance.addEventListener('boundary', (event) => {
    if (!speechHighlight || event.name !== 'word') return;

    stopFallbackHighlight();
    highlightRange(text, segments, event.charIndex, event.charLength);
  });

  utterance.addEventListener('end', reset);
  utterance.addEventListener('error', reset);

  synth.speak(utterance);
});
