import type { SearchResponse } from '#shared/types'

export default defineEventHandler(async (event): Promise<SearchResponse> => {
  const params = getQuery(event)
  const query =
    typeof params.q === 'string' ? params.q.trim().slice(0, 120) : ''
  const type = params.type === 'authors' ? 'authors' : 'books'

  if (!query) {
    return { query: '', type, total: 0, books: [], authors: [] }
  }

  if (type === 'authors') {
    const authors = await searchAuthors(query)
    return { query, type, total: authors.length, books: [], authors }
  }

  const books = await searchBooks(query)
  return { query, type, total: books.length, books, authors: [] }
})
