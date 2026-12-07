import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { PACKAGE_GLB } from "./src/easywiki-core.js";

const host = process.env.TAURI_DEV_HOST;

// Офлайн-кеш для мобільного перегляду (viewer.html): після збірки записує dist/sw.js
// зі списком усіх файлів. Версія кешу береться з package.json, тож нова збірка
// замінює старий кеш. 3D-моделі (.glb), переглядач літаків (aircraft-viewer.html, aircraft-3d/),
// відео заставки (.mp4), ресурси 3D-карти (map-assets, >100 МБ), ангар і гараж (hangar/, ~330 МБ),
// 3D-довідники (сторінки й скрипти guides*, їхні шрифти .woff2) і «Робоче середовище» (workspace*, .wasm) у кеш не входять: у вікнах командування вони не потрібні,
// моделі важать десятки мегабайтів, а заставка є лише в застосунку.
// Сервіс-воркер реєструє лише viewer.html; у застосунку Tauri його немає.
function viewerServiceWorker() {
  return {
    name: "easywar-viewer-sw",
    apply: "build",
    closeBundle() {
      const out = fileURLToPath(new URL("./dist", import.meta.url));
      const files = [];
      const walk = (dir) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else {
            const rel = relative(out, full).split("\\").join("/");
            if (name !== "sw.js" && !name.endsWith(".map") && !name.endsWith(".glb") && !name.endsWith(".mp4") && !name.endsWith(".wasm") && !name.endsWith(".woff2") && name !== "aircraft-viewer.html" && !full.includes(`${sep}aircraft-3d${sep}`) && !/(^|\/)guides[-/]/.test(rel) && !/(^|\/)workspace[-/]/.test(rel) && !rel.startsWith("map-assets/") && !rel.startsWith("hangar/")) files.push("./" + rel);
          }
        }
      };
      walk(out);
      const version = JSON.parse(readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8")).version;
      const source = `// Згенеровано vite.config.js. Не редагувати.
const CACHE = "easywar-viewer-${version}";
const FILES = ${JSON.stringify(files.sort())};
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key.startsWith("easywar-viewer-")).map((key) => caches.delete(key)))).then(() => self.clients.claim()).catch(() => {}));
});
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || fetch(event.request)));
});
`;
      writeFileSync(join(out, "sw.js"), source);
    },
  };
}

const HANGAR_DIR = fileURLToPath(new URL("./hangar", import.meta.url));
const AIRCRAFT_3D_DIR = fileURLToPath(new URL("./src/public/aircraft-3d", import.meta.url));
// GLB-моделі, які ангар читає з hangar/aircraft-3d/ (не вбудовані в сторінку base64).
const HANGAR_GLB = PACKAGE_GLB;

// Ангар не проходить через бандлер і в інсталятор не входить: сторінка, ліниві models/g_*.js (~330 МБ), контури cards/*.webp і aircraft-3d/ka52.glb
// постачаються окремим пакетом easyWIKI (script/build_easywiki.mjs), який користувач встановлює сам
// (src-tauri/src/easywiki.rs). У режимі розробки файли hangar/ віддаються як є. Для браузерної
// перевірки збірки (vite preview, скіл run-easywar) EASYWAR_EMBED_EASYWIKI=1 копіює їх у dist/hangar,
// як було до 2.3.2.
const EMBED_EASYWIKI = process.env.EASYWAR_EMBED_EASYWIKI === "1";

function hangarStatic() {
  const send = (req, res, next) => {
    const pathOnly = decodeURIComponent((req.url || "").split("?")[0]);
    const glb = /^\/hangar\/aircraft-3d\/(\w+\.glb)$/.exec(pathOnly);
    if (pathOnly !== "/hangar/EasyWAR_hangar.html" && !glb && !/^\/hangar\/models\/g_[\w.-]+\.js$/.test(pathOnly) && !/^\/hangar\/cards\/[\w-]+\.webp$/.test(pathOnly)) return next();
    // Ка-52 не вбудований у сторінку: ангар бере його з aircraft-3d/ поряд із собою (копія src/public/aircraft-3d/ka52.glb).
    const file = glb ? join(AIRCRAFT_3D_DIR, glb[1]) : join(HANGAR_DIR, pathOnly.slice("/hangar/".length));
    if (!(file.startsWith(HANGAR_DIR) || file.startsWith(AIRCRAFT_3D_DIR)) || !existsSync(file)) return next();
    res.setHeader("Content-Type", pathOnly.endsWith(".html") ? "text/html; charset=utf-8" : pathOnly.endsWith(".webp") ? "image/webp" : glb ? "model/gltf-binary" : "text/javascript; charset=utf-8");
    createReadStream(file).pipe(res);
  };
  return {
    name: "easywar-hangar-static",
    configureServer(server) { server.middlewares.use(send); },
    closeBundle() {
      if (!EMBED_EASYWIKI) return;
      const dest = fileURLToPath(new URL("./dist/hangar", import.meta.url));
      mkdirSync(join(dest, "models"), { recursive: true });
      cpSync(join(HANGAR_DIR, "EasyWAR_hangar.html"), join(dest, "EasyWAR_hangar.html"));
      cpSync(join(HANGAR_DIR, "models"), join(dest, "models"), { recursive: true });
      // контури моделей для карток вибору (hangar/cards/*.webp)
      if (existsSync(join(HANGAR_DIR, "cards"))) cpSync(join(HANGAR_DIR, "cards"), join(dest, "cards"), { recursive: true });
      mkdirSync(join(dest, "aircraft-3d"), { recursive: true });
      for (const name of HANGAR_GLB) if (existsSync(join(AIRCRAFT_3D_DIR, name))) cpSync(join(AIRCRAFT_3D_DIR, name), join(dest, "aircraft-3d", name));
    },
  };
}

export default defineConfig({
  root: "src",
  plugins: [hangarStatic(), viewerServiceWorker()],
  base: "./",
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target:
      process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
    minify: !process.env.TAURI_ENV_DEBUG,
    // The preserved launcher CSS contains browser-tolerated declarations that
    // the CSS minifier rejects; keep the source styles unchanged.
    cssMinify: false,
    sourcemap: Boolean(process.env.TAURI_ENV_DEBUG),
    // Launcher plus the branch modules it opens in same-origin iframes; map.html — 3D-карта, яку вкладки «Карта» ПС і РВ вбудовують в iframe.
    rolldownOptions: {
      // Код застосунків «Робочого середовища» (src/workspace/<id>/app.js) і вкладки «Бібліотека»
      // (src/workspace/library.js, files.js) отримує префікс workspace-, щоб офлайн-кеш телефона
      // (viewerServiceWorker) його не брав.
      output: {
        chunkFileNames: (chunk) =>
          /\/src\/workspace\/(?:[^/]+\/app|library|files)\.js$/.test((chunk.facadeModuleId || "").replace(/\\/g, "/"))
            ? "assets/workspace-[name]-[hash].js"
            : "assets/[name]-[hash].js",
        // Ангар копіюється як є і посилається на цей файл за сталим іменем.
        entryFileNames: (chunk) => chunk.name === "onboarding-hangar"
          ? "onboarding-hangar.js"
          : "assets/[name]-[hash].js",
      },
      input: {
        index: fileURLToPath(new URL("./src/index.html", import.meta.url)),
        air: fileURLToPath(new URL("./src/air.html", import.meta.url)),
        rocket: fileURLToPath(new URL("./src/rocket.html", import.meta.url)),
        artillery: fileURLToPath(new URL("./src/artillery.html", import.meta.url)),
        custom: fileURLToPath(new URL("./src/custom.html", import.meta.url)),
        map: fileURLToPath(new URL("./src/map.html", import.meta.url)),
        viewer: fileURLToPath(new URL("./src/viewer.html", import.meta.url)),
        // Літаки у вкладці «Довідник» (ПС): окрема сторінка зі своєю сценою, відкривається в кадрі.
        aircraftViewer: fileURLToPath(new URL("./src/aircraft-viewer.html", import.meta.url)),
        // easyWIKI: хаб веде в ангар/гараж. У збірку лишаються хаб, бригади й БпАК (його в ангарі немає).
        // Старі довідники техніки (rvia, ppo, ground-forces, aviation, enemy-ground) не є входами,
        // тож їхні .glb у dist не потрапляють.
        guides: fileURLToPath(new URL("./src/guides/index.html", import.meta.url)),
        "guides-brigades": fileURLToPath(new URL("./src/guides/brigades/index.html", import.meta.url)),
        "guides-uav": fileURLToPath(new URL("./src/guides/uav/index.html", import.meta.url)),
        // Робоче середовище: розділ «Офіс» і сторінка застосунку; лаунчер відкриває його в iframe-накладці (src/workspace-launcher.js).
        workspace: fileURLToPath(new URL("./src/workspace/index.html", import.meta.url)),
        "workspace-app": fileURLToPath(new URL("./src/workspace/app.html", import.meta.url)),
        // Сторінка ангара не обробляється Vite, тож тур підключається окремим сталим файлом.
        "onboarding-hangar": fileURLToPath(new URL("./src/onboarding-hangar.js", import.meta.url)),
      },
    },
  },
});
