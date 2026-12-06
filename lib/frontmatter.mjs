export class PostError extends Error {
  constructor(message, file) {
    super(message);
    this.name = "PostError";
    this.file = file;
  }
}

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function validDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function unquote(v) {
  if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) {
    return v.slice(1, -1);
  }
  return v;
}

export function parsePost(text, file) {
  const lines = String(text).replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  if (lines[0].trim() !== "---") throw new PostError("missing front matter block", file);
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") { end = i; break; }
  }
  if (end < 0) throw new PostError("missing front matter block", file);

  const raw = {};
  for (const line of lines.slice(1, end)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const m = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (m) raw[m[1]] = m[2].trim();
  }
  for (const f of ["title", "slug", "date", "description"]) {
    if (raw[f] === undefined || unquote(raw[f]) === "") {
      throw new PostError(`missing required front matter field "${f}"`, file);
    }
  }
  const title = unquote(raw.title);
  const slug = unquote(raw.slug);
  const date = unquote(raw.date);
  const description = unquote(raw.description);
  if (!SLUG_RE.test(slug)) throw new PostError(`invalid slug "${slug}"`, file);
  if (!validDate(date)) throw new PostError(`invalid date "${date}" (expected YYYY-MM-DD)`, file);

  let tags = [];
  if (raw.tags) {
    let t = raw.tags.trim();
    if (t.startsWith("[") && t.endsWith("]")) t = t.slice(1, -1);
    tags = t.split(",").map((s) => unquote(s.trim())).filter(Boolean);
  }
  return {
    meta: { title, slug, date, description, tags },
    body: lines.slice(end + 1).join("\n"),
  };
}
