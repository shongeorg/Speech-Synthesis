import './style.css';

const BOOK_URL = '/books/knjaz-sveta.txt';
const PROGRESS_KEY = 'speech-book:char-offset';
const VOICE_KEY = 'speech-book:voice';
const FLIP_DURATION = 600;

const synth = window.speechSynthesis;

const els = {
  book: document.querySelector('#book'),
  reader: document.querySelector('#reader'),
  pageLeft: document.querySelector('#page-left'),
  pageRight: document.querySelector('#page-right'),
  contentLeft: document.querySelector('#content-left'),
  contentRight: document.querySelector('#content-right'),
  numberLeft: document.querySelector('#number-left'),
  numberRight: document.querySelector('#number-right'),
  voice: document.querySelector('#voice-select'),
  readBtn: document.querySelector('#read-btn'),
  prevBtn: document.querySelector('#prev-btn'),
  nextBtn: document.querySelector('#next-btn'),
  progress: document.querySelector('#progress'),
  status: document.querySelector('#status'),
};

let statusTimer = 0;

function showStatus(message, timeout = 0) {
  clearTimeout(statusTimer);
  els.status.textContent = message;
  els.status.hidden = false;

  if (timeout) {
    statusTimer = setTimeout(() => {
      els.status.hidden = true;
    }, timeout);
  }
}

function hideStatus() {
  clearTimeout(statusTimer);
  els.status.hidden = true;
}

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

/* Book state */

let blocks = [];
let pages = [];
let spreadIndex = 0;
let pendingRelayout = false;
let layoutSignature = '';
let relayoutTimer = 0;

/* Reading state */

let reading = false;
let readSession = 0;
let currentUtterance = null;
let pageQueue = [];
let turning = false;

/* Highlight state */

let fallbackTimer = null;
let fallbackToken = 0;

/* Voices */

let allVoices = [];

/* ---------------------------------------------------------------- */
/* Book parsing and pagination                                      */
/* ---------------------------------------------------------------- */

function parseBook(raw) {
  const normalized = raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');

  const chunks = normalized
    .split(/\n[ \t]*\n+/)
    .map((chunk) => chunk.replace(/\s*\n\s*/g, ' ').replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean);

  const items = [];

  for (const text of chunks) {
    if (/^\d{1,3}$/.test(text)) continue;

    const separator = /^\*\s*\*\s*\*$/.test(text);
    const heading =
      !separator &&
      text.length <= 64 &&
      !/[.!?…]$/.test(text) &&
      !/^[«"(—–-]/.test(text);

    items.push({ text: separator ? '* * *' : text, heading, separator });
  }

  return items;
}

function createBlockElement(item) {
  if (item.separator) {
    const separator = document.createElement('p');
    separator.className = 'separator';
    separator.dataset.tts = 'skip';
    separator.textContent = '* * *';
    return separator;
  }

  const element = document.createElement(item.heading ? 'h2' : 'p');
  element.textContent = item.text;
  return element;
}

function contentSize() {
  const style = getComputedStyle(els.contentLeft);
  const width =
    els.contentLeft.clientWidth -
    parseFloat(style.paddingInlineStart) -
    parseFloat(style.paddingInlineEnd);
  const height =
    els.contentLeft.clientHeight -
    parseFloat(style.paddingBlockStart) -
    parseFloat(style.paddingBlockEnd);

  return { width: Math.max(0, width), height: Math.max(0, height) };
}

function groupBlocks(list, width, height) {
  const measure = document.createElement('div');
  measure.className = 'page-inner';
  measure.setAttribute('aria-hidden', 'true');
  Object.assign(measure.style, {
    position: 'absolute',
    insetBlockStart: '0',
    insetInlineStart: '-120vw',
    inlineSize: `${width}px`,
    blockSize: `${height}px`,
    display: 'flow-root',
    overflow: 'clip',
    visibility: 'hidden',
    pointerEvents: 'none',
  });

  const nodes = list.map(createBlockElement);
  measure.append(...nodes);
  document.body.append(measure);

  const groups = [];
  const oversized = [];
  let current = [];
  let pageTop = 0;

  for (let index = 0; index < nodes.length; index += 1) {
    const top = nodes[index].offsetTop;
    const bottom = top + nodes[index].offsetHeight;

    if (current.length === 0) {
      pageTop = top;
      if (bottom - pageTop > height) oversized.push(index);
    } else if (bottom - pageTop > height) {
      groups.push(current);
      current = [];
      pageTop = top;
      if (bottom - pageTop > height) oversized.push(index);
    }

    current.push(index);
  }

  if (current.length) groups.push(current);
  measure.remove();

  return { groups, oversized };
}

function splitBlock(item) {
  const text = item.text;
  const middle = Math.floor(text.length / 2);

  let cut = text.lastIndexOf('. ', middle);
  if (cut < text.length * 0.25) cut = text.lastIndexOf(' ', middle);
  if (cut < text.length * 0.1) cut = middle;

  return [
    { ...item, text: text.slice(0, cut + 1).trim() },
    { ...item, text: text.slice(cut + 1).trim() },
  ].filter((part) => part.text.length > 0);
}

function paginateBook() {
  const { width, height } = contentSize();
  if (width < 40 || height < 40) return false;

  // Leave room for the last paragraph margin, which offsetHeight does not include.
  const usableHeight = Math.max(80, height - 32);

  let source = blocks;
  let groups = null;

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const result = groupBlocks(source, width, usableHeight);

    if (!result.oversized.length) {
      groups = result.groups;
      break;
    }

    // Split every oversized block at once, then measure again.
    const split = new Map();
    for (const index of result.oversized) {
      const parts = splitBlock(source[index]);
      if (parts.length > 1) split.set(index, parts);
    }

    if (!split.size) break;

    source = source.flatMap((item, index) => split.get(index) ?? [item]);
  }

  if (!groups) {
    // Last-resort split: one block per page.
    groups = source.map((_, index) => [index]);
  }

  const nextPages = [];
  let offset = 0;

  for (const group of groups) {
    const items = group.map((index) => source[index]).filter(Boolean);
    if (!items.length) continue;

    nextPages.push({ items, startChar: offset });
    offset += items.reduce((sum, item) => sum + item.text.length + 1, 0);
  }

  pages = nextPages;
  return true;
}

/* ---------------------------------------------------------------- */
/* Spreads, rendering, persistence                                  */
/* ---------------------------------------------------------------- */

function isTwoPage() {
  return getComputedStyle(els.pageRight).display !== 'none';
}

function spreadCount() {
  return isTwoPage() ? Math.ceil(pages.length / 2) : pages.length;
}

function pageIndexesForSpread(spread) {
  if (!isTwoPage()) {
    return pages[spread] ? [spread] : [];
  }

  const first = spread * 2;
  const indexes = [];
  if (pages[first]) indexes.push(first);
  if (pages[first + 1]) indexes.push(first + 1);
  return indexes;
}

function pageIndexForOffset(offset) {
  let found = 0;

  for (let index = 0; index < pages.length; index += 1) {
    if (pages[index].startChar <= offset) found = index;
    else break;
  }

  return found;
}

function toSpread(pageIndex) {
  return isTwoPage() ? Math.floor(pageIndex / 2) : pageIndex;
}

function renderPage(content, number, page, pageIndex) {
  const fragment = document.createDocumentFragment();

  for (const item of page?.items ?? []) {
    fragment.append(createBlockElement(item));
  }

  content.replaceChildren(fragment);
  number.textContent = page ? String(pageIndex + 1) : '';
}

function renderSpread() {
  const twoPage = isTwoPage();
  const totalSpreads = Math.max(1, spreadCount());
  spreadIndex = Math.min(Math.max(0, spreadIndex), totalSpreads - 1);

  const first = twoPage ? spreadIndex * 2 : spreadIndex;
  const second = twoPage ? first + 1 : -1;

  renderPage(els.contentLeft, els.numberLeft, pages[first], first);
  renderPage(els.contentRight, els.numberRight, pages[second], second);

  if (speechHighlight) speechHighlight.clear();
  updateChrome();
  saveProgress();
}

function updateChrome() {
  const twoPage = isTwoPage();
  const total = pages.length;
  const first = twoPage ? spreadIndex * 2 : spreadIndex;

  if (!total) {
    els.progress.textContent = 'No pages';
  } else if (twoPage) {
    els.progress.textContent = `${first + 1}–${Math.min(first + 2, total)} / ${total}`;
  } else {
    els.progress.textContent = `${first + 1} / ${total}`;
  }

  els.prevBtn.disabled = spreadIndex <= 0;
  els.nextBtn.disabled = spreadIndex >= Math.max(1, spreadCount()) - 1;
  els.readBtn.disabled = pages.length === 0;
}

function saveProgress() {
  const index = isTwoPage() ? spreadIndex * 2 : spreadIndex;
  const page = pages[index];
  if (!page) return;

  try {
    localStorage.setItem(PROGRESS_KEY, String(page.startChar));
  } catch {
    // Storage may be unavailable (private mode); reading still works.
  }
}

function readProgress() {
  try {
    return Number(localStorage.getItem(PROGRESS_KEY)) || 0;
  } catch {
    return 0;
  }
}

/* ---------------------------------------------------------------- */
/* Page turning                                                     */
/* ---------------------------------------------------------------- */

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function createFlipClone(source, direction) {
  const sourceRect = source.getBoundingClientRect();
  const bookRect = els.book.getBoundingClientRect();

  const clone = source.cloneNode(true);
  clone.removeAttribute('id');
  clone.setAttribute('aria-hidden', 'true');
  for (const node of clone.querySelectorAll('[id]')) node.removeAttribute('id');
  clone.classList.add('flip');

  Object.assign(clone.style, {
    position: 'absolute',
    insetBlockStart: `${sourceRect.top - bookRect.top}px`,
    insetInlineStart: `${sourceRect.left - bookRect.left}px`,
    inlineSize: `${sourceRect.width}px`,
    blockSize: `${sourceRect.height}px`,
    margin: '0',
    zIndex: '6',
    transformOrigin: direction > 0 ? 'left center' : 'right center',
    backfaceVisibility: 'hidden',
  });

  return clone;
}

async function turnPage(direction) {
  if (turning) return false;

  const target = spreadIndex + direction;
  if (target < 0 || target >= spreadCount()) return false;

  if (speechHighlight) speechHighlight.clear();

  if (prefersReducedMotion() || typeof Element.prototype.animate !== 'function') {
    spreadIndex = target;
    renderSpread();
    return true;
  }

  turning = true;
  els.prevBtn.disabled = true;
  els.nextBtn.disabled = true;

  const source = direction > 0 && isTwoPage() ? els.pageRight : els.pageLeft;
  const clone = createFlipClone(source, direction);
  els.book.append(clone);

  const animation = clone.animate(
    direction > 0
      ? [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }]
      : [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }],
    { duration: FLIP_DURATION, easing: 'cubic-bezier(0.25, 0.8, 0.3, 1)' },
  );

  await new Promise((resolve) => {
    setTimeout(resolve, FLIP_DURATION * 0.42);
  });

  spreadIndex = target;
  renderSpread();

  await animation.finished.catch(() => {});
  clone.remove();

  turning = false;
  updateChrome();
  return true;
}

async function goToPage(direction) {
  stopReading();
  await turnPage(direction);
}

/* ---------------------------------------------------------------- */
/* Speech and highlighting                                          */
/* ---------------------------------------------------------------- */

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

      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      if (child.dataset?.tts === 'skip') continue;

      if (child.nodeName === 'BR') {
        appendBreak();
        continue;
      }

      const block = BLOCK_TAGS.has(child.tagName);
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

function applyHighlight(text, segments, charIndex, charLength) {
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

function stopFallback() {
  fallbackToken += 1;
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

function startFallback(text, segments, session) {
  stopFallback();
  if (!speechHighlight) return;

  const words = [...text.matchAll(/\S+/g)].map((match) => ({
    index: match.index,
    value: match[0],
  }));

  if (!words.length) return;

  const token = fallbackToken;
  let position = 0;

  const schedule = (delay) => {
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;

      if (!reading || session !== readSession || token !== fallbackToken) return;

      const word = words[position];
      if (!word) return;

      applyHighlight(text, segments, word.index, word.value.length);
      position += 1;

      if (position < words.length) schedule(estimateWordDuration(word.value));
    }, delay);
  };

  schedule(350);
}

function getSelectedVoice() {
  return allVoices.find((voice) => voice.voiceURI === els.voice.value) ?? null;
}

function setReadingChrome() {
  els.readBtn.textContent = reading ? 'Stop' : 'Read';
  els.readBtn.classList.toggle('btn--reading', reading);
  els.readBtn.setAttribute(
    'aria-label',
    reading ? 'Stop reading' : 'Read this page aloud',
  );
}

function contentForPageIndex(index) {
  const indexes = pageIndexesForSpread(spreadIndex);
  if (index === indexes[0]) return els.contentLeft;
  if (indexes.length > 1 && index === indexes[1]) return els.contentRight;
  return null;
}

function speakPage(index, session) {
  const content = contentForPageIndex(index);
  if (!content) {
    speakNext();
    return;
  }

  const { text, segments } = buildTextIndex(content);
  if (!text.trim()) {
    speakNext();
    return;
  }

  const utterance = new SpeechSynthesisUtterance(text);
  const voice = getSelectedVoice();
  let startedAt = 0;
  let wordBoundaries = 0;

  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = document.documentElement.lang;
  }

  utterance.addEventListener('start', () => {
    if (!reading || session !== readSession) return;
    startedAt = performance.now();
    startFallback(text, segments, session);
  });

  utterance.addEventListener('boundary', (event) => {
    if (!reading || session !== readSession) return;
    if (event.name !== 'word') return;

    wordBoundaries += 1;
    if (!speechHighlight) return;

    stopFallback();
    applyHighlight(text, segments, event.charIndex, event.charLength);
  });

  utterance.addEventListener('end', () => {
    if (!reading || session !== readSession) return;

    // Some voices cannot pronounce the book's language and finish almost
    // instantly without producing a single word boundary. Do not let that
    // flip through the whole book at full speed.
    const duration = startedAt ? performance.now() - startedAt : 0;
    const charsPerSecond = duration > 0 ? text.length / (duration / 1000) : 0;
    if (text.length > 80 && wordBoundaries === 0 && charsPerSecond > 120) {
      stopReading();
      showStatus('This voice cannot read the book’s language. Choose another voice.');
      return;
    }

    stopFallback();
    if (speechHighlight) speechHighlight.clear();
    speakNext();
  });

  utterance.addEventListener('error', () => {
    if (!reading || session !== readSession) return;
    stopReading();
    showStatus('Speech failed. Try another voice.');
  });

  currentUtterance = utterance;
  synth.speak(utterance);
}

function speakNext() {
  if (!reading) return;

  const session = readSession;
  const index = pageQueue.shift();

  if (index !== undefined) {
    speakPage(index, session);
    return;
  }

  if (spreadIndex >= spreadCount() - 1) {
    stopReading();
    return;
  }

  turnPage(1).then((turned) => {
    if (!turned || !reading || session !== readSession) return;
    pageQueue = pageIndexesForSpread(spreadIndex);
    speakNext();
  });
}

function startReading() {
  if (!pages.length) return;

  stopReading();
  hideStatus();
  reading = true;
  readSession += 1;
  pageQueue = pageIndexesForSpread(spreadIndex);
  setReadingChrome();
  speakNext();
}

function stopReading() {
  readSession += 1;
  reading = false;
  pageQueue = [];
  currentUtterance = null;
  synth.cancel();
  stopFallback();

  if (speechHighlight) speechHighlight.clear();

  setReadingChrome();

  if (pendingRelayout) {
    pendingRelayout = false;
    scheduleRelayout();
  }
}

function toggleReading() {
  if (reading) stopReading();
  else startReading();
}

/* ---------------------------------------------------------------- */
/* Voices                                                           */
/* ---------------------------------------------------------------- */

function readSavedVoice() {
  try {
    return localStorage.getItem(VOICE_KEY);
  } catch {
    return null;
  }
}

function saveVoice() {
  try {
    if (els.voice.value) localStorage.setItem(VOICE_KEY, els.voice.value);
  } catch {
    // Storage may be unavailable.
  }
}

function buildVoiceGroup(label, voices) {
  if (!voices.length) return null;

  const group = document.createElement('optgroup');
  group.label = label;

  for (const voice of voices) {
    const option = document.createElement('option');
    option.value = voice.voiceURI;
    option.textContent = `${voice.name} (${voice.lang})`;
    group.append(option);
  }

  return group;
}

function loadVoices() {
  const voices = synth.getVoices();
  if (!voices.length) return;

  allVoices = voices;

  const seen = new Set();
  const remote = [];
  const local = [];

  for (const voice of voices) {
    if (seen.has(voice.voiceURI)) continue;
    seen.add(voice.voiceURI);

    if (voice.name.includes('Google') || !voice.localService) remote.push(voice);
    else local.push(voice);
  }

  const sortVoices = (list) =>
    list.toSorted(
      (a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name),
    );

  const groups = [
    buildVoiceGroup('Google / remote', sortVoices(remote)),
    buildVoiceGroup('Local', sortVoices(local)),
  ].filter(Boolean);

  if (!groups.length) return;

  els.voice.replaceChildren(...groups);
  els.voice.disabled = false;

  const saved = readSavedVoice();
  if (saved && [...els.voice.options].some((option) => option.value === saved)) {
    els.voice.value = saved;
  }
}

/* ---------------------------------------------------------------- */
/* Responsive repagination                                          */
/* ---------------------------------------------------------------- */

function currentLayoutSignature() {
  const { width, height } = contentSize();
  return `${Math.round(width)}x${Math.round(height)}x${isTwoPage()}`;
}

function scheduleRelayout() {
  clearTimeout(relayoutTimer);

  relayoutTimer = setTimeout(() => {
    if (!blocks.length) return;

    if (reading) {
      pendingRelayout = true;
      return;
    }

    const signature = currentLayoutSignature();
    if (signature === layoutSignature) return;

    const firstIndex = isTwoPage() ? spreadIndex * 2 : spreadIndex;
    const offset = pages[firstIndex]?.startChar ?? readProgress();

    if (!paginateBook()) return;

    layoutSignature = signature;
    spreadIndex = toSpread(pageIndexForOffset(offset));
    renderSpread();
  }, 200);
}

/* ---------------------------------------------------------------- */
/* Events and startup                                               */
/* ---------------------------------------------------------------- */

els.readBtn.addEventListener('click', toggleReading);
els.prevBtn.addEventListener('click', () => void goToPage(-1));
els.nextBtn.addEventListener('click', () => void goToPage(1));

els.voice.addEventListener('change', () => {
  saveVoice();
  stopReading();
});

synth.addEventListener('voiceschanged', loadVoices);

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }

  const target = event.target;
  const isFormControl =
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest('button, select, input, textarea, a[href]'));

  if (isFormControl) return;

  if (event.key === 'ArrowRight') {
    event.preventDefault();
    void goToPage(1);
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    void goToPage(-1);
  } else if (event.key === ' ' || event.key === 'Spacebar') {
    event.preventDefault();
    toggleReading();
  }
});

new ResizeObserver(scheduleRelayout).observe(els.reader);

async function init() {
  try {
    const response = await fetch(BOOK_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const raw = await response.text();
    blocks = parseBook(raw);

    if (document.fonts?.ready) {
      await document.fonts.ready.catch(() => {});
    }

    if (!paginateBook()) throw new Error('No layout space for the book');

    spreadIndex = toSpread(pageIndexForOffset(readProgress()));
    layoutSignature = currentLayoutSignature();
    renderSpread();

    hideStatus();
    loadVoices();
  } catch {
    showStatus('Could not load the book.');
  }
}

loadVoices();
setReadingChrome();
void init();
