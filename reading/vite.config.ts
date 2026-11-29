import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
// @ts-expect-error plain .mjs script, no types
import { buildEnvMessage, buildEnvProblems } from '../scripts/build-env.mjs';

// Reading Quest (reading.rezzed.ai): its own app and Hosting site, sharing Math Quest's .env files and a few src/ modules
// through `@mq` (reading/src/importGraph.test.ts holds the list).
const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = fileURLToPath(new URL('..', import.meta.url));

const BUILD = Number(process.env.APP_BUILD) || Math.floor(Date.now() / 1000);

function shortSha(): string {
  if (process.env.APP_SHA) return process.env.APP_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'dev';
  } catch {
    return 'dev';
  }
}

function versionJson(): Plugin {
  return {
    name: 'reading-version-json',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ build: BUILD })}\n` });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // A production build with no Firebase config would ship a bundle that cannot sign a kid in (scripts/build-env.mjs).
  if (command === 'build') {
    const shell = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => k.startsWith('VITE_') && v !== undefined));
    const problems: string[] = buildEnvProblems({ ...loadEnv(mode, REPO, 'VITE_'), ...shell });
    if (problems.length) throw new Error(buildEnvMessage(problems));
  }
  return {
    root: HERE,
    // Its own dependency cache. Both apps share one package.json, so Vite's default would be the same node_modules/.vite, and
    // two dev servers rewriting it leave Math Quest's page blank (25 emulator e2e specs failed that way).
    cacheDir: fileURLToPath(new URL('../node_modules/.vite-reading', import.meta.url)),
    envDir: REPO,
    resolve: { alias: { '@mq': fileURLToPath(new URL('../src', import.meta.url)) } },
    server: { fs: { allow: [REPO] } },
    define: { __APP_BUILD__: JSON.stringify(BUILD), __APP_SHA__: JSON.stringify(shortSha()) },
    plugins: [
      react(),
      versionJson(),
      // Math Quest's service-worker setup. The manifest is the file in public/.
      VitePWA({
        registerType: 'autoUpdate',
        manifest: false,
        includeAssets: ['manifest.webmanifest', 'icons/*.png', 'fonts/*.woff2'],
        workbox: {
          navigateFallback: '/index.html',
          // Offline after the first load: the art, pictures, fonts and letter sounds are all precached.
          globPatterns: ['**/*.{js,css,html,svg,woff2,json,mp3,png}'],
          // Firebase auth helper pages must always hit the network.
          // /popup-check/ is its own page, so the kid app must not answer for it. Removed with the next Reading deploy.
          navigateFallbackDenylist: [/^\/__\//, /^\/popup-check/],
        },
      }),
    ],
    build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1100 },
  };
});
