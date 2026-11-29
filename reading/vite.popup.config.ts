import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
// @ts-expect-error plain .mjs script, no types
import { buildEnvMessage, buildEnvProblems } from '../scripts/build-env.mjs';

// The popup check page at reading.rezzed.ai/popup-check/. It builds after the kid app, into the same dist, with no service
// worker and no manifest, and its files stay out of the kid precache. Removed with the next Reading deploy.
const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const shell = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => k.startsWith('VITE_') && v !== undefined));
    const problems: string[] = buildEnvProblems({ ...loadEnv(mode, REPO, 'VITE_'), ...shell });
    if (problems.length) throw new Error(buildEnvMessage(problems));
  }
  return {
    root: HERE,
    cacheDir: fileURLToPath(new URL('../node_modules/.vite-reading-popup', import.meta.url)),
    envDir: REPO,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      // The kid build already copied public/.
      copyPublicDir: false,
      assetsDir: 'assets/popup-check',
      rollupOptions: { input: fileURLToPath(new URL('popup-check/index.html', import.meta.url)) },
    },
  };
});
