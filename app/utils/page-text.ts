export interface TextSegment {
  node: Text
  nodeStart: number
  start: number
  text: string
}

export interface PageText {
  text: string
  segments: TextSegment[]
}

export interface TextChunk {
  text: string
  start: number
}

interface TextBoundary {
  node: Text
  offset: number
}

const SKIP_SELECTOR = 'script, style, noscript, rt, rp'

function firstTextAt(container: Node, offset: number): TextBoundary | null {
  if (container.nodeType === Node.TEXT_NODE) {
    return { node: container as Text, offset }
  }

  if (container.nodeType !== Node.ELEMENT_NODE) {
    return null
  }

  const element = container as Element
  let child = element.childNodes[offset] ?? null

  while (child) {
    if (child.nodeType === Node.TEXT_NODE) {
      return { node: child as Text, offset: 0 }
    }

    if (child.nodeType === Node.ELEMENT_NODE) {
      const walker = element.ownerDocument!.createTreeWalker(
        child,
        NodeFilter.SHOW_TEXT,
      )
      const text = walker.nextNode() as Text | null
      if (text) {
        return { node: text, offset: 0 }
      }
    }

    child = child.nextSibling
  }

  return null
}

function lastTextBefore(container: Node, offset: number): TextBoundary | null {
  if (container.nodeType === Node.TEXT_NODE) {
    return { node: container as Text, offset }
  }

  if (container.nodeType !== Node.ELEMENT_NODE) {
    return null
  }

  const element = container as Element
  let child = offset > 0 ? (element.childNodes[offset - 1] ?? null) : null

  while (child) {
    if (child.nodeType === Node.TEXT_NODE) {
      return { node: child as Text, offset: child.data.length }
    }

    if (child.nodeType === Node.ELEMENT_NODE) {
      const walker = element.ownerDocument!.createTreeWalker(
        child,
        NodeFilter.SHOW_TEXT,
      )
      let last: Text | null = null
      let node = walker.nextNode() as Text | null
      while (node) {
        last = node
        node = walker.nextNode() as Text | null
      }
      if (last) {
        return { node: last, offset: last.data.length }
      }
    }

    child = child.previousSibling
  }

  return null
}

export function collectPageText(root: Node, range: Range): PageText {
  const doc = range.startContainer.ownerDocument
  if (!doc) {
    return { text: '', segments: [] }
  }

  const start = firstTextAt(range.startContainer, range.startOffset)
  const end = lastTextBefore(range.endContainer, range.endOffset)

  if (!start || !end) {
    return { text: '', segments: [] }
  }

  const segments: TextSegment[] = []
  let cursor = 0

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (parent?.closest(SKIP_SELECTOR)) {
        return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })

  let node = walker.nextNode() as Text | null
  while (node) {
    const length = node.data.length
    if (length > 0 && range.intersectsNode(node)) {
      let from = node === start.node ? start.offset : 0
      let to = node === end.node ? end.offset : length

      if (node === start.node && node === end.node) {
        from = start.offset
        to = end.offset
      }

      from = Math.max(0, Math.min(length, from))
      to = Math.max(0, Math.min(length, to))

      if (to > from) {
        const text = node.data.slice(from, to)
        segments.push({
          node,
          nodeStart: from,
          start: cursor,
          text,
        })
        cursor += text.length
      }
    }

    node = walker.nextNode() as Text | null
  }

  return {
    text: segments.map((segment) => segment.text).join(''),
    segments,
  }
}

function pushChunk(chunks: TextChunk[], text: string, start: number, end: number) {
  let from = start
  let to = end

  while (from < to && /\s/.test(text[from])) {
    from += 1
  }
  while (to > from && /\s/.test(text[to - 1])) {
    to -= 1
  }

  const value = text.slice(from, to)
  if (value && /[\p{L}\p{N}]/u.test(value)) {
    chunks.push({ text: value, start: from })
  }
}

export function chunkPageText(text: string, maxLength = 280): TextChunk[] {
  const chunks: TextChunk[] = []
  if (!text.trim()) {
    return chunks
  }

  const pieces: Array<{ start: number; end: number }> = []
  const sentencePattern = /[^.!?…\n]+(?:[.!?…]+[»"”']*)?/gu

  for (const match of text.matchAll(sentencePattern)) {
    const raw = match[0]
    if (!raw.trim()) {
      continue
    }
    const start = match.index ?? 0
    pieces.push({ start, end: start + raw.length })
  }

  let current: { start: number; end: number } | null = null

  for (const piece of pieces) {
    if (!current) {
      current = { ...piece }
    } else if (piece.end - current.start <= maxLength) {
      current.end = piece.end
    } else {
      pushChunk(chunks, text, current.start, current.end)
      current = { ...piece }
    }

    while (current.end - current.start > maxLength) {
      const window = text.slice(current.start, current.start + maxLength)
      const lastSpace = window.search(/\s\S*$/)
      const cut =
        lastSpace > maxLength * 0.4 ? current.start + lastSpace : current.start + maxLength

      pushChunk(chunks, text, current.start, cut)
      current.start = cut
    }
  }

  if (current) {
    pushChunk(chunks, text, current.start, current.end)
  }

  return chunks
}

export function findWord(text: string, index: number): { start: number; end: number } {
  const position = Math.max(0, Math.min(text.length - 1, index))

  if (/\s/.test(text[position])) {
    const match = /[^\s]+/g
    match.lastIndex = position
    const next = match.exec(text)
    if (next) {
      return { start: next.index, end: next.index + next[0].length }
    }
  }

  let start = position
  let end = position

  while (start > 0 && !/\s/.test(text[start - 1])) {
    start -= 1
  }
  while (end < text.length && !/\s/.test(text[end])) {
    end += 1
  }

  if (end > start) {
    return { start, end }
  }

  return { start: position, end: Math.min(text.length, position + 1) }
}

export function segmentAt(segments: TextSegment[], offset: number): TextSegment | null {
  if (!segments.length) {
    return null
  }

  let low = 0
  let high = segments.length - 1

  while (low <= high) {
    const middle = (low + high) >> 1
    const segment = segments[middle]
    const end = segment.start + segment.text.length

    if (offset < segment.start) {
      high = middle - 1
    } else if (offset >= end) {
      low = middle + 1
    } else {
      return segment
    }
  }

  return null
}

export function rangeForOffsets(
  segments: TextSegment[],
  start: number,
  end: number,
): Range | null {
  const from = segmentAt(segments, start)
  const to = segmentAt(segments, Math.max(start, end - 1))
  if (!from || !to) {
    return null
  }

  const doc = from.node.ownerDocument
  if (!doc) {
    return null
  }

  const fromNode = from.node
  const fromOffset = Math.min(
    fromNode.data.length,
    from.nodeStart + Math.max(0, start - from.start),
  )
  const toNode = to.node
  const toOffset = Math.min(
    toNode.data.length,
    to.nodeStart + Math.max(0, end - to.start),
  )

  const range = doc.createRange()
  range.setStart(fromNode, fromOffset)
  range.setEnd(toNode, toOffset)
  return range
}
