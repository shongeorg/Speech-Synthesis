<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AuthorInfo } from '#shared/types'

const route = useRoute()
const id = Number(route.params.id)

const { data, pending, error } = useAsyncData<AuthorInfo>(
  `author:${id}`,
  () => $fetch<AuthorInfo>(`/api/author/${id}`),
  { server: false },
)

useHead({
  title: computed(() => data.value?.name || 'Author'),
})

const filter = ref('')

const books = computed(() => {
  const items = data.value?.books ?? []
  const needle = filter.value.trim().toLowerCase()
  if (!needle) {
    return items
  }
  return items.filter((book) => book.title.toLowerCase().includes(needle))
})

const errorMessage = computed(() => {
  if (!error.value) {
    return ''
  }

  return (
    (error.value as { data?: { statusMessage?: string } }).data?.statusMessage ||
    error.value.message ||
    'This author page could not be loaded.'
  )
})
</script>

<template>
  <div class="container">
    <p class="back-link">
      <NuxtLink to="/search?type=authors" class="btn btn--text">
        <AppIcon name="arrow-left" :size="17" />
        Back to authors
      </NuxtLink>
    </p>

    <div v-if="error" class="notice notice--error" role="alert">
      <p>{{ errorMessage }}</p>
      <NuxtLink class="btn btn--text" to="/search">Search again</NuxtLink>
    </div>

    <template v-else-if="pending || !data">
      <div class="page-head" aria-hidden="true">
        <div>
          <div class="skeleton-line skeleton-line--short" />
          <div class="skeleton-line skeleton-line--title" />
        </div>
      </div>
      <div class="result-list" aria-hidden="true">
        <div v-for="index in 6" :key="index" class="skeleton-row" />
      </div>
      <p class="visually-hidden" role="status">Loading author…</p>
    </template>

    <template v-else>
      <header class="page-head">
        <div>
          <p class="eyebrow">Author</p>
          <h1>{{ data.name }}</h1>
          <p>
            {{ data.books.length }}
            {{ data.books.length === 1 ? 'book' : 'books' }} on Flibusta.
          </p>
        </div>
      </header>

      <div v-if="data.books.length" class="search-layout">
        <form
          v-if="data.books.length > 12"
          class="search-form"
          role="search"
          @submit.prevent
        >
          <label class="visually-hidden" for="author-filter">
            Filter books by title
          </label>
          <input
            id="author-filter"
            v-model="filter"
            class="input"
            type="search"
            placeholder="Filter by title"
            autocomplete="off"
          />
          <span class="status-note">{{ books.length }} shown</span>
        </form>

        <ul v-if="books.length" class="result-list">
          <li v-for="book in books" :key="book.id">
            <NuxtLink :to="`/book/${book.id}`" class="result-row">
              <span class="result-row__main">
                <span class="result-row__title">{{ book.title }}</span>
              </span>
              <AppIcon name="chevron-right" :size="18" />
            </NuxtLink>
          </li>
        </ul>

        <p v-else class="muted">No books match “{{ filter }}”.</p>
      </div>

      <p v-else class="muted">This author has no books listed.</p>
    </template>
  </div>
</template>
