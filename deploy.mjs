// Run from the repository root: node deploy.mjs YOUR_WORKERS_SUBDOMAIN
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const subdomain = (process.argv[2] || '').trim().toLowerCase();
if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(subdomain)) {
  throw new Error('Usage: node deploy.mjs YOUR_WORKERS_SUBDOMAIN (without .workers.dev)');
}
if (Number(process.versions.node.split('.')[0]) < 24) {
  throw new Error('Node.js 24+ is required. Run nvm install 24 and nvm use 24 first.');
}
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
const wrangler = './node_modules/.bin/wrangler';
if (!existsSync(wrangler)) run('npm', ['ci']);

let databases;
try {
  databases = JSON.parse(execFileSync(wrangler, ['d1', 'list', '--json'], {
    encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit']
  }));
} catch (error) {
  console.error('Could not list D1 databases. Sign in with npx wrangler login --device and retry.');
  throw error;
}
const database = Array.isArray(databases) && databases.find(db => db.name === 'openkrillion');
const id = database && (database.uuid || database.id);
if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
  throw new Error('The openkrillion D1 database was not found in the authenticated account.');
}

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
config.name = 'openkrillion';
config.workers_dev = true;
config.d1_databases[0].database_id = id;
config.vars = { ...config.vars,
  SITE_URL: 'https://openkrillion.' + subdomain + '.workers.dev',
  REFERENCE_SYNC: 'true', LOCAL_DEVELOPMENT: 'false'
};
const path = 'wrangler.production.jsonc';
if (existsSync(path)) {
  const existing = JSON.parse(readFileSync(path, 'utf8'));
  if (existing.name !== config.name ||
      existing.d1_databases?.[0]?.database_id !== id ||
      existing.vars?.SITE_URL !== config.vars.SITE_URL) {
    throw new Error('Existing production config does not match the target; refusing to overwrite it.');
  }
} else {
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
}
run('npm', ['run', 'db:remote']);
run('npm', ['run', 'deploy']);
console.log('Expected URL: ' + config.vars.SITE_URL);
