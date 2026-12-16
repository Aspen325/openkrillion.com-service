import {bannerConfig} from '../public/site-banner.mjs';

const schemas=new WeakMap();
export async function init(db) {
  if(!schemas.has(db)) schemas.set(db,Promise.resolve().then(()=>db.prepare('CREATE TABLE IF NOT EXISTS site_control (id INTEGER PRIMARY KEY, generation INTEGER NOT NULL)').run())
    .catch(error => {schemas.delete(db); throw error;}));
  await schemas.get(db);
}

// Send the full banner only on first contact or a configuration change.
const tag=Array.from(JSON.stringify(bannerConfig)).reduce((h,c)=>Math.imul(h^c.codePointAt(0),16777619),2166136261)>>>0;
export function controlPayload(row,known){
  return {generation:row?.generation??0,tag,banner:known===String(tag)?undefined:bannerConfig};
}
export async function readControl(db,known) {
  await init(db);
  const row = await db.prepare('SELECT generation FROM site_control WHERE id=1').first();
  return Response.json(controlPayload(row,known),
    {headers:{'Cache-Control':'no-store'}});
}

export async function requestRefresh(db, now) {
  await init(db);
  const result = await db.prepare(`INSERT INTO site_control(id,generation) VALUES(1,?)
    ON CONFLICT(id) DO UPDATE SET generation=excluded.generation
    WHERE site_control.generation <= excluded.generation - 30000`).bind(now).run();
  return Number(result.meta.changes) === 1;
}
