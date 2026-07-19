import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${path}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

function pngDimensions(buffer) {
  assert.equal(buffer.subarray(1, 4).toString("ascii"), "PNG");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test("renders ZoomDiscord metadata and normalized icon links", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>ZoomDiscord — Tu avatar, sin perder detalle<\/title>/);
  assert.match(html, /rel="manifest" href="\/site\.webmanifest"/);
  assert.match(html, /href="\/favicon\.ico"/);
  assert.match(html, /href="\/favicon-16x16\.png"/);
  assert.match(html, /href="\/favicon-32x32\.png"/);
  assert.match(html, /rel="apple-touch-icon"/);
  assert.match(html, /href="\/apple-touch-icon\.png"/);
  assert.match(html, /name="theme-color" content="#0b0c0f"/);
  assert.doesNotMatch(html, /codex-preview|Starter Project|favicon\.svg/);
});

test("ships a complete PWA icon manifest with maskable Android icons", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/site.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "ZoomDiscord — Visor de avatares");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.theme_color, "#0b0c0f");

  const expected = [
    ["/icon-192x192.png", "192x192", "any"],
    ["/icon-512x512.png", "512x512", "any"],
    ["/icon-maskable-192x192.png", "192x192", "maskable"],
    ["/icon-maskable-512x512.png", "512x512", "maskable"],
  ];
  assert.deepEqual(manifest.icons.map(({ src, sizes, purpose }) => [src, sizes, purpose]), expected);
});

test("generated PNG and ICO assets have the declared dimensions", async () => {
  const pngs = [
    ["favicon-16x16.png", 16],
    ["favicon-32x32.png", 32],
    ["favicon-48x48.png", 48],
    ["apple-touch-icon.png", 180],
    ["icon-192x192.png", 192],
    ["icon-512x512.png", 512],
    ["icon-maskable-192x192.png", 192],
    ["icon-maskable-512x512.png", 512],
  ];

  for (const [name, size] of pngs) {
    const buffer = await readFile(new URL(`../public/${name}`, import.meta.url));
    assert.deepEqual(pngDimensions(buffer), { width: size, height: size }, name);
  }

  const ico = await readFile(new URL("../public/favicon.ico", import.meta.url));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48]);
  await assert.rejects(access(new URL("../public/favicon.svg", import.meta.url)));
});

test("keeps professional local fonts and accessible loading motion", async () => {
  const [layout, page, css, npmrc] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../.npmrc", import.meta.url), "utf8"),
  ]);

  assert.match(layout, /@fontsource-variable\/manrope/);
  assert.match(layout, /@fontsource-variable\/jetbrains-mono/);
  assert.match(page, /aria-busy=\{busy\}/);
  assert.match(page, /className="loadingState" role="status"/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /@keyframes avatarReveal/);
  assert.match(css, /scrollbar-color:\s*#4d5260 #0b0c0f/);
  assert.match(css, /scrollbar-width:\s*thin/);
  assert.match(css, /html::\-webkit-scrollbar-thumb:hover/);
  assert.match(css, /html::\-webkit-scrollbar-thumb:active/);
  assert.match(npmrc, /^audit=true$/m);
  assert.match(npmrc, /^ignore-scripts=true$/m);
  assert.match(npmrc, /^save-exact=true$/m);
});
