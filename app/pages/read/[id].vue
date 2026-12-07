<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  chunkPageText,
  collectPageText,
  findWord,
  rangeForOffsets,
  type TextChunk,
  type TextSegment,
} from '~/utils/page-text'

definePageMeta({ layout: 'reader' })

const route = useRoute()
const bookId = String(route.params.id)

const { getBook, getProgress, saveProgress } = useLibrary()

const viewEl = ref<HTMLDivElement | null>(null)
const title = ref('Loading…')

useHead({
  title: computed(() =>
    title.value === 'Loading…' ? 'Reader' : `${title.value} · Read`,
  ),
})
const author = ref('')
const ready = ref(false)
const loadError = ref('')
const playbackError = ref('')
const liveMessage = ref('')
const percent = ref(0)
const atStart = ref(true)
const atEnd = ref(false)

const voices = ref<SpeechSynthesisVoice[]>([])
const voicesLoaded = ref(false)
const voiceUri = ref('')
const rate = ref(1)
const language = ref('ru')
const playing = ref(false)
const paused = ref(false)

const rates = [0.8, 0.9, 1, 1.1, 1.25, 1.5]

let epubBook: any = null
let rendition: any = null
let segments: TextSegment[] = []
let chunks: TextChunk[] = []
let currentLocation: any = null
let currentChunk = -1
let utterance: SpeechSynthesisUtterance | null = null
let wordTimer: ReturnType<typeof setInterval> | null = null
let timerWords: Array<{ start: number; end: number }> = []
let timerWordIndex = 0
let timerChunk: TextChunk | null = null
let boundarySeenForChunk = false
let resumeOnRelocate = false
let progressTimer: ReturnType<typeof setTimeout> | null = null
let readyFallback: ReturnType<typeof setTimeout> | null = null
let voicesFallback: ReturnType<typeof setTimeout> | null = null
let locationsReady = false
let disposed = false

const speaking = computed(() => playing.value && !paused.value)
const languageBase = computed(
  () => language.value.toLowerCase().split(/[-_]/)[0] || '',
)

const matchingVoices = computed(() => {
  const base = languageBase.value
  if (!base || base === 'und') {
    return voices.value
  }
  return voices.value.filter(
    (voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === base,
  )
})

const selectedVoice = computed(
  () => matchingVoices.value.find((voice) => voice.voiceURI === voiceUri.value) ?? null,
)

const languageName = computed(() => languageLabel(languageBase.value))

const canSpeak = computed(
  () =>
    ready.value &&
    !loadError.value &&
    (matchingVoices.value.length > 0 || !languageBase.value),
)

const voiceWarning = computed(() => {
  if (!ready.value || !voicesLoaded.value) {
    return ''
  }
  if (!voices.value.length) {
    return 'No speech voices are available in this browser.'
  }
  if (!matchingVoices.value.length) {
    return `No ${languageName.value} voice is installed. Add one in your operating system to enable read-aloud.`
  }
  return ''
})

const statusText = computed(() => {
  if (loadError.value) {
    return loadError.value
  }
  if (!ready.value) {
    return 'Opening book…'
  }
  return ''
})

const percentLabel = computed(() =>
  ready.value ? `${Math.round(percent.value)}%` : '—',
)

onMounted(async () => {
  loadPreferences()
  loadVoices()
  window.speechSynthesis?.addEventListener('voiceschanged', loadVoices)
  window.addEventListener('keydown', onKeydown)

  voicesFallback = setTimeout(() => {
    if (!voicesLoaded.value) {
      voicesLoaded.value = true
      refreshVoiceSelection()
    }
  }, 1500)

  readyFallback = setTimeout(() => {
    if (!ready.value && !loadError.value && rendition) {
      ready.value = true
    }
  }, 6000)

  try {
    const saved = await getBook(bookId)
    if (!saved) {
      loadError.value = 'This book is not in your library.'
      return
    }

    title.value = saved.title
    author.value = saved.author
    if (saved.language) {
      language.value = saved.language
    }

    const buffer = await saved.file.arrayBuffer()
    const { default: ePub } = await import('epubjs')
    epubBook = ePub(buffer)

    const metadata = await epubBook.loaded.metadata.catch(() => null)
    if (metadata) {
      const metaLanguage = normalizeLanguage(metadata.language)
      if (metaLanguage) {
        language.value = metaLanguage
      }
      if (metadata.title) {
        title.value = metadata.title
      }
      if (metadata.creator) {
        author.value = metadata.creator
      }
    }

    refreshVoiceSelection()

    if (!viewEl.value) {
      return
    }

    rendition = epubBook.renderTo(viewEl.value, {
      width: '100%',
      height: '100%',
      flow: 'paginated',
      spread: 'none',
      allowScriptedContent: false,
    })

    rendition.themes.register('paper', {
      body: {
        'font-family': 'Georgia, "Iowan Old Style", "Times New Roman", serif',
        color: '#241f19',
        background: '#f5f0e4',
        'line-height': '1.65',
        padding: '1rem 1.25rem',
        'box-sizing': 'border-box',
      },
      p: { 'margin-block': '0 0 0.85em' },
      'h1, h2, h3': { 'line-height': '1.25' },
      a: { color: '#1a4fa0' },
      img: { 'max-inline-size': '100%', 'block-size': 'auto' },
    })
    rendition.themes.select('paper')

    rendition.hooks.content.register((contents: any) => {
      injectStyles(contents)
      contents.document?.addEventListener('keydown', onKeydown)
    })

    rendition.on('relocated', handleRelocated)

    const savedProgress = await getProgress(bookId)

    try {
      await rendition.display(savedProgress?.cfi || undefined)
    } catch {
      await rendition.display()
    }

    if (!ready.value) {
      const location = rendition.currentLocation?.()
      if (location?.start?.cfi) {
        handleRelocated(location)
      }
    }

    scheduleLocations()
  } catch (cause) {
    loadError.value =
      cause instanceof Error
        ? `The book could not be opened: ${cause.message}`
        : 'The book could not be opened.'
  }
})

onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('keydown', onKeydown)
  window.speechSynthesis?.removeEventListener('voiceschanged', loadVoices)

  if (readyFallback) {
    clearTimeout(readyFallback)
  }
  if (voicesFallback) {
    clearTimeout(voicesFallback)
  }
  if (progressTimer) {
    clearTimeout(progressTimer)
  }

  if (currentLocation?.start?.cfi) {
    saveProgress(bookId, currentLocation.start.cfi, percent.value).catch(() => {})
  }

  stopSpeech()

  try {
    rendition?.destroy?.()
  } catch {
    // The rendition may already be gone.
  }
  try {
    epubBook?.destroy?.()
  } catch {
    // The book may already be gone.
  }
})

watch([languageBase, voices], () => {
  refreshVoiceSelection()
})

watch(voiceUri, (value) => {
  if (!value || typeof window === 'undefined') {
    return
  }
  try {
    localStorage.setItem(
      `speech-library:voice:${languageBase.value || 'any'}`,
      value,
    )
  } catch {
    // Preferences are optional.
  }
  restartCurrentChunk()
})

watch(rate, (value) => {
  if (typeof window === 'undefined') {
    return
  }
  try {
    localStorage.setItem('speech-library:rate', String(value))
  } catch {
    // Preferences are optional.
  }
  restartCurrentChunk()
})

function languageLabel(base: string): string {
  const names: Record<string, string> = {
    ru: 'Russian',
    en: 'English',
    uk: 'Ukrainian',
    be: 'Belarusian',
    de: 'German',
    fr: 'French',
    es: 'Spanish',
    it: 'Italian',
    pl: 'Polish',
    pt: 'Portuguese',
    tr: 'Turkish',
    ja: 'Japanese',
    zh: 'Chinese',
  }
  return names[base] || (base ? base.toUpperCase() : 'this language')
}

function normalizeLanguage(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string') {
    return ''
  }
  return raw.trim().toLowerCase().split(/[,\s]+/)[0] || ''
}

function loadPreferences() {
  try {
    const stored = Number(localStorage.getItem('speech-library:rate'))
    if (Number.isFinite(stored) && stored >= 0.5 && stored <= 2) {
      rate.value = stored
    }
  } catch {
    // Preferences are optional.
  }
}

function loadVoices() {
  if (!('speechSynthesis' in window)) {
    voicesLoaded.value = true
    return
  }

  const list = window.speechSynthesis.getVoices()
  if (list.length) {
    voices.value = list
    voicesLoaded.value = true
  }
  refreshVoiceSelection()
}

function refreshVoiceSelection() {
  const matching = matchingVoices.value
  if (!matching.length) {
    voiceUri.value = ''
    return
  }

  if (matching.some((voice) => voice.voiceURI === voiceUri.value)) {
    return
  }

  let stored: string | null = null
  try {
    stored = localStorage.getItem(
      `speech-library:voice:${languageBase.value || 'any'}`,
    )
  } catch {
    stored = null
  }

  const pick =
    matching.find((voice) => voice.voiceURI === stored) || matching[0]
  voiceUri.value = pick.voiceURI
}

function getContents(): any | null {
  const list = rendition?.getContents?.()
  if (!Array.isArray(list) || !list.length) {
    return null
  }
  return list.find((item: any) => item?.document?.body) ?? list[0]
}

function injectStyles(contents: any) {
  const doc = contents?.document
  if (!doc?.head || doc.getElementById('tts-reader-style')) {
    return
  }

  const style = doc.createElement('style')
  style.id = 'tts-reader-style'
  style.textContent = `
    ::highlight(tts-word) { background-color: #ffd54f; color: #1c1400; }
    ::selection { background-color: #ffd54f; color: #1c1400; }
  `
  doc.head.append(style)
}

function handleRelocated(location: any) {
  if (disposed || !location?.start?.cfi) {
    return
  }

  currentLocation = location
  atStart.value = Boolean(location.atStart)
  atEnd.value = Boolean(location.atEnd)

  const value = percentFromLocation(location)
  if (value !== null) {
    percent.value = value
  }

  queueProgress(location.start.cfi)
  buildPage(location)

  if (!ready.value) {
    ready.value = true
    if (readyFallback) {
      clearTimeout(readyFallback)
    }
  }

  if (resumeOnRelocate) {
    resumeOnRelocate = false
    if (playing.value) {
      startSpeechFromPage()
    }
  }
}

function percentFromLocation(location: any): number | null {
  const startPercentage = location?.start?.percentage
  if (typeof startPercentage === 'number' && Number.isFinite(startPercentage)) {
    return Math.max(0, Math.min(100, startPercentage * 100))
  }

  if (locationsReady && epubBook?.locations && location?.start?.cfi) {
    const value = epubBook.locations.percentageFromCfi(location.start.cfi)
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.max(0, Math.min(100, value * 100))
    }
  }

  const spineLength = epubBook?.spine?.length || 0
  const index = location?.start?.index
  if (!spineLength || typeof index !== 'number') {
    return null
  }

  const displayed = location.start.displayed
  const within =
    displayed && displayed.total
      ? (displayed.page - 1) / Math.max(1, displayed.total)
      : 0

  return Math.max(0, Math.min(100, ((index + within) / spineLength) * 100))
}

function queueProgress(cfi: string) {
  if (progressTimer) {
    clearTimeout(progressTimer)
  }
  progressTimer = setTimeout(() => {
    saveProgress(bookId, cfi, percent.value).catch(() => {})
  }, 700)
}

function scheduleLocations() {
  if (!epubBook?.locations) {
    return
  }

  const generate = () => {
    epubBook.locations
      .generate(1400)
      .then(() => {
        if (disposed) {
          return
        }
        locationsReady = true
        if (currentLocation) {
          const value = percentFromLocation(currentLocation)
          if (value !== null) {
            percent.value = value
          }
        }
      })
      .catch(() => {})
  }

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(generate, { timeout: 4000 })
  } else {
    setTimeout(generate, 1200)
  }
}

function buildPage(location: any) {
  segments = []
  chunks = []

  const contents = getContents()
  if (!contents || !location?.start?.cfi || !location?.end?.cfi) {
    return
  }

  try {
    const startRange = contents.range(location.start.cfi)
    const endRange = contents.range(location.end.cfi)
    if (!startRange || !endRange) {
      return
    }

    const doc = contents.document
    const range = doc.createRange()
    range.setStart(startRange.startContainer, startRange.startOffset)
    range.setEnd(endRange.endContainer, endRange.endOffset)

    if (range.collapsed) {
      return
    }

    const page = collectPageText(doc.body, range)
    segments = page.segments
    chunks = chunkPageText(page.text)
  } catch {
    segments = []
    chunks = []
  }
}

function toggleSpeech() {
  playbackError.value = ''

  if (!playing.value) {
    if (!canSpeak.value) {
      return
    }
    playing.value = true
    paused.value = false
    startSpeechFromPage()
    return
  }

  if (paused.value) {
    paused.value = false
    window.speechSynthesis.resume()
    if (timerChunk && !boundarySeenForChunk) {
      startWordTimer(timerChunk, timerWordIndex)
    }
    liveMessage.value = 'Reading resumed.'
    return
  }

  paused.value = true
  window.speechSynthesis.pause()
  stopWordTimer()
  liveMessage.value = 'Reading paused.'
}

function startSpeechFromPage() {
  if (!playing.value) {
    return
  }

  paused.value = false
  clearHighlight()

  if (!chunks.length) {
    if (atEnd.value) {
      finishPlayback()
    } else {
      turnPage(1)
    }
    return
  }

  speakChunk(0)
}

function speakChunk(index: number) {
  if (!playing.value) {
    return
  }

  if (index >= chunks.length) {
    if (atEnd.value) {
      finishPlayback()
    } else {
      turnPage(1)
    }
    return
  }

  currentChunk = index
  const chunk = chunks[index]
  const voice = selectedVoice.value

  if (!voice && languageBase.value) {
    stopSpeech()
    playbackError.value = voiceWarning.value || 'No matching voice is available.'
    return
  }

  const utter = new SpeechSynthesisUtterance(chunk.text)
  if (voice) {
    utter.voice = voice
    utter.lang = voice.lang
  } else {
    utter.lang = language.value
  }
  utter.rate = rate.value
  utter.pitch = 1

  boundarySeenForChunk = false
  timerChunk = chunk

  utter.onboundary = (event) => {
    if (utterance !== utter) {
      return
    }

    boundarySeenForChunk = true
    stopWordTimer()

    const charIndex =
      typeof event.charIndex === 'number' && event.charIndex >= 0
        ? event.charIndex
        : 0
    highlightWordInChunk(chunk, charIndex)
  }

  utter.onend = () => {
    if (utterance !== utter) {
      return
    }

    utterance = null
    stopWordTimer()
    clearHighlight()

    if (playing.value) {
      speakChunk(currentChunk + 1)
    }
  }

  utter.onerror = (event) => {
    if (utterance !== utter) {
      return
    }

    utterance = null
    stopWordTimer()
    const reason = (event as SpeechSynthesisErrorEvent).error

    if (reason === 'interrupted' || reason === 'canceled') {
      return
    }

    playing.value = false
    paused.value = false
    clearHighlight()
    playbackError.value =
      reason === 'not-allowed'
        ? 'The browser blocked speech. Press Play to try again.'
        : `Speech failed${reason ? `: ${reason}` : ''}.`
  }

  utterance = utter
  startWordTimer(chunk)
  window.speechSynthesis.speak(utter)
  liveMessage.value = `Reading page ${Math.round(percent.value)} percent.`
}

function speakNextChunk() {
  speakChunk(currentChunk + 1)
}

function startWordTimer(chunk: TextChunk, fromIndex = 0) {
  stopWordTimer()
  timerWords = [...chunk.text.matchAll(/[^\s]+/g)].map((match) => {
    const start = match.index ?? 0
    return { start, end: start + match[0].length }
  })
  timerChunk = chunk

  if (!timerWords.length) {
    return
  }

  timerWordIndex = Math.max(0, Math.min(timerWords.length - 1, fromIndex))
  highlightWordInChunk(chunk, timerWords[timerWordIndex].start)

  const interval = Math.max(130, 60000 / (170 * rate.value))
  wordTimer = setInterval(() => {
    if (boundarySeenForChunk) {
      stopWordTimer()
      return
    }

    timerWordIndex += 1
    if (timerWordIndex >= timerWords.length) {
      stopWordTimer()
      return
    }

    highlightWordInChunk(chunk, timerWords[timerWordIndex].start)
  }, interval)
}

function stopWordTimer() {
  if (wordTimer) {
    clearInterval(wordTimer)
    wordTimer = null
  }
}

function highlightWordInChunk(chunk: TextChunk, charIndex: number) {
  const local = Math.max(0, Math.min(chunk.text.length - 1, charIndex))
  const word = findWord(chunk.text, local)
  highlightRange(chunk.start + word.start, chunk.start + word.end)
}

function highlightRange(start: number, end: number) {
  const contents = getContents()
  const win = contents?.window as any
  if (!win?.CSS?.highlights || typeof win.Highlight !== 'function') {
    return
  }

  const range = rangeForOffsets(segments, start, end)
  if (!range) {
    return
  }

  try {
    win.CSS.highlights.set('tts-word', new win.Highlight(range))
  } catch {
    // Highlighting is optional.
  }
}

function clearHighlight() {
  const contents = getContents()
  const win = contents?.window as any
  win?.CSS?.highlights?.delete('tts-word')
}

function restartCurrentChunk() {
  if (!playing.value || paused.value || !chunks.length) {
    return
  }
  cancelUtterance()
  speakChunk(Math.max(0, currentChunk))
}

function cancelUtterance() {
  utterance = null
  try {
    window.speechSynthesis.cancel()
  } catch {
    // Nothing to cancel.
  }
  stopWordTimer()
}

function stopSpeech() {
  playing.value = false
  paused.value = false
  resumeOnRelocate = false
  cancelUtterance()
  clearHighlight()
}

function finishPlayback() {
  stopSpeech()
  liveMessage.value = 'Finished reading the book.'
}

function turnPage(direction: 1 | -1) {
  if (!rendition || !ready.value) {
    return
  }

  if (direction > 0 && atEnd.value) {
    if (playing.value) {
      finishPlayback()
    }
    return
  }

  if (direction < 0 && atStart.value) {
    return
  }

  if (playing.value) {
    if (paused.value) {
      stopSpeech()
    } else {
      resumeOnRelocate = true
      cancelUtterance()
    }
  }

  const result = direction > 0 ? rendition.next() : rendition.prev()
  Promise.resolve(result).catch(() => {
    resumeOnRelocate = false
    if (playing.value) {
      stopSpeech()
      playbackError.value = 'Could not turn the page.'
    }
  })
}

function nextPage() {
  turnPage(1)
}

function prevPage() {
  turnPage(-1)
}

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented) {
    return
  }

  const target = event.target as HTMLElement | null
  const tag = target?.tagName
  if (tag && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'OPTION'].includes(tag)) {
    return
  }

  if (event.key === 'ArrowRight') {
    event.preventDefault()
    nextPage()
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    prevPage()
  } else if (event.code === 'Space' || event.key === ' ') {
    event.preventDefault()
    toggleSpeech()
  }
}
</script>

<template>
  <div class="reader">
    <div class="reader__bar">
      <div class="reader__identity">
        <NuxtLink to="/" class="btn btn--icon btn--text" aria-label="Back to library">
          <AppIcon name="arrow-left" :size="19" />
        </NuxtLink>
        <div class="reader__titles">
          <p class="reader__title">{{ title }}</p>
          <p class="reader__author">{{ author || 'Unknown author' }}</p>
        </div>
      </div>

      <div class="reader__group">
        <button
          class="btn btn--icon btn--outlined"
          type="button"
          :disabled="!ready || atStart"
          aria-label="Previous page"
          @click="prevPage"
        >
          <AppIcon name="chevron-left" :size="19" />
        </button>
        <button
          class="btn btn--icon"
          :class="speaking ? 'btn--reading' : 'btn--filled'"
          type="button"
          :disabled="!canSpeak"
          :aria-label="speaking ? 'Pause reading' : 'Start reading'"
          :aria-pressed="speaking"
          @click="toggleSpeech"
        >
          <AppIcon :name="speaking ? 'pause' : 'play'" :size="19" />
        </button>
        <button
          class="btn btn--icon btn--outlined"
          type="button"
          :disabled="!ready || atEnd"
          aria-label="Next page"
          @click="nextPage"
        >
          <AppIcon name="chevron-right" :size="19" />
        </button>
      </div>

      <div class="reader__group reader__group--end">
        <label class="visually-hidden" for="reader-voice">Voice</label>
        <select
          id="reader-voice"
          v-model="voiceUri"
          class="reader__voice"
          :disabled="!matchingVoices.length"
        >
          <option v-if="!matchingVoices.length" value="">No voice</option>
          <option
            v-for="voice in matchingVoices"
            :key="voice.voiceURI"
            :value="voice.voiceURI"
          >
            {{ voice.name }} ({{ voice.lang }})
          </option>
        </select>

        <label class="visually-hidden" for="reader-rate">Speed</label>
        <select id="reader-rate" v-model.number="rate" class="reader__voice reader__voice--rate">
          <option v-for="value in rates" :key="value" :value="value">
            {{ value }}×
          </option>
        </select>

        <p class="reader__progress" aria-label="Reading progress">
          {{ percentLabel }}
        </p>
      </div>

      <p v-if="voiceWarning" class="reader__notice" role="status">
        {{ voiceWarning }}
      </p>
      <p v-if="playbackError" class="reader__notice reader__notice--error" role="alert">
        {{ playbackError }}
      </p>
    </div>

    <div class="reader__stage">
      <div class="reader__book">
        <div ref="viewEl" class="reader__view" />
        <p
          v-if="statusText"
          class="reader__status"
          :class="{ 'reader__status--error': Boolean(loadError) }"
          role="status"
        >
          {{ statusText }}
        </p>
      </div>
    </div>

    <p class="visually-hidden" aria-live="polite">{{ liveMessage }}</p>
  </div>
</template>
