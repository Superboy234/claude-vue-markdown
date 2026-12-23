import type { Elements, Register, RenderElement } from 'claude-code'

import { expandTabs, highlight } from './highlight'
import type { Kind } from './highlight'
import { columnWidths, hasDefinitions, hasTask, needsNative, parseInline, parseReply } from './markdown'
import type { Align, Block, Inline, Item } from './markdown'

type Ui = Elements['desktop']
type Copy = (key: string, source: string) => Promise<void>
/** One drawing: its elements, what a copy does, and a count that keys its code blocks. */
type Pen = { ui: Ui; copy: Copy; isCopied: (key: string) => boolean; codes: number }

// Vue's colors, tuned for a dark page: a hook isn't told the mode, so one set
// serves both. On a light page the orange was #e96900. Plain words keep the
// app's own color.
const GREEN = '#42b983'
const ORANGE = '#ff8f40'
const LINE = 'rgba(128, 128, 128, 0.5)'
const TINT = 'rgba(66, 185, 131, 0.10)'
const STRIPE = 'rgba(128, 128, 128, 0.12)'

// Code blocks have a dark ground of their own, so their colors are fixed too.
// The grays are the app's own dark ones, so a block sits in with the page.
const CODE_GROUND = '#202020'
const CODE_BAR = '#2a2a2a'
const CODE_LINE = '#383838'
const CODE_LINE_HOVER = '#515151'
const CODE_LABEL = '#ededed'
const CODE_NUMBER = '#8c8c8c'
const CODE_COLORS: Record<Kind, string> = {
  plain: '#ededed',
  comment: '#a0a0a0',
  string: '#83d197',
  number: '#f1a275',
  keyword: '#9cbcff',
  type: '#e5c890',
  call: '#b897f4',
  added: '#7fdcbb',
  removed: '#ff9a92',
}

/** How a block's language is written over it; any other goes as the fence has it. */
const LANGUAGES = new Map<string, string>()

for (const [name, ids] of [
  ['純文字', ' text txt plain plaintext'],
  ['TypeScript', 'typescript ts mts cts'],
  ['TSX', 'tsx'],
  ['JavaScript', 'javascript js mjs cjs'],
  ['JSX', 'jsx'],
  ['Python', 'python py'],
  ['JSON', 'json jsonc json5'],
  ['CSS', 'css'],
  ['SCSS', 'scss'],
  ['Bash', 'bash'],
  ['Shell', 'sh shell zsh console'],
  ['PowerShell', 'powershell ps1 pwsh'],
  ['HTML', 'html'],
  ['XML', 'xml'],
  ['SVG', 'svg'],
  ['Vue', 'vue'],
  ['YAML', 'yaml yml'],
  ['TOML', 'toml'],
  ['INI', 'ini'],
  ['SQL', 'sql'],
  ['C', 'c h'],
  ['C++', 'cpp c++ hpp'],
  ['C#', 'cs csharp'],
  ['Go', 'go golang'],
  ['Java', 'java'],
  ['Kotlin', 'kotlin kt'],
  ['PHP', 'php'],
  ['Rust', 'rust rs'],
  ['Swift', 'swift'],
  ['Markdown', 'markdown md'],
  ['Diff', 'diff patch'],
] as const) {
  for (const id of ids.split(' ')) {
    LANGUAGES.set(id, name)
  }
}

// Drawn, not typed: where a glyph such as \u29c9 sits differs by font.
const icon = (size: number, color: string, shape: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none" stroke="${color}" stroke-width="1.33" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`
// Reaches both sides of its square, so it starts on the line numbers' edge.
const CODE_ICON = icon(
  16,
  '#ededed',
  '<path d="M3.4 4.7L0.7 8L3.4 11.3M10 4.7L6 11.3M12.6 4.7L15.3 8L12.6 11.3"/>',
)
// The front sheet at the lower left, the back one running into its edges.
const COPY_ICON = icon(
  20,
  '#ededed',
  '<rect x="2.2" y="6.85" width="11" height="10.95" rx="2.5"/><path d="M6.3 6.85V4.7A2.5 2.5 0 0 1 8.8 2.2H15.3A2.5 2.5 0 0 1 17.8 4.7V11A2.5 2.5 0 0 1 15.3 13.5H13.2"/>',
)
const COPIED_ICON = icon(20, '#67cdaa', '<path d="M4 10.2L8.2 14.4L16 5.8"/>')
const COPIED_MS = 1400

/** The engine draws the first 100,000 characters of a tree. */
const MAX_TEXT = 90_000

const HEADINGS = {
  1: { size: 'title', weight: 'bold' },
  2: { size: 'heading', weight: 'bold' },
  3: { size: 'heading', weight: 'semibold' },
  4: { size: 'body', weight: 'bold' },
  5: { size: 'footnote', weight: 'bold' },
  6: { size: 'footnote', weight: 'medium' },
} as const

const SIDES = { left: 'flex-start', center: 'center', right: 'flex-end' } as const

// The trailing selector keeps both from drawing as emoji.
const CHECKED = '\u2611\ufe0e'
const UNCHECKED = '\u2610\ufe0e'

function inline(pen: Pen, nodes: readonly Inline[]): (string | RenderElement)[] {
  const { Text, Link } = pen.ui

  return nodes.map(node => {
    switch (node.kind) {
      case 'text':
        return node.text
      case 'code':
        return (
          <Text mono color={ORANGE}>
            {node.text}
          </Text>
        )
      case 'strong':
        return <Text weight="bold">{inline(pen, node.children)}</Text>
      case 'em':
        return <Text italic>{inline(pen, node.children)}</Text>
      case 'del':
        return <Text strikethrough>{inline(pen, node.children)}</Text>
      case 'link':
        return (
          <Link href={node.href}>
            <Text color={GREEN}>{inline(pen, node.children)}</Text>
          </Link>
        )
    }
  })
}

function heading(pen: Pen, level: number, text: string): RenderElement {
  const { Box, Text } = pen.ui
  const words = (
    <Text {...HEADINGS[level as keyof typeof HEADINGS]}>{inline(pen, parseInline(text))}</Text>
  )

  if (level <= 2) {
    return (
      <Box flexDirection="column" gap="xs" marginTop="sm">
        {words}
        <Box width="100%" height={level === 1 ? 0.15 : 0.07} backgroundColor={level === 1 ? GREEN : LINE} />
      </Box>
    )
  }

  if (level === 3) {
    return (
      <Box flexDirection="row" gap="sm" marginTop="xs">
        <Box width={0.4} flexShrink={0} backgroundColor={GREEN} />
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          {words}
        </Box>
      </Box>
    )
  }

  return <Box>{words}</Box>
}

function code(pen: Pen, language: string, source: string): RenderElement {
  const { Box, Text, Button, Svg } = pen.ui
  const key = String(pen.codes++)
  const rows = highlight(language, expandTabs(source))
  const lines = source.split('\n').length
  const digits = String(lines).length
  // Code too long to color comes as one run, which has no rows to number.
  const isNumbered = rows.length === lines
  // In a `mono` Box spacing counts in cells, a whole line down. Both columns
  // take the same, so each number stays level with its line.
  const column = { mono: true, flexDirection: 'column', gap: 0.25, paddingY: 0.5 } as const

  return (
    // A bordered Box pads itself, which would hold the header off its edge.
    <Box
      key={`code-${key}`}
      flexDirection="column"
      borderStyle="round"
      borderColor={CODE_LINE}
      hover={{ borderColor: CODE_LINE_HOVER }}
      backgroundColor={CODE_GROUND}
      padding={0}
      overflow="hidden"
    >
      <Box
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
        paddingLeft="md"
        paddingRight="xs"
        backgroundColor={CODE_BAR}
      >
        <Box flexDirection="row" alignItems="center" gap="sm">
          <Svg source={CODE_ICON} alt="" width={16} height={16} />
          <Text size="heading" weight="regular" color={CODE_LABEL}>
            {LANGUAGES.get(language.toLowerCase()) ?? language}
          </Text>
        </Box>
        <Button key={`copy-${key}`} plain label="複製程式碼" onPress={() => pen.copy(key, source)}>
          <Box alignItems="center" justifyContent="center" padding="xs">
            <Svg source={pen.isCopied(key) ? COPIED_ICON : COPY_ICON} alt="" width={20} height={20} />
          </Box>
        </Button>
      </Box>
      {/* The label's own step, set outside the `mono` Boxes, so all start on one edge. */}
      <Box flexDirection="row" paddingLeft="md">
        {isNumbered ? (
          <Box {...column} flexShrink={0} paddingRight={1}>
            {rows.map((_, index) => (
              <Text color={CODE_NUMBER}>{String(index + 1).padStart(digits)}</Text>
            ))}
          </Box>
        ) : null}
        <Box
          {...column}
          flexGrow={1}
          flexShrink={1}
          minWidth={0}
          paddingLeft={isNumbered ? 1 : 0}
          paddingRight={1.5}
          overflowX="scroll"
        >
          {rows.map(row => (
            <Text color={CODE_COLORS.plain}>
              {row.length === 0 || row[0]?.text === ''
                ? ' '
                : row.map(({ kind, text }) =>
                    kind === 'plain' ? text : <Text color={CODE_COLORS[kind]}>{text}</Text>,
                  )}
            </Text>
          ))}
        </Box>
      </Box>
    </Box>
  )
}

function quote(pen: Pen, blocks: readonly Block[]): RenderElement {
  const { Box } = pen.ui

  return (
    <Box flexDirection="row" backgroundColor={TINT}>
      <Box width={0.4} flexShrink={0} backgroundColor={GREEN} />
      <Box
        flexDirection="column"
        flexGrow={1}
        flexShrink={1}
        minWidth={0}
        gap="sm"
        paddingX="md"
        paddingY="sm"
      >
        {blocks.map(block => draw(pen, block))}
      </Box>
    </Box>
  )
}

function table(pen: Pen, align: readonly Align[], head: string[], rows: string[][]): RenderElement {
  const { Box, Text, Markdown } = pen.ui
  const widths = columnWidths([head, ...rows])
  const line = (cells: readonly string[], fill: string | undefined, isHead: boolean) => (
    <Box flexDirection="row" width="100%" {...(fill === undefined ? {} : { backgroundColor: fill })}>
      {cells.map((cell, column) => (
        <Box
          width={`${widths[column]}%`}
          flexShrink={1}
          minWidth={0}
          paddingX="sm"
          paddingY="xs"
          justifyContent={SIDES[align[column] ?? 'left']}
        >
          {needsNative(cell) ? (
            <Markdown text={cell} />
          ) : (
            <Text {...(isHead ? { weight: 'semibold' as const } : {})}>
              {inline(pen, parseInline(cell))}
            </Text>
          )}
        </Box>
      ))}
    </Box>
  )

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={LINE} padding={0} overflow="hidden">
      {line(head, TINT, true)}
      <Box width="100%" height={0.1} flexShrink={0} backgroundColor={GREEN} />
      {rows.map((row, index) => line(row, index % 2 === 1 ? STRIPE : undefined, false))}
    </Box>
  )
}

function item(pen: Pen, { marker, isDone, text, children }: Item): RenderElement {
  const { Box, Text, Markdown } = pen.ui

  return (
    <Box flexDirection="row" gap="sm">
      <Box flexShrink={0}>
        {isDone === undefined ? (
          <Text>{/\d/.test(marker) ? marker : '•'}</Text>
        ) : (
          <Text weight="bold" color={isDone ? GREEN : 'text'}>
            {isDone ? CHECKED : UNCHECKED}
          </Text>
        )}
      </Box>
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} gap="xs">
        {text === '' ? null : needsNative(text) ? (
          <Markdown text={text} />
        ) : (
          <Text>{inline(pen, parseInline(text))}</Text>
        )}
        {children.map(block => draw(pen, block))}
      </Box>
    </Box>
  )
}

function draw(pen: Pen, block: Block): RenderElement {
  const { Box, Text, Markdown } = pen.ui

  switch (block.kind) {
    case 'raw':
      return <Markdown text={block.text} />
    case 'paragraph':
      return <Text>{inline(pen, parseInline(block.text))}</Text>
    case 'heading':
      return heading(pen, block.level, block.text)
    case 'code':
      return code(pen, block.language, block.source)
    case 'quote':
      return quote(pen, block.blocks)
    case 'table':
      return table(pen, block.align, block.head, block.rows)
    case 'list':
      return (
        <Box flexDirection="column" gap="xs">
          {block.items.map(each => item(pen, each))}
        </Box>
      )
  }
}

/** One of the five this mod restyles; the rest is redrawn only beside one. */
function isStyled(block: Block): boolean {
  switch (block.kind) {
    case 'raw':
    case 'paragraph':
      return false
    case 'list':
      return hasTask(block.items) || block.items.some(each => each.children.some(isStyled))
    default:
      return true
  }
}

export const register: Register = on => {
  /** The code blocks whose check mark still shows, each with its last press. */
  const copied = new Map<string, number>()
  let presses = 0

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const { text, isSummary } = e.props

    if (
      e.surface !== 'desktop' ||
      isSummary === true ||
      text.length > MAX_TEXT ||
      hasDefinitions(text)
    ) {
      return next(e)
    }
    const { before, native, after } = parseReply(text)

    // Nothing of ours in it: the app draws the reply as it always does.
    if (![...before, ...after].some(isStyled)) {
      return next(e)
    }
    const ui = $.ui.resolve(e)
    const { Box } = ui
    const place = (key: string) => `${e.requestId}/${key}`
    const copy: Copy = async (key, source) => {
      const { isCopied } = await $.ui.copy({ text: source, surface: 'desktop' })

      if (!isCopied) {
        $.ui.toast('複製失敗')
        return
      }
      const press = ++presses

      copied.set(place(key), press)
      $.ui.invalidate('ui.render')
      $.clock.after(COPIED_MS, () => {
        // A later press on the same button keeps its own time.
        if (copied.get(place(key)) === press) {
          copied.delete(place(key))
          $.ui.invalidate('ui.render')
        }
      })
    }
    const pen: Pen = { ui, copy, isCopied: key => copied.has(place(key)), codes: 0 }

    const drawn = native === undefined ? null : await next({ ...e, props: { ...e.props, text: native } })

    return (
      <Box flexDirection="column" gap="md">
        {before.map(block => draw(pen, block))}
        {drawn}
        {after.map(block => draw(pen, block))}
      </Box>
    )
  })
}
