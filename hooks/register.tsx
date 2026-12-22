import type { Elements, Register, RenderElement } from 'claude-code'

import { columnWidths, hasDefinitions, hasTask, needsNative, parseInline, parseReply } from './markdown'
import type { Align, Block, Inline, Item } from './markdown'

type Ui = Elements['desktop']
type Copy = (source: string) => Promise<void>
/** One drawing: its elements, what a copy does, and a count that keys its buttons. */
type Pen = { ui: Ui; copy: Copy; buttons: number }

// Vue's colors, tuned for a dark page: a hook isn't told the mode, so one set
// serves both. On a light page the orange was #e96900. Plain words keep the
// app's own color.
const GREEN = '#42b983'
const ORANGE = '#ff8f40'
const LINE = 'rgba(128, 128, 128, 0.5)'
const TINT = 'rgba(66, 185, 131, 0.10)'
const STRIPE = 'rgba(128, 128, 128, 0.12)'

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
  const { Box, Text, Button, Code } = pen.ui

  return (
    // A bordered Box pads itself, which would hold the tint off its edge.
    <Box flexDirection="column" borderStyle="round" borderColor={LINE} padding={0} overflow="hidden">
      <Box
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
        paddingX="sm"
        paddingY="xs"
        backgroundColor={TINT}
      >
        <Text mono size="footnote" weight="semibold" color={GREEN}>
          {language === '' ? 'text' : language}
        </Text>
        <Button key={`copy-${pen.buttons++}`} plain onPress={() => pen.copy(source)}>
          複製
        </Button>
      </Box>
      <Box paddingX="sm" paddingY="sm">
        <Code source={source} {...(language === '' ? {} : { language })} />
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
    const copy: Copy = async source => {
      const { isCopied } = await $.ui.copy({ text: source, surface: 'desktop' })

      $.ui.toast(isCopied ? '已複製程式碼' : '複製失敗')
    }
    const pen: Pen = { ui, copy, buttons: 0 }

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
