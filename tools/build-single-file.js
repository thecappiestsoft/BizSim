#!/usr/bin/env node
/**
 * BizSim Hot-Seat — bundler do jednego pliku HTML (bez zależności)
 * ----------------------------------------------------------------
 * Wkleja wszystkie pliki CSS (<link rel="stylesheet">) i JS (<script src>)
 * z index.html bezpośrednio do dokumentu i zapisuje wynik w:
 *     dist/bizsim-hotseat.html
 *
 * Użycie:   node tools/build-single-file.js
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'index.html');
const OUT_DIR = path.join(ROOT, 'dist');
const OUT = path.join(OUT_DIR, 'bizsim-hotseat.html');

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let html = fs.readFileSync(SRC, 'utf8');
let cssCount = 0;
let jsCount = 0;

const MIME = { '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png', '.svg': 'image/svg+xml' };
let assetCount = 0;

/** Zamienia url("plik") w CSS na data URI (fonty i obrazy z assets/), żeby wynik był w pełni offline. */
function inlineCssUrls(css, cssPath) {
  return css.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, (m, ref) => {
    if (/^(data:|https?:|#)/.test(ref)) return m;
    const abs = path.resolve(path.dirname(path.join(ROOT, cssPath)), ref);
    const mime = MIME[path.extname(abs).toLowerCase()];
    if (!mime || !fs.existsSync(abs)) return m;
    assetCount++;
    return `url("data:${mime};base64,${fs.readFileSync(abs).toString('base64')}")`;
  });
}

html = html.replace(/<link\s+rel="stylesheet"\s+href="([^"]+)"\s*\/?>/g, (m, href) => {
  cssCount++;
  return `<style data-src="${href}">\n${inlineCssUrls(read(href), href)}\n</style>`;
});

html = html.replace(/<script\s+src="([^"]+)"><\/script>/g, (m, src) => {
  jsCount++;
  const code = read(src).replace(/<\/script/gi, '<\\/script');
  return `<script data-src="${src}">\n${code}\n</script>`;
});

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, html, 'utf8');
const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
console.log(`✔ ${path.relative(ROOT, OUT)} — ${cssCount} plików CSS, ${jsCount} plików JS, ${assetCount} fontów/obrazów, ${kb} KB`);
