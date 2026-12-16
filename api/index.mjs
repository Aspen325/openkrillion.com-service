import {readControl} from '../src/site-control.mjs';
import {roomAdmin} from '../src/room-admin.mjs';
import { metrics } from '../src/metrics.mjs';
import worker from '../src/worker.mjs';
import { createTursoDatabase } from '../src/vercel-db.mjs';

let database;
const db = () => database ||= createTursoDatabase({
  url:process.env.TURSO_DATABASE_URL, token:process.env.TURSO_AUTH_TOKEN
});
const allowed = new Set(['/', '/about', '/privacy', '/robots.txt', '/sitemap.xml', '/BingSiteAuth.xml', '/llms.txt', '/llms-full.txt', '/pricing.md', '/models.md']);
export function restoreRequest(request) {
  const url = new URL(request.url);
  // Vercel can expose either the public path or the rewrite destination.
  // Explicit path markers avoid relying on undocumented forwarding headers.
  if (url.pathname === '/api/index' || url.pathname === '/api/index.mjs') {
    const path = url.searchParams.get('__ok_route');
    if (!path || (!allowed.has(path) && !/^\/api\/[a-z]+(?:\/[a-z]+)?$/.test(path))) return null;
    url.pathname = path;
  }
  url.searchParams.delete('__ok_route');
  return url.href === request.url ? request : new Request(url,request);
}
export default {
  async fetch(incoming) {
    const request = restoreRequest(incoming);
    if (!request) return new Response('Not found', {status:404});
    const path = new URL(request.url).pathname;
    const env = {
      PLATFORM:'vercel', CLIENT_IP_HEADER:'x-vercel-forwarded-for',
      LOCAL_DEVELOPMENT:'false', HISTORICAL_ARCHIVE:process.env.HISTORICAL_ARCHIVE==='false'?'false':'true',
      REFERENCE_SYNC:process.env.REFERENCE_SYNC === 'false' ? 'false' : 'true',
      DAILY_SYNC:process.env.DAILY_SYNC==='true'?'true':'false',
      ADMIN_TOKEN:process.env.ADMIN_TOKEN,
      // All public assets are deployed directly to the Vercel CDN.
      ASSETS:{ fetch:async()=>new Response('Not found',{status:404}) },
    };
    if (path.startsWith('/api/')) {
      try { env.DB = db(); }
      catch { return Response.json({error:'Connect a Turso database to this Vercel project.'},{status:503,headers:{'Cache-Control':'no-store'}}); }
    }
    if(path==='/api/metrics'&&new URL(request.url).searchParams.has('rooms'))return roomAdmin(request,env,process.env.ROOM_ADMIN_PASSWORD,worker);
    if(path==='/api/metrics' && request.method==='GET' && new URL(request.url).searchParams.has('control')) return readControl(env.DB,new URL(request.url).searchParams.get("tag"));
    if(path==='/api/metrics') return metrics(request,env.DB,process.env.STATS_PASSWORD);
    return worker.fetch(request,env,{});
  }
};
