# The extension in a real VS Code

`editor.e2e.mjs` downloads VS Code, opens it with this extension, and runs `suite.cjs` inside it: typing,
indenting, commenting, every snippet, settings and the debugger.

It opens a window, so it runs only on Linux, under a virtual display. Elsewhere every test is skipped.

```bash
npm ci
xvfb-run -a npm test
```

Tests marked `todo` describe known bugs: they run and are reported without failing the suite. Remove the mark
once the bug is fixed.
