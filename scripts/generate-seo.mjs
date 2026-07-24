// Genera robots.txt, sitemap.xml y .nojekyll dentro de dist/ después del build.
// Necesitan la URL absoluta del sitio, así que se escriben aquí en lugar de
// dejarlos como archivos estáticos con una URL equivocada.
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

async function resolveSiteUrl() {
  if (process.env.VITE_SITE_URL) return process.env.VITE_SITE_URL;
  try {
    const env = await readFile(new URL(".env", root), "utf8");
    const match = env.match(/^VITE_SITE_URL=(.+)$/m);
    if (match) return match[1].trim();
  } catch {
    // Sin .env seguimos y avisamos abajo.
  }
  return "";
}

const siteUrl = (await resolveSiteUrl()).replace(/\/+$/, "");
if (!siteUrl) {
  console.error("[seo] Falta VITE_SITE_URL: no se pueden generar robots.txt ni sitemap.xml.");
  process.exit(1);
}

const robots = `User-agent: *
Allow: /

Sitemap: ${siteUrl}/sitemap.xml
`;

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${siteUrl}/</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;

const dist = new URL("dist/", root);
await writeFile(new URL("robots.txt", dist), robots, "utf8");
await writeFile(new URL("sitemap.xml", dist), sitemap, "utf8");
// GitHub Pages ignora por defecto los archivos que empiezan por "_": .nojekyll lo desactiva.
await writeFile(new URL(".nojekyll", dist), "", "utf8");

console.log(`[seo] robots.txt, sitemap.xml y .nojekyll generados para ${siteUrl}`);
