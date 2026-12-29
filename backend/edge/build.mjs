import { build } from 'esbuild';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// The local fixture has a separate artifact and cannot be selected by a remote binding.
export async function bundle(test = false) {
  const replacements = new Map([
    ['config/database', 'database'], ['config/firebase', 'firebase'],
    ['middleware/rateLimit', 'rateLimit'], ['realtime/socket', 'events']
  ].map(([source, target]) => [resolve('../src',source), resolve(target + '.ts')]));
  const result = await build({
    entryPoints: ['worker.ts'], bundle: true, platform: 'node', format: 'esm',
    target: 'es2022', minify: true, keepNames: true, metafile: true,
    outfile: test ? 'dist/local.mjs' : 'dist/worker.mjs',
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    external: ['cloudflare:*'],
    define: {
      'process.env.NODE_ENV': JSON.stringify(test ? 'test' : 'production'),
      'process.env.WORKOS_EDGE': 'true'
    },
    plugins: [{name:'workos-runtime', setup(api) {
      api.onResolve({filter: /.*/}, args => {
        if (!args.importer.startsWith(resolve('../src') + (process.platform === 'win32' ? '\\' : '/'))) return;
        if (args.path === 'mongoose') return {path:resolve('models.ts')};
        const path = replacements.get(resolve(args.resolveDir, args.path));
        if (path) return {path};
      });
    }}]
  });
  for (const name of Object.keys(result.metafile.inputs)) {
    if (/node_modules\/(firebase-admin|socket.io|node-cron)\//.test(name)) throw Error('Unexpected Node runtime dependency: '+name);
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await bundle();
