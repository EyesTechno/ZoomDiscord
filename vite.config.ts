import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// base "./" deja todas las rutas de assets relativas, así la misma build sirve
// tanto en la raíz de un dominio como en el subdirectorio que usa GitHub Pages
// (usuario.github.io/repositorio/) sin tocar nada.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { host: "127.0.0.1" },
});
