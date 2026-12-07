import { load } from 'cheerio'
import type {
  AuthorInfo,
  BookAuthor,
  BookInfo,
  SearchAuthor,
  SearchBook,
} from '#shared/types'

const ORIGIN = process.env.FLIBUSTA_ORIGIN || 'http://flibusta.is'
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const CACHE_LIMIT = 160
const MAX_CONCURRENCY = 2
const REQUEST_GAP = 350

const DOWNLOAD_FORMATS = new Set(['epub', 'fb2', 'mobi', 'pdf'])

type CacheEntry = { expires: number; value: unknown }

const pageCache = new Map<string, CacheEntry>()
const imageCache = new Map<string, CacheEntry>()

let activeRequests = 0
let lastRequestAt = 0
const waiters: Array<() => void> = []

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function acquireSlot() {
  if (activeRequests < MAX_CONCURRENCY) {
    activeRequests += 1
    return
  }

  await new Promise<void>((resolve) => waiters.push(resolve))
  activeRequests += 1
}

function releaseSlot() {
  activeRequests = Math.max(0, activeRequests - 1)
  waiters.shift()?.()
}

async function politeGap() {
  const wait = Math.max(0, lastRequestAt + REQUEST_GAP - Date.now())
  if (wait > 0) {
    await delay(wait)
  }
  lastRequestAt = Date.now()
}

function readCache<T>(cache: Map<string, CacheEntry>, key: string): T | undefined {
  const entry = cache.get(key)
  if (!entry) {
    return undefined
  }

  if (entry.expires < Date.now()) {
    cache.delete(key)
    return undefined
  }

  cache.delete(key)
  cache.set(key, entry)
  return entry.value as T
}

function writeCache(
  cache: Map<string, CacheEntry>,
  key: string,
  value: unknown,
  ttl: number,
) {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) {
      cache.delete(oldest)
    }
  }

  cache.set(key, { expires: Date.now() + ttl, value })
}

async function cached<T>(
  key: string,
  ttl: number,
  loader: () => Promise<T>,
): Promise<T> {
  const hit = readCache<T>(pageCache, key)
  if (hit !== undefined) {
    return hit
  }

  const value = await loader()
  writeCache(pageCache, key, value, ttl)
  return value
}

function upstreamError(status: number, detail: string) {
  return createError({
    statusCode: 502,
    statusMessage: 'Flibusta is unavailable',
    data: { status, detail },
  })
}

async function request(
  path: string,
  timeout: number,
  accept: string,
  attempts = 3,
): Promise<Response> {
  const url = path.startsWith('http') ? path : `${ORIGIN}${path}`
  let lastError: unknown = null

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await acquireSlot()
    try {
      await politeGap()
      const response = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: accept,
          'Accept-Language': 'ru,en;q=0.8',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(timeout),
      })

      if (response.ok) {
        return response
      }

      lastError = upstreamError(response.status, url)

      if (response.status < 500 || attempt === attempts) {
        throw lastError
      }
    } catch (error) {
      lastError = error
      if (attempt === attempts) {
        break
      }
    } finally {
      releaseSlot()
    }

    await delay(700 * attempt)
  }

  if (lastError && typeof lastError === 'object' && 'statusCode' in lastError) {
    throw lastError
  }

  throw upstreamError(0, lastError instanceof Error ? lastError.message : 'network error')
}

async function fetchHtml(path: string, timeout = 20_000): Promise<string> {
  const response = await request(path, timeout, 'text/html,application/xhtml+xml')
  return response.text()
}

function absolute(path: string | undefined): string | null {
  if (!path) {
    return null
  }

  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path
  }

  return path.startsWith('/') ? `${ORIGIN}${path}` : `${ORIGIN}/${path}`
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function parseBookId(href: string | undefined): number | null {
  const match = href?.match(/^\/b\/(\d+)\/?$/)
  return match ? Number(match[1]) : null
}

function parseAuthorId(href: string | undefined): number | null {
  const match = href?.match(/^\/a\/(\d+)/)
  return match ? Number(match[1]) : null
}

function detectLanguage(...samples: string[]): string {
  const text = samples.join(' ')
  if (/[\u0400-\u04FF]/.test(text)) {
    return 'ru'
  }
  if (/[A-Za-z]/.test(text)) {
    return 'en'
  }
  return 'ru'
}

export async function searchBooks(query: string): Promise<SearchBook[]> {
  const q = query.trim().slice(0, 120)
  return cached(`search:books:${q}`, 5 * 60_000, async () => {
    const html = await fetchHtml(`/booksearch?ask=${encodeURIComponent(q)}&chb=on`)
    const $ = load(html)
    const books: SearchBook[] = []
    const seen = new Set<number>()

    $('#main ul li').each((_, item) => {
      const bookLink = $(item).find('a[href^="/b/"]').first()
      const id = parseBookId(bookLink.attr('href'))
      if (!id || seen.has(id)) {
        return
      }

      const title = cleanText(bookLink.text())
      if (!title) {
        return
      }

      const authors = $(item)
        .find('a[href^="/a/"]')
        .toArray()
        .map((node) => cleanText($(node).text()))
        .filter(Boolean)

      seen.add(id)
      books.push({
        id,
        title,
        author: [...new Set(authors)].join(', '),
      })
    })

    return books
  })
}

export async function searchAuthors(query: string): Promise<SearchAuthor[]> {
  const q = query.trim().slice(0, 120)
  return cached(`search:authors:${q}`, 5 * 60_000, async () => {
    const html = await fetchHtml(`/booksearch?ask=${encodeURIComponent(q)}&cha=on`)
    const $ = load(html)
    const authors: SearchAuthor[] = []
    const seen = new Set<number>()

    $('#main ul li').each((_, item) => {
      const link = $(item).find('a[href^="/a/"]').first()
      const id = parseAuthorId(link.attr('href'))
      if (!id || seen.has(id)) {
        return
      }

      const name = cleanText(link.text())
      if (!name) {
        return
      }

      const countMatch = cleanText($(item).text()).match(/(\d+)\s*книг/i)
      seen.add(id)
      authors.push({
        id,
        name,
        bookCount: countMatch ? Number(countMatch[1]) : 0,
      })
    })

    return authors
  })
}

function parseFormats(html: string, id: number): string[] {
  const formats = new Set<string>()
  const pattern = new RegExp(`href="/b/${id}/([a-z0-9]+)"`, 'g')
  for (const match of html.matchAll(pattern)) {
    if (DOWNLOAD_FORMATS.has(match[1])) {
      formats.add(match[1])
    }
  }

  return [...formats]
}

export function getBookInfoRaw(id: number) {
  return cached<{ html: string; info: BookInfo }>(
    `book:${id}`,
    15 * 60_000,
    async () => {
      const html = await fetchHtml(`/b/${id}`)
      const $ = load(html)

      const rawTitle = cleanText($('#main .title').first().text())
      const title =
        rawTitle.replace(/\s*\((?:fb2|epub|mobi|pdf)\)\s*$/i, '').trim() || `Book ${id}`

      const authors: BookAuthor[] = []
      const seenAuthors = new Set<number>()
      $('#main a[href^="/a/"]').each((_, node) => {
        const authorId = parseAuthorId($(node).attr('href'))
        const name = cleanText($(node).text())
        if (authorId && name && !seenAuthors.has(authorId)) {
          seenAuthors.add(authorId)
          authors.push({ id: authorId, name })
        }
      })

      const genres = [
        ...new Set(
          $('#main a[href^="/g/"]')
            .toArray()
            .map((node) => cleanText($(node).text()))
            .filter(Boolean),
        ),
      ]

      let annotation = ''
      $('#main h2').each((_, heading) => {
        if (cleanText($(heading).text()) === 'Аннотация') {
          annotation = cleanText($(heading).next('p').text())
        }
      })

      if (!annotation) {
        annotation = cleanText($('#main h2 + p').first().text())
      }

      const coverPath =
        $('#main img[src*="/cover"]').first().attr('src') ||
        $('#main img[src*="cover"]').first().attr('src')

      const formats = parseFormats(html, id)
      const info: BookInfo = {
        id,
        title,
        author: authors.map((author) => author.name).join(', '),
        authors,
        genres,
        annotation,
        cover: absolute(coverPath),
        formats,
        hasEpub: formats.includes('epub'),
        language: detectLanguage(title, annotation),
      }

      return { html, info }
    },
  )
}

export async function getBookInfo(id: number): Promise<BookInfo> {
  const { info } = await getBookInfoRaw(id)
  return info
}

export async function getAuthorInfo(id: number): Promise<AuthorInfo> {
  return cached(`author:${id}`, 10 * 60_000, async () => {
    const html = await fetchHtml(`/a/${id}`)
    const $ = load(html)
    const name =
      cleanText($('#main .title').first().text()).replace(/\s*\|.*$/, '') ||
      `Author ${id}`

    const books: SearchBook[] = []
    const seen = new Set<number>()

    $('#main a[href^="/b/"]').each((_, node) => {
      const bookId = parseBookId($(node).attr('href'))
      const title = cleanText($(node).text())
      if (!bookId || !title || seen.has(bookId)) {
        return
      }

      seen.add(bookId)
      books.push({ id: bookId, title, author: name })
    })

    return { id, name, books }
  })
}

function sanitizeFilename(name: string, fallback: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)

  return cleaned || fallback
}

function filenameFromDisposition(
  disposition: string | null,
  fallback: string,
): string {
  if (!disposition) {
    return fallback
  }

  const utf8 = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1])
    } catch {
      return fallback
    }
  }

  const plain = disposition.match(/filename="?([^";]+)"?/i)
  return plain ? plain[1] : fallback
}

export async function downloadBook(
  id: number,
  format: string,
  title: string,
): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
  if (!DOWNLOAD_FORMATS.has(format)) {
    throw createError({ statusCode: 400, statusMessage: 'Unsupported format' })
  }

  const response = await request(
    `/b/${id}/${format}`,
    60_000,
    'application/octet-stream,*/*',
    2,
  )
  const buffer = Buffer.from(await response.arrayBuffer())

  if (!buffer.length) {
    throw upstreamError(502, 'empty file')
  }

  const extension = format === 'mobi' ? 'mobi' : format
  const fallback = `${sanitizeFilename(title, `book-${id}`)}.${extension}`
  const filename = sanitizeFilename(
    filenameFromDisposition(response.headers.get('content-disposition'), fallback),
    fallback,
  )
  const contentType =
    format === 'epub'
      ? 'application/epub+zip'
      : format === 'pdf'
        ? 'application/pdf'
        : 'application/octet-stream'

  return { buffer, contentType, filename }
}

export async function getCover(id: number): Promise<{ buffer: Buffer; contentType: string }> {
  const cacheKey = `cover:${id}`
  const hit = readCache<{ buffer: Buffer; contentType: string }>(imageCache, cacheKey)
  if (hit) {
    return hit
  }

  const { info } = await getBookInfoRaw(id)
  if (!info.cover) {
    throw createError({ statusCode: 404, statusMessage: 'Cover not found' })
  }

  const response = await request(info.cover, 20_000, 'image/avif,image/webp,image/*,*/*', 2)
  const contentType = response.headers.get('content-type') || 'image/jpeg'

  if (!contentType.startsWith('image/')) {
    throw createError({ statusCode: 404, statusMessage: 'Cover not found' })
  }

  const buffer = Buffer.from(await response.arrayBuffer())
  if (!buffer.length) {
    throw createError({ statusCode: 404, statusMessage: 'Cover not found' })
  }

  const value = { buffer, contentType }
  writeCache(imageCache, cacheKey, value, 24 * 60 * 60_000)
  return value
}
