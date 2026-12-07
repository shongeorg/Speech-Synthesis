import Dexie, { type Table } from 'dexie'

export interface SavedBook {
  id: string
  flibustaId: number
  title: string
  author: string
  language: string
  format: string
  cover: Blob | null
  file: Blob
  size: number
  addedAt: number
}

export interface ReadingProgress {
  bookId: string
  cfi: string
  percent: number
  updatedAt: number
}

export interface StorageInfo {
  usage: number
  quota: number
  persisted: boolean
}

class LibraryDatabase extends Dexie {
  books!: Table<SavedBook, string>
  progress!: Table<ReadingProgress, string>

  constructor() {
    super('speech-library')
    this.version(1).stores({
      books: 'id, flibustaId, addedAt',
      progress: 'bookId, updatedAt',
    })
  }
}

let database: LibraryDatabase | null = null

function db(): LibraryDatabase {
  if (!database) {
    database = new LibraryDatabase()
  }
  return database
}

export function libraryBookId(flibustaId: number, format = 'epub'): string {
  return `${flibustaId}-${format}`
}

export function useLibrary() {
  async function listBooks(): Promise<SavedBook[]> {
    return db().books.orderBy('addedAt').reverse().toArray()
  }

  async function getBook(id: string): Promise<SavedBook | undefined> {
    return db().books.get(id)
  }

  async function getBookByFlibustaId(
    flibustaId: number,
    format = 'epub',
  ): Promise<SavedBook | undefined> {
    return db().books.get(libraryBookId(flibustaId, format))
  }

  async function saveBook(book: SavedBook): Promise<void> {
    try {
      await navigator.storage?.persist?.()
    } catch {
      // Persistence is a hint; storage still works without it.
    }
    await db().books.put(book)
  }

  async function removeBook(id: string): Promise<void> {
    await db().transaction('rw', db().books, db().progress, async () => {
      await db().books.delete(id)
      await db().progress.delete(id)
    })
  }

  async function getProgress(bookId: string): Promise<ReadingProgress | undefined> {
    return db().progress.get(bookId)
  }

  async function listProgress(): Promise<ReadingProgress[]> {
    return db().progress.toArray()
  }

  async function saveProgress(
    bookId: string,
    cfi: string,
    percent: number,
  ): Promise<void> {
    await db().progress.put({
      bookId,
      cfi,
      percent: Math.max(0, Math.min(100, percent)),
      updatedAt: Date.now(),
    })
  }

  async function storageInfo(): Promise<StorageInfo> {
    let usage = 0
    let quota = 0
    let persisted = false

    try {
      const estimate = await navigator.storage?.estimate?.()
      usage = estimate?.usage ?? 0
      quota = estimate?.quota ?? 0
      persisted = (await navigator.storage?.persisted?.()) ?? false
    } catch {
      // Storage API is best-effort.
    }

    return { usage, quota, persisted }
  }

  return {
    listBooks,
    getBook,
    getBookByFlibustaId,
    saveBook,
    removeBook,
    getProgress,
    listProgress,
    saveProgress,
    storageInfo,
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes) {
    return '0 MB'
  }

  const units = ['B', 'KB', 'MB', 'GB']
  const power = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  )
  const value = bytes / 1024 ** power
  return `${value >= 10 || power === 0 ? Math.round(value) : value.toFixed(1)} ${units[power]}`
}
