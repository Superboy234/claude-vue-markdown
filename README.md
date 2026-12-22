# claude-vue-markdown

A Claude Code mod that redraws Claude's replies in the desktop app's Code tab in the style of the [Typora Vue theme](https://github.com/blinkfox/typora-vue-theme):

- **Headings**: H1 with a green rule, H2 with a gray one, H3 with a green bar, H4 to H6 by size and weight.
- **Quotes**: a green bar on a light tint, nested quotes included.
- **Code blocks**: a frame with the language and a copy button, colored by Claude Code's own highlighter.
- **Tables**: a tinted header, striped rows, the alignment you wrote, and columns sized to what they hold.
- **Task lists**: ☑ in Vue green and ☐.

Links are `#42b983` and inline code is `#ff8f40`. It changes only how a reply is drawn: the stored message, the app's own theme, the sidebar and the message box stay as they are. The copy button's text and its toast are in Chinese.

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
