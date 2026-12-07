export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') || '')

  if (!/^\d{1,9}$/.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid book id' })
  }

  const cover = await getCover(Number(id))
  setHeader(event, 'Content-Type', cover.contentType)
  setHeader(event, 'Cache-Control', 'public, max-age=86400, immutable')
  return cover.buffer
})
