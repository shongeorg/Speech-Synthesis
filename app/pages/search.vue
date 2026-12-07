<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { SearchResponse } from '#shared/types'

useHead({ title: 'Search' })

const route = useRoute()
const router = useRouter()

const q = computed(() => String(route.query.q ?? '').trim())
const mode = computed<'books' | 'authors'>(() =>
  route.query.type === 'authors' ? 'authors' : 'books',
)

const draft = ref(q.value)

watch(q, (value) => {
  draft.value = value
})

const { data, pending, error, refresh } = useAsyncData<SearchResponse | null>(
  () => `search:${mode.value}:${q.value || 'empty'}`,
  () =>
    q.value
      ? $fetch<SearchResponse>('/api/search', {
          query: { q: q.value, type: mode.value },
        })
      : Promise.resolve(null),
  { server: false },
)

const errorMessage = computed(() => {
  if (!error.value) {
    return ''
  }

  return (
    (error.value as { data?: { statusMessage?: string } }).data?.statusMessage ||
    error.value.message ||
    'The search failed.'
  )
})

const examples = ['Князь Света', 'Стругацкие', 'Дюна', 'Толкин']

function submit() {
  const value = draft.value.trim()
  router.push({
    path: '/search',
    query: value ? { q: value, type: mode.value } : {},
  })
}

function setMode(next: 'books' | 'authors') {
  if (next === mode.value) {
    return
  }

  router.push({
    path: '/search',
    query: {
      ...(q.value ? { q: q.value } : {}),
      type: next,
    },
  })
}

function runExample(value: string) {
  draft.value = value
  submit()
}
</script>

<template>
  <div class="container">
    <header class="page-head">
      <div>
        <p class="eyebrow">Catalogue</p>
        <h1>Search books</h1>
        <p>
          Look up a title or an author on Flibusta. Book pages open here, and
          EPUB files can be saved to your library.
        </p>
      </div>
    </header>

    <div class="search-layout">
      <div class="search-intro">
        <form class="search-form" role="search" @submit.prevent="submit">
          <label class="visually-hidden" for="search-input">Search query</label>
          <input
            id="search-input"
            v-model="draft"
            class="input"
            type="search"
            name="q"
            placeholder="Book title or author"
            autocomplete="off"
            enterkeyhint="search"
          />
          <button
            class="btn btn--filled"
            type="submit"
            :disabled="!draft.trim()"
          >
            <AppIcon name="search" :size="18" />
            Search
          </button>
        </form>

        <div class="search-controls">
          <div class="segmented" role="group" aria-label="Search by">
            <button
              type="button"
              :aria-pressed="mode === 'books'"
              @click="setMode('books')"
            >
              Books
            </button>
            <button
              type="button"
              :aria-pressed="mode === 'authors'"
              @click="setMode('authors')"
            >
              Authors
            </button>
          </div>

          <p v-if="!q" class="search-hint">
            Try:
            <button
              v-for="example in examples"
              :key="example"
              type="button"
              @click="runExample(example)"
            >
              {{ example }}
            </button>
          </p>
        </div>
      </div>

      <div v-if="error" class="notice notice--error" role="alert">
        <p>{{ errorMessage }}</p>
        <button class="btn btn--text" type="button" @click="refresh()">
          Try again
        </button>
      </div>

      <template v-else-if="pending">
        <p class="visually-hidden" role="status">
          Searching Flibusta for {{ q }}…
        </p>
        <div class="result-list" aria-hidden="true">
          <div
            v-for="index in 5"
            :key="index"
            class="skeleton-row"
          />
        </div>
      </template>

      <template v-else-if="data && data.type === 'books'">
        <section class="result-group" aria-labelledby="books-heading">
          <div class="result-group__head">
            <h2 id="books-heading">Books</h2>
            <p>
              {{ data.total }}
              {{ data.total === 1 ? 'match' : 'matches' }} for “{{ data.query }}”
            </p>
          </div>

          <ul v-if="data.books.length" class="result-list">
            <li v-for="book in data.books" :key="book.id">
              <NuxtLink :to="`/book/${book.id}`" class="result-row">
                <span class="result-row__main">
                  <span class="result-row__title">{{ book.title }}</span>
                  <span class="result-row__meta">
                    {{ book.author || 'Unknown author' }}
                  </span>
                </span>
                <AppIcon name="chevron-right" :size="18" />
              </NuxtLink>
            </li>
          </ul>

          <p v-else class="muted">
            Nothing found. Check the spelling or try an author's surname.
          </p>
        </section>
      </template>

      <template v-else-if="data && data.type === 'authors'">
        <section class="result-group" aria-labelledby="authors-heading">
          <div class="result-group__head">
            <h2 id="authors-heading">Authors</h2>
            <p>
              {{ data.total }}
              {{ data.total === 1 ? 'match' : 'matches' }} for “{{ data.query }}”
            </p>
          </div>

          <ul v-if="data.authors.length" class="result-list">
            <li v-for="author in data.authors" :key="author.id">
              <NuxtLink :to="`/author/${author.id}`" class="result-row">
                <span class="result-row__main">
                  <span class="result-row__title">{{ author.name }}</span>
                  <span class="result-row__meta">
                    {{ author.bookCount }}
                    {{ author.bookCount === 1 ? 'book' : 'books' }}
                  </span>
                </span>
                <AppIcon name="chevron-right" :size="18" />
              </NuxtLink>
            </li>
          </ul>

          <p v-else class="muted">
            Nothing found. Try a different spelling of the author's name.
          </p>
        </section>
      </template>

      <p v-else-if="!q" class="muted">
        Enter a title or an author to start searching.
      </p>
    </div>
  </div>
</template>
