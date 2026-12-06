// Tiny Markdown subset renderer: no dependencies. See design/architecture.md.

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function inlineText(s) {
  let out = escapeHtml(s);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
    if (/^\s*(javascript|data|vbscript):/i.test(u.replace(/&amp;/g, "&"))) return t;
    return `<a href="${u}">${t}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*\s](?:[^*]*[^*\s])?)\*/g, "<em>$1</em>");
  return out;
}

function inline(s) {
  // Swap code spans for placeholders so emphasis/links can wrap them
  // (e.g. **bold with `code`**), then restore the rendered <code> spans.
  const codes = [];
  const masked = String(s)
    .replace(/\u0000/g, "")
    .replace(/`([^`]+)`/g, (_, c) => {
      codes.push(`<code>${escapeHtml(c)}</code>`);
      return `\u0000${codes.length - 1}\u0000`;
    });
  return inlineText(masked).replace(/\u0000(\d+)\u0000/g, (_, n) => codes[Number(n)]);
}

export function renderMarkdown(src) {
  const lines = String(src).replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  const isSpecial = (l) =>
    /^(#{1,6})\s+/.test(l) ||
    /^```/.test(l) ||
    /^>/.test(l) ||
    /^\s*[-*]\s+/.test(l) ||
    /^\s*\d+\.\s+/.test(l) ||
    /^---+\s*$/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      continue;
    }
    let m;
    if ((m = /^```\s*([A-Za-z0-9_+-]*)\s*$/.exec(line))) {
      const lang = m[1];
      const buf = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++; // closing fence
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      blocks.push(`<pre><code${cls}>${escapeHtml(buf.join("\n"))}</code></pre>`);
    } else if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {
      const n = m[1].length;
      blocks.push(`<h${n} id="${slugify(m[2])}">${inline(m[2])}</h${n}>`);
      i++;
    } else if (/^---+\s*$/.test(line)) {
      blocks.push("<hr>");
      i++;
    } else if (/^>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push(`<blockquote><p>${inline(buf.join(" ").trim())}</p></blockquote>`);
    } else if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]))
        items.push(`<li>${inline(lines[i++].replace(/^\s*[-*]\s+/, "").trim())}</li>`);
      blocks.push(`<ul>${items.join("")}</ul>`);
    } else if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]))
        items.push(`<li>${inline(lines[i++].replace(/^\s*\d+\.\s+/, "").trim())}</li>`);
      blocks.push(`<ol>${items.join("")}</ol>`);
    } else {
      const buf = [];
      while (i < lines.length && lines[i].trim() !== "" && (buf.length === 0 || !isSpecial(lines[i])))
        buf.push(lines[i++].trim());
      blocks.push(`<p>${inline(buf.join(" "))}</p>`);
    }
  }
  return blocks.join("\n");
}
