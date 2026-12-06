import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderMarkdown } from "../lib/markdown.mjs";
import { parsePost, PostError } from "../lib/frontmatter.mjs";
import { renderIndex, renderPost, renderNotFound } from "../lib/templates.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const o = { content: "content/posts", out: "dist" };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--content" && argv[i + 1]) o.content = argv[++i];
    else if (argv[i] === "--out" && argv[i + 1]) o.out = argv[++i];
    else {
      console.error(`ERROR args: unknown argument "${argv[i]}"`);
      process.exit(1);
    }
  }
  return o;
}

const { content, out } = parseArgs(process.argv.slice(2));
const errors = [];
const posts = [];
const seen = new Map();

let files = [];
try {
  files = readdirSync(content).filter((f) => f.endsWith(".md")).sort();
} catch {
  files = [];
}
for (const f of files) {
  const path = `${content.replace(/\/+$/, "")}/${f}`;
  try {
    const p = parsePost(readFileSync(join(content, f), "utf8"), path);
    if (seen.has(p.meta.slug)) {
      errors.push(`ERROR ${path}: duplicate slug "${p.meta.slug}"`);
      continue;
    }
    seen.set(p.meta.slug, path);
    posts.push(p);
  } catch (e) {
    if (e instanceof PostError) errors.push(`ERROR ${path}: ${e.message}`);
    else throw e;
  }
}
if (!errors.length && posts.length === 0) errors.push(`ERROR ${content}: no posts found`);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}

const tmp = `${out.replace(/\/+$/, "")}.tmp-${process.pid}`;
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
try {
  const metas = posts.map((p) => p.meta);
  writeFileSync(join(tmp, "index.html"), renderIndex(metas));
  writeFileSync(join(tmp, "404.html"), renderNotFound());
  for (const p of posts) {
    const dir = join(tmp, "blog", p.meta.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), renderPost(p.meta, renderMarkdown(p.body)));
  }
  const assets = join(ROOT, "assets");
  if (existsSync(assets)) cpSync(assets, join(tmp, "assets"), { recursive: true });

  // Swap in: keep unrelated files already in <out>, replace what we build.
  mkdirSync(out, { recursive: true });
  for (const name of readdirSync(tmp)) {
    const dest = join(out, name);
    rmSync(dest, { recursive: true, force: true });
    renameSync(join(tmp, name), dest);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`BUILT ${posts.length} posts -> ${out}`);
