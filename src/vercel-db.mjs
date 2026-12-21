// Minimal libSQL HTTP adapter for the D1-shaped repository interface.
// No local filesystem, sockets, native addons, or additional runtime packages.
import { SCHEMA } from './vercel-schema.mjs';

function encode(value) {
  if (value === null) return { type: 'null' };
  if (typeof value === 'string') return { type: 'text', value };
  if (typeof value === 'number' && Number.isSafeInteger(value)) return { type: 'integer', value: String(value) };
  if (typeof value === 'number' && Number.isFinite(value)) return { type: 'float', value };
  throw new TypeError('Unsupported SQL parameter');
}
function decode(value) {
  switch (value.type) {
    case 'null': return null;
    case 'text': return value.value;
    case 'integer': {
      const n = Number(value.value);
      if (!Number.isSafeInteger(n)) throw new Error('Integer outside safe range');
      return n;
    }
    case 'float': return value.value;
    default: throw new Error('Unsupported SQL result type');
  }
}
const stmt = (sql, args = [], wantRows = true) => ({ sql, args: args.map(encode), want_rows: wantRows });
function rows({cols, rows}) {
  // Avoid one temporary array per cell. Keep arbitrary column labels as
  // own data properties, including the special __proto__ setter.
  const names = cols.map(col => col.name);
  if (names.includes('__proto__')) {
    return rows.map(row => Object.fromEntries(names.map((name,i) => [name, decode(row[i])])));
  }
  return rows.map(row => {
    const item = {};
    for (let i = 0; i < names.length; i++) item[names[i]] = decode(row[i]);
    return item;
  });
}
const meta = result => ({ success:true, meta:{ changes:result.affected_row_count } });
const ok = step => ({ type:'ok', step });

export function createTursoDatabase({ url, token, fetcher = fetch }) {
  if (!url || !token) throw new Error('Turso database configuration is missing');
  const endpoint = new URL(url.replace(/^libsql:\/\//, 'https://'));
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== '/') {
    throw new Error('Expected a secure Turso database origin');
  }
  endpoint.pathname = '/v2/pipeline';
  async function pipeline(request) {
    const response = await fetcher(endpoint.href, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
      headers:{ Authorization:'Bearer '+token, 'Content-Type':'application/json' },
      body:JSON.stringify({ baton:null, requests:[request, { type:'close' }] }),
    });
    if (!response.ok) throw new Error('Database HTTP request failed ('+response.status+')');
    const payload = await response.json();
    const [result, close] = payload.results || [];
    if (result?.type !== 'ok' || close?.type !== 'ok') throw new Error('Database request failed');
    return result.response.result;
  }
  async function execute(statement) { return pipeline({ type:'execute', stmt:statement }); }
  // Guard every step with the previous success; never commit partial answer updates.
  async function transaction(statements) {
    const steps = [{ stmt:stmt('BEGIN IMMEDIATE',[],false) }];
    for (const statement of statements) steps.push({ condition:ok(steps.length-1), stmt:statement });
    const commit = steps.length;
    steps.push({ condition:ok(commit-1), stmt:stmt('COMMIT',[],false) });
    steps.push({ condition:{ type:'and', conds:[ok(0), { type:'not', cond:ok(commit) }] }, stmt:stmt('ROLLBACK',[],false) });
    const result = await pipeline({ type:'batch', batch:{ steps } });
    if (!result?.step_results?.[commit] || result.step_errors?.some(Boolean)) {
      throw new Error('Database transaction failed');
    }
    return result.step_results.slice(1,commit);
  }
  let ready;
  function ensureSchema() {
    // Initialize only once per warm function instance. All DDL is idempotent.
    if (!ready) ready = (async () => {
      const existing = rows(await execute(stmt("SELECT name FROM sqlite_master WHERE type='table' AND name='diver_profiles'")));
      if (!existing.length) await transaction(SCHEMA.map(sql => stmt(sql,[],false)));
    })().catch(error => { ready=undefined; throw error; });
    return ready;
  }
  const statementKey = Symbol('sql statement');
  function bound(sql,args) {
    const statement = stmt(sql,args);
    return {
      [statementKey]:statement,
      async first() { await ensureSchema(); return rows(await execute(statement))[0] ?? null; },
      async all() { await ensureSchema(); return { results:rows(await execute(statement)) }; },
      async run() { await ensureSchema(); return meta(await execute({ ...statement, want_rows:false })); },
    };
  }
  return {
    supportsWatching:true,supportsProfiles:true,
    prepare(sql) { return Object.assign(bound(sql,[]), { bind:(...args)=>bound(sql,args) }); },
    async batch(statements) {
      await ensureSchema();
      const prepared = statements.map(s => {
        if (!s[statementKey]) throw new TypeError('Invalid database statement');
        return { ...s[statementKey], want_rows:false };
      });
      return (await transaction(prepared)).map(meta);
    }
  };
}
