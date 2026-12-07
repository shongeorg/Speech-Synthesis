import type { AuthorInfo } from '#shared/types'

export default defineEventHandler(async (event): Promise<AuthorInfo> => {
  const id = String(getRouterParam(event, 'id') || '')

  if (!/^\d{1,9}$/.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid author id' })
  }

  setHeader(event, 'Cache-Control', 'public, max-age=300')
  return getAuthorInfo(Number(id))
})
