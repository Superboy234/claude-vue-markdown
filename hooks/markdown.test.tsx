import { describe, expect, test } from 'claude-code/testing'

import { columnWidths, hasDefinitions, needsNative, parse, parseInline, parseReply, plainText, splitRow } from './markdown'

const F = '```'

const SAMPLE = [
  '# Vue Markdown 實機渲染測試 (H1)',
  '',
  '這是一段**粗體**與 `seeds.codeForeground` 的正文。',
  '',
  '## 二級標題 (H2)',
  '',
  '### 三級標題 (H3)',
  '',
  '> 單層引用，內含 `rgba(66, 185, 131, 0.1)`。',
  '>',
  '> > 第二層巢狀引用。',
  '',
  '#### 四級標題 (H4)',
  '',
  F + 'typescript',
  '# not a heading',
  'const a = "| b |"',
  '',
  'const c = 1',
  F,
  '',
  '##### 五級標題 (H5)',
  '',
  '| 語意項目 | Light 色值 | 說明 |',
  '| :--- | :---: | ---: |',
  '| 超連結（`seeds.link`） | `#42b983` | 對白底 `2.47:1` |',
  '| App 介面 | 原生預設 | 完整保留 |',
  '',
  '###### 六級標題 (H6)',
  '',
  '- 無序清單第一層，含 `inline code`',
  '  1. 巢狀有序一',
  '  2. 巢狀有序二：',
  '     - 第三層 A',
  '- 任務清單測試：',
  '  - [x] 建立 `vue-markdown-light.json`',
  '  - [ ] 確認觀感',
  '',
  '行內公式 $CR = \\frac{L_1}{L_2}$，區塊公式如下：',
  '',
  '$$',
  'CR \\ge 3.0',
  '$$',
  '',
  F + 'mermaid',
  'flowchart LR',
  '    A --> B',
  F,
].join('\n')

const SITE = {
  plugin: 'vue-markdown',
  component: 'AssistantMessage',
  requestId: 'm1',
} as const

const kinds = (text: string) => parse(text).map(block => block.kind)

describe('blocks', () => {
  test('the sample splits into its blocks, in order', () => {
    expect(kinds(SAMPLE)).toEqual([
      'heading', 'paragraph', 'heading', 'heading', 'quote', 'heading', 'code',
      'heading', 'table', 'heading', 'list', 'raw', 'raw',
    ])
  })

  test('code keeps its blank lines and its look-alikes', () => {
    expect(parse(SAMPLE).find(block => block.kind === 'code')).toEqual({
      kind: 'code',
      language: 'typescript',
      source: '# not a heading\nconst a = "| b |"\n\nconst c = 1',
    })
  })

  test('a quote nests', () => {
    const quote = parse(SAMPLE).find(block => block.kind === 'quote')

    expect(quote?.kind === 'quote' && quote.blocks.map(block => block.kind)).toEqual(['paragraph', 'quote'])
  })

  test('tasks and ordered items nest under plain ones', () => {
    const list = parse(SAMPLE).find(block => block.kind === 'list')

    if (list?.kind !== 'list') {
      throw new Error('no list')
    }
    expect(list.items.map(item => item.isDone)).toEqual([undefined, undefined])
    expect(list.items[0]?.children).toEqual([
      {
        kind: 'list',
        items: [
          { marker: '1.', text: '巢狀有序一', children: [] },
          {
            marker: '2.',
            text: '巢狀有序二：',
            children: [{ kind: 'list', items: [{ marker: '-', text: '第三層 A', children: [] }] }],
          },
        ],
      },
    ])
    const tasks = list.items[1]?.children[0]
    expect(tasks?.kind === 'list' && tasks.items.map(item => item.isDone)).toEqual([true, false])
  })

  test('what the app must draw stays raw, word for word', () => {
    for (const text of [
      `${F}ts\nconst open = 1`,
      `${F}mermaid\ngraph TD\n\n# x\n${F}`,
      '$$\n# x\n$$',
      '# $a^2$',
      '> [!NOTE]\n> hi',
      '<details>\n# x\n</details>',
      'Title\n===',
      'Title\nmore\n---',
      '---',
      '    indented code',
      'sum $a^2$ here',
    ]) {
      expect(parse(text)).toEqual([{ kind: 'raw', text: text.trimEnd() }])
    }
  })

  test('a paragraph keeps its lines and gives way to a table', () => {
    expect(parse('a | b  \nplain')).toEqual([{ kind: 'paragraph', text: 'a | b\nplain' }])
    expect(kinds('words\na | b\n- | -\n1 | 2')).toEqual(['paragraph', 'table'])
  })

  test('diagrams go to the app in one piece, and nothing around them is lost', () => {
    const chart = `${F}mermaid\nA --> B\n${F}`
    const one = parseReply(`# a\n\n${chart}\n\nend`)

    expect(one.native).toBe(chart)
    expect([one.before, one.after].map(part => part.map(block => block.kind))).toEqual([
      ['heading'],
      ['paragraph'],
    ])
    expect(parseReply(`# a\n${chart}\n## b\n${chart}\n# c`).native).toBe(`${chart}\n## b\n${chart}`)
    expect(parseReply(`- x\n\n  ${chart.replace(/\n/g, '\n  ')}`).native).toContain('A --> B')
    expect(parseReply(`# a\n${F}mermaid\nA -->`).native).toBe(`${F}mermaid\nA -->`)
    expect(parseReply(`\`${F}md\n${chart}\n\`${F}`).native).toBe(undefined)
  })

  test('a longer fence holds a shorter one', () => {
    expect(parse('````md\n```js\nx\n```\n````')).toEqual([
      { kind: 'code', language: 'md', source: '```js\nx\n```' },
    ])
  })

  test('a list ends where a heading or a paragraph starts', () => {
    expect(kinds('- [ ] a\n- [x] b\n\nafter')).toEqual(['list', 'paragraph'])
    expect(kinds('- [ ] a\n## h')).toEqual(['list', 'heading'])
  })

  test('a table pads short rows and wide tables stay raw', () => {
    expect(parse('|a|b|\n|-|-|\n|1|')).toEqual([
      { kind: 'table', align: ['left', 'left'], head: ['a', 'b'], rows: [['1', '']] },
    ])
    expect(kinds('|a|b|c|d|e|f|g|\n|-|-|-|-|-|-|-|')).toEqual(['raw'])
    expect(splitRow('| a \\| b | c |')).toEqual(['a | b', 'c'])
    expect(splitRow('| a | |')).toEqual(['a', ''])
  })

  test('definitions are seen outside code alone', () => {
    expect(hasDefinitions('[a]: https://x.dev')).toBe(true)
    expect(hasDefinitions('[^1]: note')).toBe(true)
    expect(hasDefinitions(`${F}\n[a]: x\n${F}`)).toBe(false)
  })
})

describe('inline', () => {
  test('marks nest and code is left alone', () => {
    expect(parseInline('a **b `**` *c*** ~~d~~')).toEqual([
      { kind: 'text', text: 'a ' },
      {
        kind: 'strong',
        children: [
          { kind: 'text', text: 'b ' },
          { kind: 'code', text: '**' },
          { kind: 'text', text: ' ' },
          { kind: 'em', children: [{ kind: 'text', text: 'c' }] },
        ],
      },
      { kind: 'text', text: ' ' },
      { kind: 'del', children: [{ kind: 'text', text: 'd' }] },
    ])
  })

  test('words that only look marked stay as written', () => {
    for (const text of ['snake_case_name', '2 * 3 * 4', 'a ** b', '`open', '[x] y', '5 < 6']) {
      expect(parseInline(text)).toEqual([{ kind: 'text', text }])
    }
    expect(plainText(parseInline('\\*a\\*'))).toBe('*a*')
  })

  test('links keep their address', () => {
    expect(parseInline('[a](https://x.dev/b_(c)) https://y.dev.')).toEqual([
      { kind: 'link', href: 'https://x.dev/b_(c)', children: [{ kind: 'text', text: 'a' }] },
      { kind: 'text', text: ' ' },
      { kind: 'link', href: 'https://y.dev', children: [{ kind: 'text', text: 'https://y.dev' }] },
      { kind: 'text', text: '.' },
    ])
  })

  test('math, HTML, pictures and file links are left to the app', () => {
    for (const text of ['$a_1$', '<kbd>x</kbd>', '![a](https://x.dev/a.png)', '[a](src/a.ts:3)']) {
      expect(needsNative(text)).toBe(true)
    }
    for (const text of ['`$a$`', '$5 and $6', '[a](https://x.dev)', 'a < b']) {
      expect(needsNative(text)).toBe(false)
    }
  })

  test('column widths add up to 100', () => {
    for (const rows of [[['a', 'b']], [['語意項目', 'x', 'y'], ['a'.repeat(90), 'b', 'c']]]) {
      expect(columnWidths(rows).reduce((sum, width) => sum + width, 0)).toBe(100)
    }
  })
})

describe('drawing', () => {
  test('the sample draws on desktop, and a copy takes the code', async ($, on) => {
    const native: string[] = []
    on('ui.render', { component: 'AssistantMessage' }, ($, e) => {
      const { Text } = $.ui.resolve(e)
      native.push(e.props.text)

      return <Text>engine</Text>
    })
    const copied: string[] = []
    on('ui.copy', (_, e) => {
      copied.push(e.text)
      return { value: { isCopied: true } }
    })
    const ui = await $.ui.mount({
      ...SITE,
      surface: 'desktop',
      props: { text: SAMPLE, isFirstOfReply: true },
    })

    expect(await ui.find({ type: 'Text', text: /實機渲染測試/ })).toBeDefined()
    // The app's own code block, with its frame and its button, is not in it.
    expect(await ui.find({ type: 'Code' })).toBe(undefined)
    expect((await ui.find({ type: 'Text', text: /^"\| b \|"$/ }))?.props.color).toBe('#83d197')
    expect(await ui.find({ type: 'Text', text: /^TypeScript$/ })).toBeDefined()
    // Four lines, the blank one counted.
    expect(await ui.find({ type: 'Text', text: /^4$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^5$/ })).toBe(undefined)
    const before = (await ui.findAll({ type: 'Svg' }))[1]?.props.source
    expect((await ui.find({ type: 'Text', text: /\u2611/ }))?.props.color).toBe('#42b983')
    expect(await ui.find({ type: 'Text', text: /\u2610/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^engine$/ })).toBeDefined()
    expect(native).toEqual([`${F}mermaid\nflowchart LR\n    A --> B\n${F}`])
    await ui.press({ key: 'copy-0' })
    expect(copied).toEqual(['# not a heading\nconst a = "| b |"\n\nconst c = 1'])
    expect(before).toBeDefined()
    expect((await ui.findAll({ type: 'Svg' }))[1]?.props.source).not.toBe(before)
    await ui.unmount()
  })

  test('plain replies, summaries and other surfaces go to the engine', async ($, on) => {
    on('ui.render', ($, e) => {
      const { Text } = $.ui.resolve(e)

      return <Text>engine</Text>
    })
    const plain = { text: 'just **words**', isFirstOfReply: true }
    const marked = { text: '# h', isFirstOfReply: true }

    for (const site of [
      { surface: 'desktop', props: plain },
      { surface: 'desktop', props: { ...marked, isSummary: true } },
      { surface: 'desktop', props: { ...marked, text: '# h\n\n[a]: https://x.dev' } },
      { surface: 'terminal', props: marked },
      { surface: 'mobile', props: marked },
    ] as const) {
      const ui = await $.ui.mount({ ...SITE, ...site })

      expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
      await ui.unmount()
    }
  })

  test('every prefix of the sample draws, as a stream shows it', async $ => {
    for (let end = 40; end < SAMPLE.length; end += 37) {
      const text = SAMPLE.slice(0, end)
      const ui = await $.ui.mount({
        ...SITE,
        surface: 'desktop',
        props: { text, isFirstOfReply: true },
      })

      expect(await ui.find({ type: 'Box' })).toBeDefined()
      await ui.unmount()
    }
  })
})
