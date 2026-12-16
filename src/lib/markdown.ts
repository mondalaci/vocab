import DOMPurify from 'dompurify'
import { marked } from 'marked'

marked.setOptions({ gfm: true, breaks: true })

/**
 * The prompt bolds an English word with `**word**` and a Hungarian one with
 * `__word__`: both read as bold, but only the English one is a pronounce button,
 * because the voice mangles Hungarian. Turning the underscores into a marked
 * element before parsing is what keeps the two apart in the DOM. The pattern is
 * deliberately strict — a word, no line break, not glued to another word — so
 * anything it misses still renders as plain bold, which only costs that word its
 * button rather than leaking underscores onto the screen.
 */
const QUIET_BOLD = /(^|[^\p{L}\p{N}_])__([^_\n]+?)__(?=[^\p{L}\p{N}_]|$)/gu

function markQuietBold(source: string): string {
  return source.replace(
    QUIET_BOLD,
    (_match, lead: string, word: string) => `${lead}<strong class="quiet">${word}</strong>`,
  )
}

/** Model output is Markdown; sanitise it before it reaches the DOM. */
export function renderMarkdown(source: string): string {
  const html = marked.parse(markQuietBold(source), { async: false }) as string
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
}

/** Strip Markdown syntax, used for history previews and speech. */
export function plainText(source: string): string {
  return source
    .replace(/[*_`>#]/g, '')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}
