import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, Plugin } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Inlines the generated CSS bundle into dist/index.html so mobile and desktop browsers
 * never wait on a render-blocking stylesheet round-trip before First Contentful Paint.
 */
function inlineBuildCssPlugin(): Plugin {
  return {
    name: 'inline-build-css',
    enforce: 'post',
    apply: 'build',
    generateBundle(_, bundle) {
      const htmlAsset = bundle['index.html'];
      if (!htmlAsset || htmlAsset.type !== 'asset' || typeof htmlAsset.source !== 'string') {
        return;
      }

      let html = htmlAsset.source;
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (fileName.endsWith('.css') && chunk.type === 'asset' && typeof chunk.source === 'string') {
          const linkPattern = new RegExp(
            `<link\\s+[^>]*href="/${fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`,
            'i'
          );
          if (linkPattern.test(html)) {
            html = html.replace(linkPattern, `<style>${chunk.source}</style>`);
            delete bundle[fileName];
          }
        }
      }
      htmlAsset.source = html;
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), inlineBuildCssPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      target: 'es2022',
      minify: 'esbuild',
      cssMinify: true,
      chunkSizeWarningLimit: 900,
      cssCodeSplit: true,
      modulePreload: {
        polyfill: false,
        resolveDependencies(filename, deps, { hostType }) {
          // Do not preload heavy lazy-loaded bundles (recharts, firebase) on initial page load
          return deps.filter(
            (dep) => !dep.includes('vendor-charts') && !dep.includes('vendor-firebase')
          );
        },
      },
      rollupOptions: {
        output: {
          // Match whole package names. A loose `includes('react')` used to pull
          // react-redux (a recharts dependency) into vendor-react, which made every
          // page load the 460 KB chart bundle. Chart code now stays with the one
          // lazy chart component that uses it.
          manualChunks(id) {
            const m = id.match(/node_modules\/(@[^/]+\/[^/]+|[^/]+)\//g);
            if (!m) return undefined;
            const pkg = m[m.length - 1].replace(/^node_modules\//, '').replace(/\/$/, '');
            if (pkg === 'react' || pkg === 'react-dom' || pkg === 'scheduler') return 'vendor-react';
            if (pkg === 'lucide-react') return 'vendor-icons';
            if (pkg === 'firebase' || pkg.startsWith('@firebase/')) return 'vendor-firebase';
            if (pkg === 'three') return 'vendor-three';
            if (pkg === 'gsap') return 'vendor-gsap';
            if (pkg === 'motion' || pkg === 'framer-motion' || pkg.startsWith('motion-')) return 'vendor-motion';
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
