/** What a run of code is; `plain` keeps the block's own text color. */
export type Kind = 'plain' | 'comment' | 'string' | 'number' | 'keyword' | 'type' | 'call' | 'added' | 'removed'
export type Token = { kind: Kind; text: string }

type Grammar = {
  /** Sticky pieces, tried in order at each place; the first that fits wins. */
  rules: readonly (readonly [Kind, RegExp])[]
  keywords: ReadonlySet<string>
  /** Words that name a type though they start in lower case. */
  types: ReadonlySet<string>
  isCaseless?: boolean
}

/** Past either, code is drawn in one color: each run is an element to draw. */
const MAX_SOURCE = 20_000
const MAX_LINES = 400
const TAB = 4

const words = (text: string): ReadonlySet<string> => new Set(text.split(' '))
const NONE: ReadonlySet<string> = new Set()

const DOUBLE = /"(?:\\[^]|[^"\\\n])*"?/y
const SINGLE = /'(?:\\[^]|[^'\\\n])*'?/y
const BACKTICK = /`(?:\\[^]|[^`\\])*`?/y
const LINE_COMMENT = /\/\/[^\n]*/y
const BLOCK_COMMENT = /\/\*[^]*?(?:\*\/|$)/y
const HASH_COMMENT = /#[^\n]*/y
const NUMBER = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)\w*/y

const C_LIKE = [
  ['comment', LINE_COMMENT],
  ['comment', BLOCK_COMMENT],
  ['string', DOUBLE],
  ['string', SINGLE],
  ['number', NUMBER],
] as const

const SCRIPT: Grammar = {
  rules: [...C_LIKE, ['string', BACKTICK]],
  keywords: words(
    'abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let namespace new null of override private protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while with yield',
  ),
  types: words('any bigint boolean never number object string symbol unknown'),
}

const PYTHON: Grammar = {
  rules: [
    ['comment', HASH_COMMENT],
    ['string', /[rbfuRBFU]{0,2}(?:"""[^]*?(?:"""|$)|'''[^]*?(?:'''|$))/y],
    ['string', /[rbfuRBFU]{0,2}"(?:\\[^]|[^"\\\n])*"?/y],
    ['string', /[rbfuRBFU]{0,2}'(?:\\[^]|[^'\\\n])*'?/y],
    ['call', /@[\w.]+/y],
    ['number', NUMBER],
  ],
  keywords: words(
    'False None True and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield',
  ),
  types: words('bool bytes dict float int list object set str tuple'),
}

const JSON_LIKE: Grammar = {
  rules: [
    ['comment', LINE_COMMENT],
    ['comment', BLOCK_COMMENT],
    // A name is a string with a colon after it.
    ['call', /"(?:\\[^]|[^"\\\n])*"(?=\s*:)/y],
    ['string', DOUBLE],
    ['number', /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y],
  ],
  keywords: words('true false null'),
  types: NONE,
}

const CSS: Grammar = {
  rules: [
    ['comment', BLOCK_COMMENT],
    ['string', DOUBLE],
    ['string', SINGLE],
    ['keyword', /@[\w-]+|!important/y],
    ['number', /#[\da-fA-F]{3,8}(?![\w-])/y],
    ['type', /[.#][A-Za-z_][\w-]*/y],
    // A property is a name with a colon and a value after it, on its line.
    ['call', /-{0,2}[A-Za-z][\w-]*(?=\s*:\s*[^;{}\n]*(?:;|\n|\}|$))/y],
    ['number', /-?(?:\d+\.?\d*|\.\d+)(?:%|[a-z]+)?/y],
    ['plain', /[A-Za-z_][\w-]*/y],
  ],
  keywords: NONE,
  types: NONE,
}

const SHELL: Grammar = {
  rules: [
    // `#` starts a comment only where a word would start.
    ['comment', /(?<![^\s;])#[^\n]*/y],
    ['string', /"(?:\\[^]|[^"\\])*"?/y],
    ['string', /'[^']*'?/y],
    ['type', /\$(?:\{[^}\n]*\}|[\w:]+|[@#?*!$-])/y],
    ['number', /(?<=\s)--?[A-Za-z][\w-]*/y],
    ['plain', /[\w./~:-]*[./~:-][\w./~:-]*/y],
  ],
  keywords: words(
    'case do done elif else esac export fi for foreach function if in local param return set then try catch until while',
  ),
  types: NONE,
}

const MARKUP: Grammar = {
  rules: [
    ['comment', /<!--[^]*?(?:-->|$)/y],
    ['keyword', /<\/?[A-Za-z!?][\w:.-]*/y],
    ['keyword', /\/?>/y],
    ['string', /(?<==\s{0,8})(?:"[^"]*"?|'[^']*'?)/y],
    ['call', /[@:#]?[A-Za-z_][\w:.-]*(?=\s*=\s*["'{])/y],
    ['plain', /[\w-]+/y],
  ],
  keywords: NONE,
  types: NONE,
}

const YAML: Grammar = {
  rules: [
    ['comment', /(?<!\S)#[^\n]*/y],
    ['call', /[\w.$/-]+(?=\s*[:=](?:\s|$))/y],
    ['type', /(?<=^|\n)\[[^\]\n]*\]+/y],
    ['string', DOUBLE],
    ['string', SINGLE],
    ['number', /(?<![\w.-])-?\d+(?:\.\d+)?(?![\w.-])/y],
    ['plain', /[\w./-]+/y],
  ],
  keywords: NONE,
  types: NONE,
}

const SQL: Grammar = {
  rules: [
    ['comment', /--[^\n]*/y],
    ['comment', BLOCK_COMMENT],
    ['string', SINGLE],
    ['number', NUMBER],
  ],
  keywords: words(
    'add all alter and as asc between by case create cross default delete desc distinct drop else end exists false foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references right select set table then true union unique update values view when where with',
  ),
  types: words('bigint boolean char date decimal float int integer numeric real text timestamp varchar'),
  isCaseless: true,
}

/** C, C#, C++, Go, Java, Kotlin, PHP, Rust and Swift share enough to share one. */
const COMPILED: Grammar = {
  rules: [
    ['comment', LINE_COMMENT],
    ['comment', BLOCK_COMMENT],
    ['keyword', /#(?:include|define|undef|ifdef|ifndef|if|elif|else|endif|pragma)\b/y],
    ['string', DOUBLE],
    // A character, never a Rust lifetime.
    ['string', /'(?:\\[^\n]{1,8}?|[^'\\\n])'/y],
    ['string', BACKTICK],
    ['number', NUMBER],
  ],
  keywords: words(
    'abstract as async auto await break case catch chan class const constexpr continue crate default defer delete do dyn else enum explicit export extends extern false final finally fn for foreach func fun function go goto guard if impl implements import in inline interface internal is let loop map match mod move mut namespace new nil null nullptr operator override package private protected pub public range readonly ref return sealed select self sizeof static struct super switch template this throw throws trait true try type typedef typename union unsafe use using val var virtual where while yield',
  ),
  types: words(
    'bool boolean byte char double error f32 f64 float i8 i16 i32 i64 int isize long short signed size_t str string u8 u16 u32 u64 uint unsigned usize void',
  ),
}

const GRAMMARS = new Map<string, Grammar>()

for (const [names, grammar] of [
  ['typescript ts tsx javascript js jsx mjs cjs mts cts', SCRIPT],
  ['python py', PYTHON],
  ['json jsonc json5', JSON_LIKE],
  ['css scss less', CSS],
  ['bash sh shell zsh powershell ps1 pwsh console', SHELL],
  ['html xml svg vue svelte', MARKUP],
  ['yaml yml toml ini', YAML],
  ['sql', SQL],
  ['c cpp c++ h hpp cs csharp go golang java kotlin kt php rust rs swift', COMPILED],
] as const) {
  for (const name of names.split(' ')) {
    GRAMMARS.set(name, grammar)
  }
}

const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/uy
const OTHER = /[^\p{L}\p{N}_$]/uy

function wordKind(grammar: Grammar, source: string, word: string, end: number): Kind {
  const name = grammar.isCaseless === true ? word.toLowerCase() : word

  // `a.default` and `{ type: 1 }` name a member, not the keyword.
  if (grammar.keywords.has(name) && source[end - word.length - 1] !== '.') {
    return 'keyword'
  }
  if (grammar.types.has(name)) {
    return 'type'
  }
  if (/^\s*\(/.test(source.slice(end, end + 8))) {
    return 'call'
  }

  return /^[A-Z][A-Za-z\d]*[a-z]/.test(word) ? 'type' : 'plain'
}

function scan(grammar: Grammar, source: string): Token[] {
  const tokens: Token[] = []
  const push = (kind: Kind, text: string) => {
    const last = tokens.at(-1)

    if (last?.kind === kind) {
      last.text += text
    } else {
      tokens.push({ kind, text })
    }
  }
  const take = (pattern: RegExp, at: number) => {
    pattern.lastIndex = at

    return pattern.exec(source)?.[0] ?? ''
  }

  for (let at = 0; at < source.length; ) {
    let kind: Kind = 'plain'
    let text = ''

    for (const [each, pattern] of grammar.rules) {
      text = take(pattern, at)
      if (text !== '') {
        kind = each
        break
      }
    }
    if (text !== '' && kind === 'plain') {
      kind = grammar.keywords.has(text) ? 'keyword' : 'plain'
    }
    if (text === '') {
      text = take(WORD, at)
      if (text !== '') {
        kind = wordKind(grammar, source, text, at + text.length)
      }
    }
    if (text === '') {
      text = take(OTHER, at) || source.charAt(at)
    }
    push(kind, text)
    at += text.length
  }

  return tokens
}

function diffKind(line: string): Kind {
  if (/^(?:\+\+\+|---|@@|diff |index )/.test(line)) {
    return 'comment'
  }

  return line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : 'plain'
}

/** Tabs as spaces, to the next stop: a surface's own stops are 8 wide. */
export function expandTabs(source: string): string {
  if (!source.includes('\t')) {
    return source
  }

  return source
    .split('\n')
    .map(line => {
      let drawn = ''

      for (const part of line.split(/(\t)/)) {
        drawn += part === '\t' ? ' '.repeat(TAB - (drawn.length % TAB)) : part
      }

      return drawn
    })
    .join('\n')
}

/** The code's rows, each its colored runs; together they spell `source`. */
export function highlight(language: string, source: string): Token[][] {
  const lines = source.split('\n')
  const name = language.toLowerCase()
  const isLong = source.length > MAX_SOURCE || lines.length > MAX_LINES
  const grammar = isLong ? undefined : GRAMMARS.get(name)

  if (isLong) {
    return [[{ kind: 'plain', text: source }]]
  }
  if (name === 'diff' || name === 'patch') {
    return lines.map(line => [{ kind: diffKind(line), text: line }])
  }
  if (grammar === undefined) {
    return lines.map(line => [{ kind: 'plain', text: line }])
  }
  const rows: Token[][] = [[]]

  for (const { kind, text } of scan(grammar, source)) {
    text.split('\n').forEach((part, index) => {
      if (index > 0) {
        rows.push([])
      }
      if (part !== '') {
        rows.at(-1)?.push({ kind, text: part })
      }
    })
  }

  return rows
}
