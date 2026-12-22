// Splits a reply into the blocks this mod redraws. Everything else is kept,
// word for word, as `raw` and goes back to the app's own Markdown renderer.

export type Align = 'left' | 'center' | 'right'

export type Item = {
  marker: string
  /** Absent on an item that is no task. */
  isDone?: boolean
  text: string
  children: Block[]
}

export type Block =
  | { kind: 'raw'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'code'; language: string; source: string }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'table'; align: Align[]; head: string[]; rows: string[][] }
  | { kind: 'list'; items: Item[] }

const FENCE = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/
const QUOTE = /^ {0,3}> ?/
const ITEM = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/
const HTML = /^ {0,3}<[a-zA-Z/!?]/
const TASK = /^\[([ xX])\](?: +|$)/
const DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
/** Fences the app draws as something other than code. */
const DRAWN_FENCES = new Set(['mermaid', 'math', 'latex', 'katex', 'svg'])
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/
/** A diagram, also one in a quote or a list. */
const DIAGRAM = /^[\s>*+\-\d.)]*(?:`{3,}|~{3,})[ \t]*mermaid\b/im
const MAX_COLUMNS = 6
const MAX_DEPTH = 8

const isBlank = (line: string) => line.trim() === ''
const indentOf = (line: string) => line.length - line.trimStart().length

function isItem(line: string): boolean {
  return ITEM.test(line) && !RULE.test(line)
}

function startsBlock(line: string): boolean {
  return (
    isBlank(line) ||
    FENCE.test(line) ||
    HEADING.test(line) ||
    QUOTE.test(line) ||
    RULE.test(line) ||
    HTML.test(line) ||
    isItem(line) ||
    line.trimStart().startsWith('$$')
  )
}

/** A link definition or footnote is shared by the whole reply, so it can't be split. */
export function hasDefinitions(text: string): boolean {
  let fence = ''

  for (const line of text.split('\n')) {
    const mark = FENCE.exec(line)?.[2]

    if (fence !== '') {
      if (mark?.startsWith(fence) && line.trim() === mark) {
        fence = ''
      }
    } else if (mark !== undefined) {
      fence = mark
    } else if (/^ {0,3}\[[^\]]+\]:/.test(line)) {
      return true
    }
  }

  return false
}

/** The line after the fence that opens at `start`, or -1 while it is open. */
function fenceEnd(lines: readonly string[], start: number, mark: string): number {
  for (let i = start + 1; i < lines.length; i++) {
    const line = (lines[i] ?? '').trim()

    if (line.startsWith(mark) && line === (mark[0] ?? '').repeat(line.length)) {
      return i + 1
    }
  }

  return -1
}

export function splitRow(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  const row = line.trim().replace(/^\|/, '')

  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\' && row[i + 1] === '|') {
      cell += '|'
      i++
    } else if (row[i] === '|') {
      cells.push(cell.trim())
      cell = ''
    } else {
      cell += row[i]
    }
  }

  if (cell.trim() !== '') {
    cells.push(cell.trim())
  }

  return cells
}

function alignOf(cell: string): Align {
  if (!cell.endsWith(':')) {
    return 'left'
  }

  return cell.startsWith(':') ? 'center' : 'right'
}

/** The line after the list that starts at `start`. */
function listEnd(lines: readonly string[], start: number): number {
  let i = start + 1

  for (; i < lines.length; i++) {
    const line = lines[i] ?? ''

    if (isBlank(line)) {
      let after = i + 1

      while (after < lines.length && isBlank(lines[after] ?? '')) {
        after++
      }
      const next = lines[after]

      if (next === undefined || (indentOf(next) < 2 && !isItem(next))) {
        return i
      }
      i = after - 1
    } else if (indentOf(line) < 2 && !isItem(line) && startsBlock(line)) {
      return i
    }
  }

  return i
}

function parseItems(lines: readonly string[], depth: number): Item[] {
  const items: { marker: string; content: number; lines: string[] }[] = []

  for (const line of lines) {
    const last = items.at(-1)
    const match = isItem(line) ? ITEM.exec(line) : null

    if (match !== null && (last === undefined || (match[1] ?? '').length < last.content)) {
      const [, indent = '', marker = '', space = '', rest = ''] = match
      // Five or more spaces open an indented code block inside the item.
      const gap = space.length > 4 || space === '' ? 1 : space.length

      items.push({
        marker,
        content: indent.length + marker.length + gap,
        lines: [' '.repeat(Math.max(0, space.length - gap)) + rest],
      })
    } else if (last !== undefined) {
      last.lines.push(line.slice(Math.min(indentOf(line), last.content)))
    }
  }

  return items.map(item => {
    const [first = '', ...rest] = item.lines
    const task = TASK.exec(first)
    const text = [task === null ? first : first.slice(task[0].length)]

    // An item that opens with a fence or a quote holds it as a child.
    if (task === null && startsBlock(first)) {
      return { marker: item.marker, text: '', children: parse(item.lines.join('\n'), depth + 1) }
    }

    while (rest.length > 0 && !startsBlock(rest[0] ?? '')) {
      text.push((rest.shift() ?? '').trim())
    }

    return {
      marker: item.marker,
      ...(task === null ? {} : { isDone: task[1] !== ' ' }),
      text: text.join('\n').trim(),
      children: parse(rest.join('\n'), depth + 1),
    }
  })
}

export const hasTask = (items: readonly Item[]): boolean =>
  items.some(
    item =>
      item.isDone !== undefined ||
      item.children.some(child => child.kind === 'list' && hasTask(child.items)),
  )

function linesOf(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n').map(line => {
    const lead = /^[ \t]*/.exec(line)?.[0] ?? ''

    return lead.includes('\t') ? lead.replace(/\t/g, '    ') + line.slice(lead.length) : line
  })
}

/** A block and the lines it came from. */
type Placed = { block: Block; start: number; end: number }

export function parse(text: string, depth = 0): Block[] {
  return place(linesOf(text), depth).map(placed => placed.block)
}

/**
 * A reply cut around its diagrams, which the app alone draws. It gives a reply
 * one place for its own drawing, so `native` runs from the first to the last.
 */
export function parseReply(text: string): { before: Block[]; native?: string; after: Block[] } {
  const lines = linesOf(text)
  const placed = place(lines, 0)
  const isDiagram = ({ block, start, end }: Placed) =>
    (block.kind === 'raw' || block.kind === 'quote' || block.kind === 'list') &&
    DIAGRAM.test(lines.slice(start, end).join('\n'))
  const first = placed.findIndex(isDiagram)
  const last = placed.findLastIndex(isDiagram)
  const blocks = (part: Placed[]) => part.map(each => each.block)

  if (first === -1) {
    return { before: blocks(placed), after: [] }
  }

  return {
    before: blocks(placed.slice(0, first)),
    native: lines.slice(placed[first]?.start, placed[last]?.end).join('\n').trim(),
    after: blocks(placed.slice(last + 1)),
  }
}

function place(lines: readonly string[], depth: number): Placed[] {
  const blocks: Placed[] = []
  let raw: string[] = []
  let i = 0

  const flush = () => {
    const kept = raw.join('\n').replace(/^(?: *\n)+/, '').trimEnd()

    if (kept !== '') {
      blocks.push({ block: { kind: 'raw', text: kept }, start: i - raw.length, end: i })
    }
    raw = []
  }
  const add = (block: Block, end: number) => {
    flush()
    blocks.push({ block, start: i, end })
    i = end
  }

  if (depth > MAX_DEPTH) {
    raw = [...lines]
    i = lines.length
    flush()

    return blocks
  }

  /** Hands the lines up to `end` to the app. */
  const keep = (end: number) => {
    raw.push(...lines.slice(i, end))
    i = end
  }
  /** The same, as a block of its own. */
  const keepAlone = (end: number) => {
    flush()
    keep(end)
    flush()
  }

  while (i < lines.length) {
    const line = lines[i] ?? ''
    const fence = FENCE.exec(line)

    if (fence !== null && !(fence[2]?.startsWith('`') && fence[3]?.includes('`'))) {
      const [, indent = '', mark = '', info = ''] = fence
      const end = fenceEnd(lines, i, mark)
      const language = (info.trim().split(/\s+/)[0] ?? '').toLowerCase()

      if (end === -1) {
        keepAlone(lines.length)
      } else if (DRAWN_FENCES.has(language) || end === i + 2) {
        keepAlone(end)
      } else {
        const source = lines
          .slice(i + 1, end - 1)
          .map(code => code.slice(Math.min(indentOf(code), indent.length)))
          .join('\n')

        add({ kind: 'code', language, source }, end)
      }
      continue
    }

    if (line.trimStart().startsWith('$$') && indentOf(line) < 4) {
      let end = i + 1

      if (!/\$\$.*\$\$/.test(line)) {
        while (end < lines.length && !(lines[end] ?? '').includes('$$')) {
          end++
        }
        end = Math.min(end + 1, lines.length)
      }
      keep(end)
      continue
    }

    if (HTML.test(line)) {
      let end = i + 1

      while (end < lines.length && !isBlank(lines[end] ?? '')) {
        end++
      }
      keep(end)
      continue
    }

    const heading = HEADING.exec(line)

    if (heading !== null && !needsNative(heading[2] ?? '')) {
      add({ kind: 'heading', level: (heading[1] ?? '#').length, text: heading[2] ?? '' }, i + 1)
      continue
    }

    if (QUOTE.test(line)) {
      let end = i + 1

      while (
        end < lines.length &&
        (QUOTE.test(lines[end] ?? '') || !startsBlock(lines[end] ?? ''))
      ) {
        end++
      }
      const inner = lines.slice(i, end).map(quoted => quoted.replace(QUOTE, ''))

      if (/^\[!\w+\]/.test(inner[0] ?? '')) {
        keep(end)
      } else {
        add({ kind: 'quote', blocks: parse(inner.join('\n'), depth + 1) }, end)
      }
      continue
    }

    if (isItem(line) && indentOf(line) < 4) {
      const end = listEnd(lines, i)

      add({ kind: 'list', items: parseItems(lines.slice(i, end), depth) }, end)
      continue
    }

    const delimiter = lines[i + 1] ?? ''

    if (line.includes('|') && indentOf(line) < 4 && DELIMITER.test(delimiter)) {
      const head = splitRow(line)
      const align = splitRow(delimiter).map(alignOf)
      let end = i + 2

      while (end < lines.length && !startsBlock(lines[end] ?? '')) {
        end++
      }

      if (head.length === align.length && head.length > 1 && head.length <= MAX_COLUMNS) {
        const rows = lines.slice(i + 2, end).map(row => {
          const cells = splitRow(row)

          return head.map((_, column) => cells[column] ?? '')
        })

        add({ kind: 'table', align, head, rows }, end)
      } else {
        keep(end)
      }
      continue
    }

    // Blank lines, rules and indented code.
    if (startsBlock(line) || indentOf(line) >= 4) {
      keep(i + 1)
      continue
    }
    let end = i + 1

    while (
      end < lines.length &&
      !startsBlock(lines[end] ?? '') &&
      !UNDERLINE.test(lines[end] ?? '') &&
      !((lines[end] ?? '').includes('|') && DELIMITER.test(lines[end + 1] ?? ''))
    ) {
      end++
    }
    const words = lines.slice(i, end).map(each => each.trim().replace(/\\$/, '')).join('\n')

    if (UNDERLINE.test(lines[end] ?? '')) {
      keep(end + 1)
    } else if (needsNative(words)) {
      keep(end)
    } else {
      add({ kind: 'paragraph', text: words }, end)
    }
  }
  flush()

  return blocks
}

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong' | 'em' | 'del'; children: Inline[] }
  | { kind: 'link'; href: string; children: Inline[] }

const WEB = /^https?:\/\//

/** Math, HTML, pictures and links to files are the app's to draw. */
export function needsNative(text: string): boolean {
  const words = text.replace(/(`+)[^`](?:[\s\S]*?[^`])?\1(?!`)/g, '')

  return (
    /\$(?!\s)[^$\n]*[^\s$]\$(?!\d)/.test(words) ||
    /\\\(|!\[|\[\^/.test(words) ||
    /<(?!https?:)[a-zA-Z/!]/.test(words) ||
    [...words.matchAll(/\]\(\s*([^)\s]*)/g)].some(link => !WEB.test(link[1] ?? ''))
  )
}

const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char)
const isSpace = (char: string | undefined) => char === undefined || /\s/.test(char)

function runAt(text: string, at: number): number {
  let end = at

  while (text[end] === text[at] && end < text.length) {
    end++
  }

  return end - at
}

function codeEnd(text: string, at: number, size: number): number {
  for (let i = at + size; i < text.length; i++) {
    if (text[i] === '`') {
      const run = runAt(text, i)

      if (run === size) {
        return i
      }
      i += run - 1
    }
  }

  return -1
}

function closerOf(text: string, from: number, char: string, size: number): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') {
      i++
    } else if (text[i] === '`') {
      const run = runAt(text, i)
      const end = codeEnd(text, i, run)

      i = end === -1 ? i + run - 1 : end + run - 1
    } else if (text[i] === char) {
      const run = runAt(text, i)
      const fits = size === 1 ? run % 2 === 1 : run >= size
      // In a run that closes two marks, the inner one closes first.
      const at = size === 1 ? i : i + run - size

      if (
        fits &&
        i > from &&
        !isSpace(text[i - 1]) &&
        !(char === '_' && isWord(text[i + run]))
      ) {
        return at
      }
      i += run - 1
    }
  }

  return -1
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let plain = ''

  const push = (node: Inline) => {
    if (plain !== '') {
      out.push({ kind: 'text', text: plain })
      plain = ''
    }
    out.push(node)
  }

  for (let i = 0; i < text.length; ) {
    const char = text[i] ?? ''
    const rest = text.slice(i)

    if (char === '\\' && /[!-/:-@[-`{-~]/.test(text[i + 1] ?? '')) {
      plain += text[i + 1]
      i += 2
      continue
    }

    if (char === '`') {
      const run = runAt(text, i)
      const end = codeEnd(text, i, run)

      if (end !== -1) {
        const code = text.slice(i + run, end).replace(/\n/g, ' ')

        push({ kind: 'code', text: /^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code })
        i = end + run
      } else {
        plain += text.slice(i, i + run)
        i += run
      }
      continue
    }

    if (char === '*' || char === '_' || char === '~') {
      const run = runAt(text, i)
      const size = char === '~' ? 2 : run >= 2 ? 2 : 1
      const opens =
        run >= size && run <= 3 && !isSpace(text[i + run]) && !(char === '_' && isWord(text[i - 1]))
      const end = opens ? closerOf(text, i + size, char, size) : -1

      if (end !== -1) {
        push({
          kind: char === '~' ? 'del' : size === 2 ? 'strong' : 'em',
          children: parseInline(text.slice(i + size, end)),
        })
        i = end + size
      } else {
        plain += text.slice(i, i + run)
        i += run
      }
      continue
    }

    const link =
      char === '['
        ? /^\[((?:\\.|`[^`]*`|\[[^\]]*\]|[^\]\\])*)\]\(\s*((?:\([^()\s]*\)|[^()\s])+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/.exec(rest)
        : null

    if (link !== null) {
      push({ kind: 'link', href: link[2] ?? '', children: parseInline(link[1] ?? '') })
      i += link[0].length
      continue
    }

    const angled = char === '<' ? /^<(https?:\/\/[^\s<>]+)>/.exec(rest) : null

    if (angled !== null) {
      push({ kind: 'link', href: angled[1] ?? '', children: [{ kind: 'text', text: angled[1] ?? '' }] })
      i += angled[0].length
      continue
    }

    const bare =
      char === 'h' && !isWord(text[i - 1])
        ? /^https?:\/\/[\w\-.~:/?#@!$&'()*+,;=%]+/.exec(rest)?.[0].replace(/[.,;:!?'*)]+$/, '')
        : undefined

    if (bare !== undefined) {
      push({ kind: 'link', href: bare, children: [{ kind: 'text', text: bare }] })
      i += bare.length
      continue
    }

    plain += char
    i++
  }

  if (plain !== '') {
    out.push({ kind: 'text', text: plain })
  }

  return out
}

export function plainText(nodes: readonly Inline[]): string {
  return nodes.map(node => ('text' in node ? node.text : plainText(node.children))).join('')
}

/** Cells a text takes, a wide character counting two. */
export function widthOf(text: string): number {
  let width = 0

  for (const char of text) {
    width += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/.test(char) ? 2 : 1
  }

  return width
}

/** Whole percents that add up to 100, by what each column holds. */
export function columnWidths(rows: readonly (readonly string[])[]): number[] {
  const count = rows[0]?.length ?? 0
  const weights = Array.from({ length: count }, (_, column) =>
    Math.min(40, Math.max(8, ...rows.map(row => widthOf(plainText(parseInline(row[column] ?? '')))))),
  )
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const widths = weights.map(weight => Math.floor((weight * 100) / total))
  const widest = weights.indexOf(Math.max(...weights))

  return widths.map((width, column) =>
    column === widest ? width + 100 - widths.reduce((sum, each) => sum + each, 0) : width,
  )
}
