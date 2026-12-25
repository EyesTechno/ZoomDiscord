import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import test from "node:test";

function pngDimensions(buffer) {
  assert.equal(buffer.subarray(1, 4).toString("ascii"), "PNG");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const distUrl = (path) => new URL(`../dist/${path}`, import.meta.url);
const sourceUrl = (path) => new URL(`../${path}`, import.meta.url);

async function siteUrl() {
  const env = await readFile(sourceUrl(".env"), "utf8");
  return env.match(/^VITE_SITE_URL=(.+)$/m)[1].trim().replace(/\/+$/, "");
}

test("builds a static browser-only HTML entry with normalized icon links", async () => {
  const html = await readFile(distUrl("index.html"), "utf8");
  assert.match(html, /<title>Ampliar Imagen de Discord — Ver y Descargar Avatares en HD Gratis<\/title>/);
  assert.match(html, /rel="manifest" href="\.\/site\.webmanifest"/);
  assert.match(html, /href="\.\/favicon\.ico"/);
  assert.match(html, /href="\.\/favicon-16x16\.png"/);
  assert.match(html, /href="\.\/favicon-32x32\.png"/);
  assert.match(html, /rel="apple-touch-icon"/);
  assert.match(html, /href="\.\/apple-touch-icon\.png"/);
  assert.match(html, /name="theme-color" content="#0b0c0f"/);
  assert.doesNotMatch(html, /codex-preview|Starter Project|favicon\.svg/);
  await assert.rejects(access(distUrl("server")));
  await assert.rejects(access(distUrl(".openai/hosting.json")));
});

test("serves every asset with a relative path so it survives a subdirectory host", async () => {
  const html = await readFile(distUrl("index.html"), "utf8");
  // GitHub Pages publica el proyecto en usuario.github.io/repo/: cualquier ruta
  // absoluta que empiece por "/" apuntaría fuera del sitio.
  const absolute = [...html.matchAll(/(?:href|src)="(\/[^/][^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(absolute, []);
  assert.match(html, /<link rel="stylesheet"[^>]*href="\.\/assets\/index-[^"]+\.css"/);
  assert.match(html, /<script type="module"[^>]*src="\.\/assets\/index-[^"]+\.js"/);
  // La hoja de estilos tiene que ir en el <head>: si la inyectase el bundle, la
  // primera pintura saldría sin estilos.
  const head = html.slice(0, html.indexOf("</head>"));
  assert.match(head, /<link rel="stylesheet"/);
});

test("declares canonical, social previews and structured data with absolute URLs", async () => {
  const [html, site] = await Promise.all([readFile(distUrl("index.html"), "utf8"), siteUrl()]);
  assert.match(html, new RegExp(`<link rel="canonical" href="${site}/"`));
  assert.match(html, new RegExp(`property="og:url" content="${site}/"`));
  assert.match(html, new RegExp(`property="og:image" content="${site}/og\\.jpg"`));
  // Varias aplicaciones descartan la vista previa si la imagen pesa demasiado.
  assert.ok((await readFile(distUrl("og.jpg"))).length < 300_000);
  assert.match(html, /property="og:type" content="website"/);
  assert.match(html, /property="og:locale" content="es_ES"/);
  assert.doesNotMatch(html, /%VITE_SITE_URL%/);

  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  const types = blocks.map((block) => JSON.parse(block[1])["@type"]);
  assert.deepEqual(types, ["WebApplication", "FAQPage"]);
});

test("generates robots.txt and a sitemap pointing at the configured site", async () => {
  const [robots, sitemap, site] = await Promise.all([
    readFile(distUrl("robots.txt"), "utf8"),
    readFile(distUrl("sitemap.xml"), "utf8"),
    siteUrl(),
  ]);
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, new RegExp(`^Sitemap: ${site}/sitemap\\.xml$`, "m"));
  assert.match(sitemap, new RegExp(`<loc>${site}/</loc>`));
  await access(distUrl(".nojekyll"));
});

test("ships a PWA manifest with relative paths and maskable Android icons", async () => {
  const manifest = JSON.parse(await readFile(sourceUrl("public/site.webmanifest"), "utf8"));
  assert.equal(manifest.name, "ZoomDiscord — Visor de avatares");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, ".");
  assert.equal(manifest.scope, ".");
  assert.equal(manifest.theme_color, "#0b0c0f");

  const expected = [
    ["./icon-192x192.png", "192x192", "any"],
    ["./icon-512x512.png", "512x512", "any"],
    ["./icon-maskable-192x192.png", "192x192", "maskable"],
    ["./icon-maskable-512x512.png", "512x512", "maskable"],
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
    const buffer = await readFile(sourceUrl(`public/${name}`));
    assert.deepEqual(pngDimensions(buffer), { width: size, height: size }, name);
  }

  const ico = await readFile(sourceUrl("public/favicon.ico"));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48]);
  await assert.rejects(access(sourceUrl("public/favicon.svg")));
});

test("loads only the latin font subsets from the stylesheet, never from JavaScript", async () => {
  const [main, css, assets] = await Promise.all([
    readFile(sourceUrl("main.tsx"), "utf8"),
    readFile(sourceUrl("app/globals.css"), "utf8"),
    readdir(distUrl("assets")),
  ]);

  // Importar las fuentes desde JS retrasa el @font-face hasta que se ejecuta el
  // bundle, y eso provoca el salto de tipografía al recargar.
  assert.doesNotMatch(main, /@fontsource|\.css/);
  assert.match(css, /@font-face/);
  assert.match(css, /url\("\.\/fonts\/manrope-latin-wght-normal\.woff2"\)/);
  assert.match(css, /url\("\.\/fonts\/jetbrains-mono-latin-wght-normal\.woff2"\)/);
  assert.match(css, /font-display: swap/);

  const fonts = assets.filter((file) => file.endsWith(".woff2"));
  assert.equal(fonts.length, 2, `se esperaban 2 subsets latinos, llegaron: ${fonts.join(", ")}`);
  assert.deepEqual(
    fonts.filter((file) => /cyrillic|greek|vietnamese|latin-ext/.test(file)),
    [],
  );
});

test("keeps accessible loading motion and a pannable zoom canvas", async () => {
  const [page, css] = await Promise.all([
    readFile(sourceUrl("app/page.tsx"), "utf8"),
    readFile(sourceUrl("app/globals.css"), "utf8"),
  ]);

  assert.match(page, /aria-busy=\{busy\}/);
  assert.match(page, /addEventListener\("wheel", handleWheel, \{ passive: false \}\)/);
  assert.match(page, /event\.preventDefault\(\)/);

  // Paneo con el botón izquierdo: captura del puntero y límites calculados.
  assert.match(page, /onPointerDown=\{startPan\}/);
  assert.match(page, /onPointerMove=\{movePan\}/);
  assert.match(page, /onPointerUp=\{endPan\}/);
  assert.match(page, /setPointerCapture\(event\.pointerId\)/);
  assert.match(page, /event\.button !== 0/);
  assert.match(page, /translate3d\(\$\{pan\.x\}px, \$\{pan\.y\}px, 0\) scale\(\$\{zoom\}\)/);
  assert.match(css, /\.canvas\.canPan \{[^}]*cursor: grab/);
  assert.match(css, /\.canvas\.isPanning img \{ transition: none; \}/);

  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\*, \*::before, \*::after \{[^}]*animation-iteration-count: 1/);
  assert.match(css, /\.panHint \{ animation: none; opacity: 1; \}/);
  // El visor no puede atrapar el desplazamiento de la página con un dedo.
  assert.doesNotMatch(css, /overscroll-behavior/);
  assert.match(css, /\.canvas\.canPinch \{ touch-action: pan-x pan-y; \}/);
  assert.match(css, /@keyframes avatarReveal/);
  assert.match(css, /scrollbar-color:\s*#4d5260 #0b0c0f/);
  assert.match(css, /scrollbar-width:\s*thin/);
  assert.match(css, /html::-webkit-scrollbar-thumb:hover/);
  assert.match(css, /html::-webkit-scrollbar-thumb:active/);
});

test("keeps the recent searches sidebar in localStorage only", async () => {
  const page = await readFile(sourceUrl("app/page.tsx"), "utf8");

  assert.match(page, /const RECENT_KEY = "zoomdiscord:recent"/);
  assert.match(page, /const RECENT_LIMIT = 10/);
  assert.match(page, /window\.localStorage\.getItem\(RECENT_KEY\)/);
  assert.match(page, /window\.localStorage\.setItem\(RECENT_KEY/);
  assert.match(page, /slice\(0, RECENT_LIMIT\)/);
  // En móvil solo se ve la miniatura, pero el botón no puede quedarse sin nombre.
  const css = await readFile(sourceUrl("app/globals.css"), "utf8");
  assert.doesNotMatch(css, /\.recentMeta \{[^}]*display: none/);
  // El historial no puede salir del navegador: ni API propia ni base de datos.
  assert.doesNotMatch(page, /fetch\s*\(\s*["'`]\/api\//);
  assert.doesNotMatch(page, /indexedDB|sessionStorage|document\.cookie/);
});

test("auto-searches the id coming from the ?id= query parameter", async () => {
  const [page, html] = await Promise.all([
    readFile(sourceUrl("app/page.tsx"), "utf8"),
    readFile(distUrl("index.html"), "utf8"),
  ]);

  assert.match(page, /new URLSearchParams\(window\.location\.search\)\.get\("id"\)/);
  assert.match(page, /useState\(readIdFromUrl\)/);
  assert.match(page, /runLookup\(initial\)/);
  // replaceState, no pushState: compartir el enlace no debe romper el botón atrás.
  assert.match(page, /window\.history\.replaceState\(null, "", url\)/);
  assert.doesNotMatch(page, /history\.pushState/);
  // El parámetro no debe generar URLs canónicas distintas para el mismo contenido.
  assert.doesNotMatch(html, /<link rel="canonical"[^>]*\?id=/);
});

test("performs Discord lookup directly from the browser", async () => {
  const [page, packageJson] = await Promise.all([
    readFile(sourceUrl("app/page.tsx"), "utf8"),
    readFile(sourceUrl("package.json"), "utf8"),
  ]);

  assert.match(page, /https:\/\/japi\.rest\/discord\/v1\/user/);
  assert.match(page, /https:\/\/cdn\.discordapp\.com\/avatars/);
  assert.match(page, /navigator\.clipboard\.writeText\(text\)/);
  assert.match(page, /copyText\(profile\.avatarUrl, "link"\)/);
  assert.match(page, /copyText\(profile\.id, "id"\)/);
  assert.match(page, /copyText\(entry\.id, `recent:\$\{entry\.id\}`\)/);
  assert.doesNotMatch(packageJson, /vinext|next|wrangler|cloudflare|drizzle/);
  await assert.rejects(access(sourceUrl("app/api/lookup/route.ts")));
  await assert.rejects(access(sourceUrl("worker/index.ts")));
});
