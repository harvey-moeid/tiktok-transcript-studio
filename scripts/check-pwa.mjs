// Validasi aset PWA: sintaks JS, manifest JSON, dan keberadaan semua ikon yang dirujuk manifest.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = "public";
const errors = [];

for (const file of ["app.js", "pwa.js", "sw.js"]) {
  const path = join(root, file);
  if (!existsSync(path)) continue;
  try {
    execFileSync(process.execPath, ["--check", path], { stdio: "pipe" });
  } catch (error) {
    errors.push(`Sintaks tidak valid: ${path}\n${String(error.stderr || error.message).trim()}`);
  }
}

const manifestPath = join(root, "manifest.webmanifest");
let manifest = null;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (error) {
  errors.push(`Manifest tidak valid atau tidak ada: ${manifestPath} (${error.message})`);
}

if (manifest) {
  for (const key of ["name", "short_name", "start_url", "display", "theme_color", "background_color"]) {
    if (!manifest[key]) errors.push(`Manifest: field "${key}" kosong`);
  }
  for (const icon of manifest.icons || []) {
    const path = join(root, String(icon.src || "").replace(/^\/+/, ""));
    if (!existsSync(path)) errors.push(`Ikon manifest tidak ditemukan: ${icon.src} -> ${path}`);
  }
}

const indexPath = join(root, "index.html");
if (existsSync(indexPath)) {
  const html = readFileSync(indexPath, "utf8");
  for (const match of html.matchAll(/<link[^>]+rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)) {
    const href = match[1];
    if (/^https?:/.test(href)) continue;
    const path = join(root, href.replace(/^\/+/, ""));
    if (!existsSync(path)) errors.push(`Ikon di index.html tidak ditemukan: ${href} -> ${path}`);
  }
}

if (errors.length) {
  console.error(errors.join("\n\n"));
  process.exit(1);
}
console.log("Aset PWA valid.");
