import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { parseConfigFileTextToJson } from 'typescript';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Preserve the existing Cloudflare secret bindings, including the database name.
export function checkWranglerConfig(config) {
  const privateNames = new Set(['MONGODB_URI','MONGODB_DB_NAME','JWT_ACCESS_SECRET','JWT_REFRESH_SECRET',
    'FIREBASE_CLIENT_EMAIL','FIREBASE_PROJECT_ID',
    'FIREBASE_PRIVATE_KEY','S3_ACCESS_KEY_ID','S3_SECRET_ACCESS_KEY','ATLAS_NETWORK_VERIFIED']);
  for (const scope of [config, ...Object.values(config.env ?? {})]) {
    if (Object.keys(scope.vars ?? {}).some(name => privateNames.has(name.toUpperCase()))) {
      throw Error('Remove protected bindings and network approvals from Wrangler vars.');
    }
  }
}

// The local fixture has a separate artifact and cannot be selected by a remote binding.
export async function bundle(test = false) {
  const source = readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8');
  const parsed = parseConfigFileTextToJson('wrangler.jsonc', source);
  if (parsed.error || !parsed.config) throw Error('Invalid Wrangler configuration');
  checkWranglerConfig(parsed.config);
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
