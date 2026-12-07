import type { BookInfo } from '#shared/types'

export default defineEventHandler(async (event): Promise<BookInfo> => {
  const id = String(getRouterParam(event, 'id') || '')

  if (!/^\d{1,9}$/.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid book id' })
  }

  setHeader(event, 'Cache-Control', 'public, max-age=300')
  return getBookInfo(Number(id))
})
