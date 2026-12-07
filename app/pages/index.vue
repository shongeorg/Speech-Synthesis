<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  formatBytes,
  type ReadingProgress,
  type SavedBook,
  type StorageInfo,
} from '~/composables/useLibrary'

useHead({ title: 'My books' })

const { listBooks, listProgress, removeBook, storageInfo } = useLibrary()

const books = ref<SavedBook[]>([])
const progress = ref<Record<string, ReadingProgress>>({})
const coverUrls = ref<Record<string, string>>({})
const storage = ref<StorageInfo | null>(null)
const loading = ref(true)
const loadError = ref('')
const deleting = ref(false)
const pendingDelete = ref<SavedBook | null>(null)
const dialog = ref<HTMLDialogElement | null>(null)

const storageLabel = computed(() => {
  if (!storage.value) {
    return ''
  }

  const count = books.value.length
  const parts = [`${count} ${count === 1 ? 'book' : 'books'}`]
  if (storage.value.usage) {
    parts.push(`${formatBytes(storage.value.usage)} on this device`)
  }
  return parts.join(' · ')
})

onMounted(load)

onBeforeUnmount(() => {
  Object.values(coverUrls.value).forEach((url) => URL.revokeObjectURL(url))
})

async function load() {
  loading.value = true
  loadError.value = ''

  try {
    const [saved, savedProgress, info] = await Promise.all([
      listBooks(),
      listProgress(),
      storageInfo(),
    ])

    books.value = saved
    progress.value = Object.fromEntries(
      savedProgress.map((entry) => [entry.bookId, entry]),
    )
    storage.value = info

    for (const book of saved) {
      if (book.cover) {
        coverUrls.value[book.id] = URL.createObjectURL(book.cover)
      }
    }
  } catch {
    loadError.value = 'The library could not be opened in this browser.'
  } finally {
    loading.value = false
  }
}

function percentFor(id: string): number {
  return Math.round(progress.value[id]?.percent ?? 0)
}

function requestDelete(book: SavedBook) {
  pendingDelete.value = book
  dialog.value?.showModal()
}

function closeDelete() {
  dialog.value?.close()
}

async function confirmDelete() {
  const book = pendingDelete.value
  if (!book || deleting.value) {
    return
  }

  deleting.value = true
  try {
    await removeBook(book.id)
    books.value = books.value.filter((item) => item.id !== book.id)
    delete progress.value[book.id]
    const url = coverUrls.value[book.id]
    if (url) {
      URL.revokeObjectURL(url)
      delete coverUrls.value[book.id]
    }
    dialog.value?.close()
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="container">
    <header class="page-head">
      <div>
        <p class="eyebrow">Library</p>
        <h1>My books</h1>
        <p>
          Save books to this device, then read them with word highlighting and
          text-to-speech.
        </p>
      </div>
      <NuxtLink class="btn btn--filled" to="/search">
        <AppIcon name="search" :size="18" />
        Find books
      </NuxtLink>
    </header>

    <div v-if="loadError" class="notice notice--error" role="alert">
      <p>{{ loadError }}</p>
      <button class="btn btn--text" type="button" @click="load">Try again</button>
    </div>

    <template v-else-if="loading">
      <p class="visually-hidden" role="status">Loading your books…</p>
      <div class="skeleton-grid" aria-hidden="true">
        <div v-for="index in 6" :key="index" class="skeleton-card" />
      </div>
    </template>

    <template v-else-if="books.length">
      <div class="library-toolbar">
        <p class="muted">Stored locally. Nothing is uploaded anywhere.</p>
        <p v-if="storageLabel" class="storage-note">{{ storageLabel }}</p>
      </div>

      <ul class="book-grid">
        <li v-for="book in books" :key="book.id" class="book-card">
          <NuxtLink
            :to="`/read/${book.id}`"
            class="book-card__cover"
            tabindex="-1"
            aria-hidden="true"
          >
            <BookCover :src="coverUrls[book.id]" :title="book.title" />
          </NuxtLink>

          <div class="book-card__body">
            <h2 class="book-card__title">
              <NuxtLink :to="`/read/${book.id}`">{{ book.title }}</NuxtLink>
            </h2>
            <p class="book-card__author">{{ book.author || 'Unknown author' }}</p>

            <div class="book-card__footer">
              <div
                class="meter"
                role="progressbar"
                :aria-label="`Reading progress for ${book.title}`"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="percentFor(book.id)"
              >
                <div
                  class="meter__bar"
                  :style="{ inlineSize: `${percentFor(book.id)}%` }"
                />
              </div>
              <span class="meter-label">
                {{ percentFor(book.id) > 0 ? `${percentFor(book.id)}%` : 'New' }}
              </span>
              <button
                class="btn btn--icon btn--text"
                type="button"
                :aria-label="`Remove ${book.title}`"
                @click="requestDelete(book)"
              >
                <AppIcon name="trash" :size="17" />
              </button>
            </div>
          </div>
        </li>
      </ul>
    </template>

    <div v-else class="empty-state">
      <div class="empty-state__icon">
        <AppIcon name="book-open" :size="30" />
      </div>
      <h2>Your library is empty</h2>
      <p>
        Search for a book on Flibusta and save the EPUB version. Saved books stay
        in this browser, even offline.
      </p>
      <NuxtLink class="btn btn--filled" to="/search">
        <AppIcon name="search" :size="18" />
        Search books
      </NuxtLink>
    </div>

    <dialog ref="dialog" @close="pendingDelete = null">
      <h2>Remove book?</h2>
      <p>
        “{{ pendingDelete?.title }}” will be deleted from this device, together
        with its reading progress.
      </p>
      <div class="dialog-actions">
        <button class="btn btn--text" type="button" @click="closeDelete">
          Cancel
        </button>
        <button
          class="btn btn--danger"
          type="button"
          :disabled="deleting"
          @click="confirmDelete"
        >
          {{ deleting ? 'Removing…' : 'Remove' }}
        </button>
      </div>
    </dialog>
  </div>
</template>
