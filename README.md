<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.webp">
  <img src="docs/media/hero-light.webp" width="100%" alt="A large woven green # whose lower crossbar runs on as the line under the name claude-vue-markdown. Below it, parts of a sample reply as the mod draws them, each with the Markdown mark it came from in the margin. Light: a quote, a table and a ticked task. Dark: a TypeScript block and the top of a table.">
</picture>

# claude-vue-markdown

A Claude Code mod that redraws Claude's replies in the desktop app's Code tab in the style of the [Typora Vue theme](https://github.com/blinkfox/typora-vue-theme):

- **Headings**: H1 with a green rule, H2 with a gray one, H3 with a green bar, H4 to H6 by size and weight.
- **Quotes**: a green bar on a light tint, nested quotes included.
- **Code blocks**: one rounded dark block with line numbers, the language and a copy button; long lines scroll sideways and the numbers stay put. The font is the app's own **Code font** setting. The mod colors the code itself: TypeScript, JavaScript, Python, JSON, CSS, shell, HTML, YAML, SQL, diffs and the common compiled languages. Other languages, and code past 400 lines or 20,000 characters, are drawn in one color; the long ones have no line numbers either. The block is dark in light mode too.
- **Tables**: a tinted header, striped rows, the alignment you wrote, and columns sized to what they hold.
- **Task lists**: ☑ in Vue green and ☐.

Links are `#42b983` and inline code is `#ff8f40`. It changes only how a reply is drawn: the stored message, the app's own theme, the sidebar and the message box stay as they are. The copy button's label, its error toast and the name over plain text blocks are in Chinese.

<a href="docs/media/promo.mp4"><img src="docs/media/promo-preview.webp" width="100%" alt="A sample reply about leap years, drawn the way the mod draws it in the desktop app's Code tab, goes back to its stored Markdown and is drawn again. The # becomes a green rule, > a bar, the backticks a dark code block, the dashes and pipes the table's green line, and [x] a ticked box."></a>

*Click for the full film with sound.*

The pictures show a sample reply, not a real answer from Claude. They were drawn outside the app from the mod's own output; the typeface, spacing, page colors and check boxes were chosen for them, and the Markdown marks in the margin were added to show what each block came from: the mod does not draw them. The light page uses the orange from [Limits](#limits); as installed it is `#ff8f40`.

## Install

At the prompt of a terminal session:

```
/plugin install vue-markdown --marketplace Superboy234/claude-vue-markdown
```

From a shell:

```
claude plugin install vue-markdown --marketplace Superboy234/claude-vue-markdown
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `Superboy234/claude-vue-markdown`, then **Add plugin**.

It was built and tested on Claude Code 2.1.354. The terminal, VS Code, the mobile apps and the desktop app's Chat tab draw replies as before.

## Limits

- **Tuned for dark mode.** A mod isn't told which mode the app is in, so one set of colors serves both. On a light page, change `ORANGE` at the top of `hooks/register.tsx` to `#e96900`.
- **Mermaid** is drawn by the app itself, which gives a reply one place for its own drawing. With several diagrams in a reply, everything from the first to the last keeps the app's look.
- Math, HTML, pictures, links to local files and tables of more than 6 columns go to the app's Markdown element. A reply with link definitions or footnotes, or with none of the five parts above, is left alone.

## Development

`hooks/markdown.ts` is the parser and `hooks/register.tsx` the drawing. Run the tests with:

```
claude plugin test .
```

## License

MIT
