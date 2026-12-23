import { describe, expect, test } from 'claude-code/testing'

import { expandTabs, highlight } from './highlight'

const runs = (language: string, source: string) =>
  highlight(language, source)
    .flat()
    .filter(token => token.kind !== 'plain')
    .map(({ kind, text }) => [kind, text])

describe('highlight', () => {
  test('code is colored by its language', () => {
    expect(runs('ts', 'export const a: string = f("x", 2) // y')).toEqual([
      ['keyword', 'export'],
      ['keyword', 'const'],
      ['type', 'string'],
      ['call', 'f'],
      ['string', '"x"'],
      ['number', '2'],
      ['comment', '// y'],
    ])
    expect(runs('json', '{ "id": "a", "n": -1, "b": true }')).toEqual([
      ['call', '"id"'],
      ['string', '"a"'],
      ['call', '"n"'],
      ['number', '-1'],
      ['call', '"b"'],
      ['keyword', 'true'],
    ])
    expect(runs('py', 'def f(): # x')).toEqual([['keyword', 'def'], ['call', 'f'], ['comment', '# x']])
    expect(runs('css', '.a { color: #fff; }')).toEqual([['type', '.a'], ['call', 'color'], ['number', '#fff']])
    expect(runs('sh', 'if git push --force # x')).toEqual([['keyword', 'if'], ['number', '--force'], ['comment', '# x']])
    expect(runs('html', '<a href="x">if</a>')).toEqual([
      ['keyword', '<a'],
      ['call', 'href'],
      ['string', '"x"'],
      ['keyword', '>'],
      ['keyword', '</a>'],
    ])
    expect(runs('diff', '+a\n-b\n c')).toEqual([['added', '+a'], ['removed', '-b']])
    expect(runs('nonsense', 'const a = 1')).toEqual([])
  })

  test('no character is lost or added, in any language, closed or not', () => {
    const odd =
      'a "open\n\n/* b\n`c ${d}` \'e\n# f <g h="i"> $j --k 0x1F 1.5e3 \u4e2d\u6587 \u{1f600} \u00e9\n"""l\n- m: n\n<!-- o\n'

    for (const language of ['ts', 'py', 'json', 'css', 'sh', 'html', 'yaml', 'sql', 'rust', 'diff', 'nonsense', '']) {
      for (let end = 0; end <= odd.length; end++) {
        const source = odd.slice(0, end)
        const rows = highlight(language, source).map(row => row.map(token => token.text).join(''))

        expect(rows.join('\n')).toBe(source)
      }
    }
  })

  test('long code is one run, and a broken one does not stall', () => {
    expect(highlight('ts', 'a\n'.repeat(401))).toHaveLength(1)
    for (const source of ['"'.repeat(19_000), 'a'.repeat(19_000), '/*'.repeat(9_000), 'a: '.repeat(6_000), '<a '.repeat(6_000)]) {
      for (const language of ['ts', 'py', 'json', 'css', 'sh', 'html', 'yaml', 'sql', 'rust']) {
        expect(highlight(language, source).flat().map(token => token.text).join('')).toBe(source)
      }
    }
  })

  test('tabs go to the next stop of 4', () => {
    expect(expandTabs('\ta\n ab\tc')).toBe('    a\n ab c')
  })
})
