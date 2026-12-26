# ZoomDiscord

Visor estático de avatares públicos de Discord. Toda la lógica se ejecuta en el navegador: no hay backend, rutas API, SSR, workers ni base de datos.

La consulta se hace directamente contra el endpoint público con CORS de `japi.rest`. La imagen se carga desde el CDN oficial de Discord y solo se descarga cuando el usuario pulsa **Descargar**.

**Web:** https://eyestechno.github.io/ZoomDiscord/

## Cómo se usa

1. En Discord, activa **Ajustes → Avanzado → Modo desarrollador**.
2. Haz clic derecho sobre el usuario y elige **Copiar ID**.
3. Pega el ID en la web y pulsa **Ver avatar**.

## Funcionalidad

- **Zoom** hasta el 400 % con la rueda del ratón, el control deslizante o pellizcando con dos dedos en pantallas táctiles.
- **Paneo** arrastrando con el botón izquierdo o con un dedo; doble clic centra la imagen y las flechas del teclado también la mueven.
- **Historial local** de las 10 últimas búsquedas en el panel lateral, guardado solo en `localStorage`. Cada entrada se puede reabrir al instante o copiar su ID.
- **Enlace directo**: `?id=123456789012345678` busca ese perfil automáticamente al cargar, y la URL se actualiza al consultar para poder compartirla.
- **Copiar** el enlace original de la imagen o el ID del usuario, y descarga en PNG o GIF según el avatar.
- **Atajos de teclado**: con la imagen ampliada, + y - cambian el zoom y 0 la centra.

## Requisitos

- Node.js `>=22.13.0`

## Desarrollo local

```bash
npm install
npm run dev
```

Vite muestra la URL local, normalmente `http://127.0.0.1:5173/`.

## Comprobaciones

```bash
npm test
npm run lint
npm audit
```

`npm test` construye la web, revisa los archivos generados y prueba el comportamiento de la página en un navegador simulado. Para repetir solo esto último: `npm run test:ui`.

`npm run build` genera únicamente archivos estáticos en `dist/`, más `robots.txt`, `sitemap.xml` y `.nojekyll`. La configuración de npm mantiene activada la auditoría, fija versiones exactas y deshabilita scripts de instalación de dependencias.

## Publicación en GitHub Pages

1. **Edita `.env`** y pon la URL pública real en `VITE_SITE_URL`, sin barra final. Es lo único que hay que configurar: de ahí salen la etiqueta `canonical`, las previsualizaciones sociales y el `sitemap.xml`.

   ```
   # Pages de proyecto (usuario.github.io/repositorio)
   VITE_SITE_URL=https://tu-usuario.github.io/ZoomDiscord
   # Pages de usuario (usuario.github.io)
   VITE_SITE_URL=https://tu-usuario.github.io
   ```

2. En el repositorio de GitHub, ve a **Settings → Pages** y elige **GitHub Actions** como origen.
3. Empuja a `main`. El workflow de `.github/workflows/deploy.yml` pasa lint y tests, construye y publica `dist/`.

Las rutas de los assets se generan relativas (`base: "./"` en `vite.config.ts`), así que la misma build funciona tanto en la raíz de un dominio como en el subdirectorio de Pages sin cambios.

## Notas de SEO

- El contenido y el FAQ se renderizan con la aplicación; el `<head>` incluye `canonical`, Open Graph absoluto y datos estructurados `WebApplication` + `FAQPage`.
- La hoja de estilos se enlaza desde el `<head>` y las fuentes se declaran con `@font-face` en el CSS (solo subset latino, en `app/fonts/`). Así la primera pintura ya llega con estilos y tipografía, sin destello ni salto.
- El parámetro `?id=` usa `replaceState` y no genera URLs canónicas alternativas.

## Privacidad y limitaciones

- El ID consultado se envía a `japi.rest`, un servicio de terceros.
- El historial se guarda solo en tu navegador y se puede borrar.
- Solo se puede buscar por ID, no por nombre de usuario.
- La resolución real depende de la imagen que subió el usuario.
- Proyecto independiente, no afiliado a Discord Inc.

## Licencia

MIT. Puedes usarlo, cambiarlo y compartirlo gratis.

Las fuentes de `app/fonts/` tienen [su propia licencia](app/fonts/LICENSE.md).
