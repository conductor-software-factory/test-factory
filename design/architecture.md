# Architecture: Agentic Engineering blog (static site)

A zero-dependency static blog. Markdown posts with front matter are turned into
plain HTML by a Node build script, and a tiny Node static server serves the
output. Node >= 20, ES modules, **no npm dependencies** (nothing to install,
works offline).

## Directory layout

```
content/posts/*.md        the posts (one file per post, front matter + Markdown)
assets/style.css          the site stylesheet (copied to <out>/assets/style.css)
lib/markdown.mjs          renderMarkdown(src) -> HTML string (Markdown subset)
lib/frontmatter.mjs       parsePost(text, file) -> { meta, body } or throws PostError
lib/templates.mjs         layout / index / post / 404 HTML templates
scripts/build.mjs         the build CLI: content + assets -> output folder
server.mjs                static file server for the built folder
start.sh / stop.sh        one-command launch (build, serve in background, stop)
Dockerfile                multi-stage, non-root image serving the built site
.env.example              SITE_PORT=18400
package.json              "type": "module", scripts only, no dependencies
dist/                     build output (git-ignored)
.run/                     pid + log of the running server (git-ignored)
```

## Post format

```
---
title: Guide to Being an Effective AI Agentic FDE
slug: effective-ai-agentic-fde
date: 2026-12-01
description: One-sentence summary shown on the home page.
tags: [fde, agents, field-engineering]
---

Markdown body...
```

Front matter is `key: value` lines between two `---` lines at the very top.
`tags` is `[a, b, c]` (optional, default `[]`). Required: `title`, `slug`,
`date`, `description`. `slug` matches `^[a-z0-9]+(-[a-z0-9]+)*$`; `date` is
`YYYY-MM-DD` and a real calendar date.

### Markdown subset (lib/markdown.mjs)

Block: ATX headings `#`..`######` (rendered with an `id` = slugified text),
paragraphs, `-`/`*` unordered lists, `1.` ordered lists, fenced code blocks
(```` ```lang ```` -> `<pre><code class="language-lang">`), blockquotes `>`,
horizontal rule `---` (outside front matter). Inline: `` `code` ``,
`**bold**`, `*italic*`, `[text](url)`. All text is HTML-escaped (`& < > "`);
raw HTML is not passed through. No tables.

## Build CLI

`node scripts/build.mjs [--content <dir>] [--out <dir>]`
(defaults `content/posts`, `dist`). It:

1. reads every `*.md` in the content folder, parses and validates each;
2. on any error prints one line per problem to stderr,
   `ERROR <file path as given/joined>: <message>`, exits 1 and **leaves the
   existing output folder untouched** (the build writes to `<out>.tmp-<pid>`
   and renames it over `<out>` only on success);
3. otherwise writes `index.html`, `404.html`, `blog/<slug>/index.html` per
   post and copies `assets/` to `<out>/assets/`, prints
   `BUILT <n> posts -> <out>` and exits 0.

Error messages (exact): `missing required front matter field "<field>"`,
`missing front matter block`, `invalid date "<value>" (expected YYYY-MM-DD)`,
`invalid slug "<value>"`, `duplicate slug "<value>"`, `no posts found` (file =
the content folder).

## Server

`node server.mjs` — env `SITE_PORT` (default 18400; `0` = any free port),
`SITE_DIR` (default `dist`), `HOST` (default `127.0.0.1`; Docker sets
`0.0.0.0`). After listening prints `READY site http://127.0.0.1:<port>/`.
`/path/` serves `path/index.html`; a file path serves the file with its
content type; anything missing or escaping `SITE_DIR` returns `404.html` with
status 404. Exits 1 with `ERROR site dir <dir> has no index.html; run node
scripts/build.mjs` when the folder is not built.

## Launch

`./start.sh`: loads `.env` if present, runs the build into `dist`, starts the
server in the background (pid in `.run/site.pid`, log in `.run/site.log`),
waits (bounded, 30 s) until `/` answers 200 and prints
`READY site http://127.0.0.1:$SITE_PORT/`. `./stop.sh` kills that pid.
Docker: `docker build -t agentic-blog . && docker run -p 18400:18400 agentic-blog`.

## Decisions

- **No dependencies**: a tiny Markdown subset is enough for three posts and keeps
  the build offline and reproducible.
- **Atomic output swap**: an invalid post never destroys the last good site
  (the brief's "without losing prior work").
- **Static output + trivial server**: the `dist/` folder can be hosted anywhere;
  the server exists for local use and the container.
