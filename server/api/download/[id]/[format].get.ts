const ALLOWED_FORMATS = new Set(['epub', 'fb2', 'mobi', 'pdf'])

export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') || '')
  const format = String(getRouterParam(event, 'format') || '').toLowerCase()

  if (!/^\d{1,9}$/.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid book id' })
  }

  if (!ALLOWED_FORMATS.has(format)) {
    throw createError({ statusCode: 400, statusMessage: 'Unsupported format' })
  }

  const file = await downloadBook(Number(id), format, `book-${id}`)
  setHeader(event, 'Content-Type', file.contentType)
  setHeader(event, 'Content-Length', file.buffer.length)
  setHeader(
    event,
    'Content-Disposition',
    `attachment; filename="${encodeURIComponent(file.filename)}"`,
  )
  setHeader(event, 'Cache-Control', 'no-store')

  return file.buffer
})
