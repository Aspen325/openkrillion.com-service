import {bannerConfig} from '../public/site-banner.mjs';

let schema;
async function init(db) {
  schema ??= db.prepare('CREATE TABLE IF NOT EXISTS site_control (id INTEGER PRIMARY KEY, generation INTEGER NOT NULL)').run()
    .catch(error => {schema = undefined; throw error;});
  await schema;
}

export async function readControl(db) {
  await init(db);
  const row = await db.prepare('SELECT generation FROM site_control WHERE id=1').first();
  return Response.json({generation:row?.generation ?? 0, banner:bannerConfig},
    {headers:{'Cache-Control':'no-store'}});
}

export async function requestRefresh(db, now) {
  await init(db);
  const result = await db.prepare(`INSERT INTO site_control(id,generation) VALUES(1,?)
    ON CONFLICT(id) DO UPDATE SET generation=excluded.generation
    WHERE site_control.generation <= excluded.generation - 30000`).bind(now).run();
  return Number(result.meta.changes) === 1;
}
