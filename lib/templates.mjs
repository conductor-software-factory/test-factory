export const SITE_TITLE = "Agentic Engineering Notes";

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function layout(title, main) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/assets/style.css">
</head>
<body>
<header class="site-header"><a class="site-title" href="/">${esc(SITE_TITLE)}</a></header>
<main>
${main}
</main>
<footer class="site-footer"><p>${esc(SITE_TITLE)}</p></footer>
</body>
</html>
`;
}

export function renderIndex(posts) {
  const sorted = [...posts].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug.localeCompare(b.slug));
  const cards = sorted
    .map(
      (p) => `<article class="post-card">
<h2><a href="/blog/${esc(p.slug)}/">${esc(p.title)}</a></h2>
<time datetime="${esc(p.date)}">${esc(p.date)}</time>
<p class="description">${esc(p.description)}</p>
</article>`
    )
    .join("\n");
  return layout(SITE_TITLE, `<h1>${esc(SITE_TITLE)}</h1>\n${cards}`);
}

export function renderPost(post, html) {
  const tags = (post.tags || []).map((t) => `<li>${esc(t)}</li>`).join("");
  return layout(
    `${post.title} | ${SITE_TITLE}`,
    `<article class="post">
<h1>${esc(post.title)}</h1>
<time datetime="${esc(post.date)}">${esc(post.date)}</time>
<ul class="tags">${tags}</ul>
<div class="post-body">
${html}
</div>
</article>
<a class="back" href="/">All posts</a>`
  );
}

export function renderNotFound() {
  return layout(
    `Page not found | ${SITE_TITLE}`,
    `<h1>Page not found</h1>\n<p>The page you asked for does not exist.</p>\n<a href="/">All posts</a>`
  );
}
