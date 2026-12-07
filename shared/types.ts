export interface SearchBook {
  id: number
  title: string
  author: string
}

export interface SearchAuthor {
  id: number
  name: string
  bookCount: number
}

export interface SearchResponse {
  query: string
  type: 'books' | 'authors'
  total: number
  books: SearchBook[]
  authors: SearchAuthor[]
}

export interface BookAuthor {
  id: number
  name: string
}

export interface BookInfo {
  id: number
  title: string
  author: string
  authors: BookAuthor[]
  genres: string[]
  annotation: string
  cover: string | null
  formats: string[]
  hasEpub: boolean
  language: string
}

export interface AuthorInfo {
  id: number
  name: string
  books: SearchBook[]
}
