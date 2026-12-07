<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { BookInfo } from '#shared/types'
import {
  libraryBookId,
  type SavedBook,
} from '~/composables/useLibrary'

const route = useRoute()
const id = Number(route.params.id)

const { getBookByFlibustaId, saveBook } = useLibrary()

const { data: book, pending, error } = useAsyncData<BookInfo>(
  `book:${id}`,
  () => $fetch<BookInfo>(`/api/book/${id}`),
  { server: false },
)

useHead({
  title: computed(() => book.value?.title || 'Book'),
})

const savedBook = ref<SavedBook | null>(null)
const saving = ref(false)
const saveError = ref('')
const savedNotice = ref(false)
const statusMessage = ref('')

const coverSrc = computed(() => `/api/cover/${id}`)

const errorMessage = computed(() => {
  if (!error.value) {
    return ''
  }

  return (
    (error.value as { data?: { statusMessage?: string } }).data?.statusMessage ||
    error.value.message ||
    'This book page could not be loaded.'
  )
})

onMounted(async () => {
  try {
    savedBook.value = (await getBookByFlibustaId(id, 'epub')) ?? null
  } catch {
    savedBook.value = null
  }
})

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      statusMessage?: string
      message?: string
    }
    return body.statusMessage || body.message || `Request failed (${response.status})`
  } catch {
    return `Request failed (${response.status})`
  }
}

async function saveEpub() {
  if (!book.value || saving.value) {
    return
  }

  saving.value = true
  saveError.value = ''
  savedNotice.value = false
  statusMessage.value = 'Downloading EPUB…'

  try {
    const response = await fetch(`/api/download/${id}/epub`)
    if (!response.ok) {
      throw new Error(await readError(response))
    }

    const file = await response.blob()
    if (file.size < 64) {
      throw new Error('The downloaded file is empty.')
    }

    let cover: Blob | null = null
    try {
      const coverResponse = await fetch(coverSrc.value)
      if (coverResponse.ok) {
        cover = await coverResponse.blob()
      }
    } catch {
      cover = null
    }

    const saved: SavedBook = {
      id: libraryBookId(book.value.id, 'epub'),
      flibustaId: book.value.id,
      title: book.value.title,
      author: book.value.author,
      language: book.value.language || 'ru',
      format: 'epub',
      cover,
      file,
      size: file.size,
      addedAt: Date.now(),
    }

    await saveBook(saved)
    savedBook.value = saved
    savedNotice.value = true
  } catch (cause) {
    saveError.value =
      cause instanceof Error ? cause.message : 'The book could not be saved.'
  } finally {
    saving.value = false
    statusMessage.value = ''
  }
}
</script>

<template>
  <div class="container">
    <p class="back-link">
      <NuxtLink to="/search" class="btn btn--text">
        <AppIcon name="arrow-left" :size="17" />
        Back to search
      </NuxtLink>
    </p>

    <div v-if="error" class="notice notice--error" role="alert">
      <p>{{ errorMessage }}</p>
      <NuxtLink class="btn btn--text" to="/search">Search again</NuxtLink>
    </div>

    <div v-else-if="pending || !book" class="book-detail" aria-busy="true">
      <div class="book-detail__cover skeleton-card" aria-hidden="true" />
      <div class="book-detail__body" aria-hidden="true">
        <div class="skeleton-line skeleton-line--title" />
        <div class="skeleton-line skeleton-line--short" />
        <div class="skeleton-line" />
        <div class="skeleton-line" />
        <div class="skeleton-line skeleton-line--short" />
      </div>
      <p class="visually-hidden" role="status">Loading book details…</p>
    </div>

    <article v-else class="book-detail">
      <div class="book-detail__cover">
        <BookCover :src="coverSrc" :title="book.title" eager />
      </div>

      <div class="book-detail__body">
        <div>
          <h1 class="book-detail__title">{{ book.title }}</h1>
          <p v-if="book.authors.length" class="book-detail__author">
            <template v-for="(author, index) in book.authors" :key="author.id">
              <NuxtLink :to="`/author/${author.id}`">{{
                author.name
              }}</NuxtLink>
              <span v-if="index < book.authors.length - 1">, </span>
            </template>
          </p>
          <p v-else-if="book.author" class="book-detail__author">
            {{ book.author }}
          </p>
        </div>

        <ul v-if="book.genres.length" class="chips" aria-label="Genres">
          <li v-for="genre in book.genres" :key="genre">{{ genre }}</li>
        </ul>

        <p v-if="book.annotation" class="annotation">{{ book.annotation }}</p>

        <div class="action-row">
          <template v-if="savedBook">
            <NuxtLink class="btn btn--filled" :to="`/read/${savedBook.id}`">
              <AppIcon name="book-open" :size="18" />
              Read book
            </NuxtLink>
            <span class="status-note">
              <AppIcon name="check" :size="17" />
              Saved in your library
            </span>
          </template>

          <button
            v-else
            class="btn btn--filled"
            type="button"
            :disabled="saving || !book.hasEpub"
            @click="saveEpub"
          >
            <AppIcon name="download" :size="18" />
            {{ saving ? 'Saving…' : 'Save EPUB' }}
          </button>

          <p v-if="statusMessage" class="status-note" role="status">
            {{ statusMessage }}
          </p>
        </div>

        <p v-if="savedNotice" class="notice" role="status">
          Saved to this device. You can start reading right away.
        </p>

        <p v-if="saveError" class="notice notice--error" role="alert">
          {{ saveError }}
        </p>

        <p v-if="!book.hasEpub" class="notice">
          An EPUB file is not available for this edition. Go back and pick another
          edition of the book.
        </p>

        <p v-if="book.formats.length" class="muted">
          Available formats: {{ book.formats.join(', ') }}
        </p>
      </div>
    </article>
  </div>
</template>
