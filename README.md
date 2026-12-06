# Agentic Engineering Notes

A zero-dependency static blog (Node >= 20). Markdown posts in `content/posts/`
are built to plain HTML in `dist/` and served by a tiny Node server.

## Add a post

Create `content/posts/<name>.md` starting with front matter:

```
---
title: My Post
slug: my-post
date: 2026-12-10
description: One-sentence summary for the home page.
tags: [agents, notes]
---

Markdown body...
```

Required: `title`, `slug` (lowercase, dashes), `date` (YYYY-MM-DD), `description`.
A bad post fails the build with `ERROR <path>: <message>` and leaves the last
good `dist/` untouched.

## Build, start, stop

- `node scripts/build.mjs [--content <dir>] [--out <dir>]` builds the site.
- `./start.sh` builds, starts the server in the background and prints
  `READY site http://127.0.0.1:18400/` (port from `SITE_PORT`, see `.env.example`).
- `./stop.sh` stops it. Logs are in `.run/site.log`.

## Docker

    docker build -t agentic-blog . && docker run -p 18400:18400 agentic-blog
