import { cpSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const PHONE_OUT = "../worker/public"; // worker/wrangler.toml > [assets]

/** Telefon sürümüne özgü dosyalar (phone/) ve ana ekrana ekleme bilgileri */
const phoneFiles = (): Plugin => ({
  name: "muse-phone",
  transformIndexHtml: (html) => ({
    html: html.replace("initial-scale=1.0", "initial-scale=1.0, viewport-fit=cover"),
    tags: [
      { tag: "link", attrs: { rel: "manifest", href: "./manifest.webmanifest" } },
      { tag: "link", attrs: { rel: "apple-touch-icon", href: "./apple-touch-icon.png" } },
      { tag: "meta", attrs: { name: "apple-mobile-web-app-title", content: "Muse Yönetim" } },
      { tag: "meta", attrs: { name: "theme-color", content: "#1E1410" } },
      { tag: "meta", attrs: { name: "robots", content: "noindex" } }
    ]
  }),
  closeBundle: () => cpSync("phone", PHONE_OUT, { recursive: true })
});

export default defineConfig(({ mode }) => {
  const phone = mode === "phone"; // npm run phone
  if (phone) process.env.VITE_API_URL = ""; // API, sayfanın açıldığı sunucudadır (src/api/client.ts)
  return {
    plugins: [react(), phone && phoneFiles()],
    define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version) }, // cihaz raporunda (src/lib/deviceInfo.ts)
    clearScreen: false,
    server: { port: 1420, strictPort: true },
    base: "./",
    build: phone ? { target: ["chrome87", "safari14"], outDir: `${PHONE_OUT}/yonetim`, emptyOutDir: true } : { target: "chrome108" }
  };
});
