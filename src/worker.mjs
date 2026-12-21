import {profile,buddies,supportsProfiles} from './profile.mjs';
import {randomDive} from './dive-history.mjs';
import { listScores, addScore, editionFor, eligible } from './leaderboard.mjs';
import { SITE } from './config.mjs';
import { multiplayer } from './multiplayer.mjs';
import { party } from './party.mjs';
import { resolveAnswer, reviewPage } from './archive.mjs';
import { historicalPuzzle, dailyEdition, chooseEdition, catalog, hasEdition } from './historical.mjs';
import { documents } from './docs.mjs';
import { homePage, infoPage } from './html.mjs';
import { DEMO, expandSample } from './demo.mjs';
import { TIERS, normalize, matchAnswer, etDate, resetAt, ROUND_MS, PREVIEW_MS } from '../public/rules.mjs';

const caches = new WeakMap();
const pendings = new WeakMap();
function byDatabase(store,db){if(!store.has(db))store.set(db,new Map());return store.get(db);}
let lastRateCleanup = -1;
function remember(env,date,puzzle) { const cache=byDatabase(caches,env.DB);cache.set(date,puzzle);if(cache.size>7)cache.delete(cache.keys().next().value); }
const json = (data, status = 200, extra = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...extra } });
const fail = (message, status = 400) => json({ error: message }, status);
const playerId = request => request.headers.get('Cookie')?.match(/(?:^|;\s*)ok_player=([a-f0-9-]{36})/)?.[1];
function headers(response, additional = {}) {
  const h = new Headers(response.headers);
  for (const [k, v] of Object.entries({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'X-Frame-Options': 'SAMEORIGIN', ...additional })) h.set(k, v);
  return new Response(response.body, { status: response.status, headers: h });
}
export function validateReference(today, reveal, date) {
  if (today?.date !== date || reveal?.date !== date || today.prompts?.length !== 7 || reveal.prompts?.length !== 7) throw new Error('Reference puzzle date or round count mismatch');
  return { date, dayNumber: today.dayNumber, source: 'Reference snapshot from krillion.io', prompts: today.prompts.map(p => {
    const source = reveal.prompts.find(r => r.id === p.id && r.text === p.text);
    if (!source?.answers?.length) throw new Error('Missing reference answer set');
    return { id: p.id, text: p.text, answers: source.answers.filter(a => typeof a.answer === 'string' && TIERS[a.tier]).map(a => ({ answer: a.answer, tier: a.tier, ...(a.quip ? { quip: a.quip } : {}), ...(Array.isArray(a.aliases) ? { aliases: a.aliases.filter(x => typeof x === 'string') } : {}) })) };
  }) };
}
export async function syncPuzzle(env, date = etDate()) {
  const [t, r] = await Promise.all([
    fetch('https://krillion.io/api/today', { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'OpenKrillion/1.0 (+https://openkrillion.com/about)' } }),
    fetch(`https://krillion.io/api/reveal?date=${date}`, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'OpenKrillion/1.0 (+https://openkrillion.com/about)' } }),
  ]);
  if (!t.ok || !r.ok) throw new Error('Reference service unavailable');
  const puzzle = validateReference(await t.json(), await r.json(), date);
  await env.DB.prepare('INSERT INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?) ON CONFLICT(date) DO UPDATE SET day_number=excluded.day_number, source=excluded.source, content=excluded.content, updated_at=CURRENT_TIMESTAMP').bind(date, puzzle.dayNumber, puzzle.source, JSON.stringify(puzzle)).run();
  if (env.BUCKET) await env.BUCKET.put(`puzzles/${date}.json`, JSON.stringify(puzzle), { httpMetadata: { contentType: 'application/json' } });
  remember(env,date, puzzle);
  return puzzle;
}
const liveKey=date=>'live:'+date;
const liveEnabled=env=>env.DAILY_SYNC==='true';
// Publication is insert-only. Never retain a miss, a run or a player ID.
async function livePuzzle(env,date){
  const key=liveKey(date),cache=byDatabase(caches,env.DB),pending=byDatabase(pendings,env.DB);
  if(cache.has(key))return cache.get(key);
  if(!pending.has(key))pending.set(key,readLive(env,date).finally(()=>pending.delete(key)));
  return pending.get(key);
}
async function readLive(env,date){
  const row=await env.DB.prepare('SELECT content FROM puzzles WHERE date=?').bind(liveKey(date)).first();
  if(!row)return null;
  const p=JSON.parse(row.content);
  if(p.date!==date||p.originalDate!==date||p.verifiedDaily!==true||!p.archiveId||p.prompts?.length!==7)throw Error('Invalid synchronized edition');
  remember(env,liveKey(date),p);
  return p;
}
async function puzzleFor(env, date) {
  if(date.startsWith('live:')){
    const p=await livePuzzle(env,date.slice(5));
    if(!p)throw Error('Synchronized edition unavailable');
    return p;
  }
  if(date.startsWith('archive:'))return historicalPuzzle(date.slice(8));
  const cache=byDatabase(caches,env.DB),pending=byDatabase(pendings,env.DB);
  if (cache.has(date)) return cache.get(date);
  const row = await env.DB.prepare('SELECT content FROM puzzles WHERE date=?').bind(date).first();
  if (row) { const p = expandSample(JSON.parse(row.content)); remember(env,date, p); return p; }
  const historical=env.HISTORICAL_ARCHIVE==='true' ? dailyEdition(date) : null;
  if(historical){
    if(!pending.has(date))pending.set(date,(async()=>{
      const candidate=await historicalPuzzle(historical,date);
      // Persist the first choice before it is shown. All server instances and
      // subsequent deployments use the winning row for this calendar date.
      await saveSample(env,candidate);
      const row=await env.DB.prepare('SELECT content FROM puzzles WHERE date=?').bind(date).first();
      const pinned=JSON.parse(row.content);remember(env,date,pinned);return pinned;
    })().finally(()=>pending.delete(date)));
    return pending.get(date);
  }
  if (env.REFERENCE_SYNC === 'true' && date === etDate()) {
    try {
      if (!pending.has(date)) pending.set(date,syncPuzzle(env,date).finally(()=>pending.delete(date)));
      return await pending.get(date);
    } catch (e) { console.warn('Puzzle synchronization failed:', e.message); }
  }
  return { ...DEMO, date, dayNumber: Math.floor((Date.parse(date) - Date.parse('2026-07-16')) / 86400000) + 1, sample: true };
}
async function saveSample(env, puzzle) {
  if (puzzle.sample || puzzle.remoteArchive) await env.DB.prepare('INSERT OR IGNORE INTO puzzles(date,day_number,source,content) VALUES(?,?,?,?)').bind(puzzle.date, puzzle.dayNumber, puzzle.source, JSON.stringify(puzzle)).run();
}
function promptDTO(puzzle) {
  return { date: puzzle.date, verifiedDaily:!!puzzle.verifiedDaily, dayNumber: puzzle.dayNumber, sample: !!puzzle.sample, source: puzzle.source, originalDate:puzzle.originalDate||null, resetsAt: resetAt(puzzle.remoteArchive&&puzzle.date===puzzle.originalDate?etDate():puzzle.date), prompts: puzzle.prompts.map(({ id, text }) => ({ id, text })) };
}
async function state(env, run) {
  const results = run.saved ? JSON.parse(run.saved) : (await env.DB.prepare('SELECT round,raw_answer AS rawAnswer,answer,tier,score FROM answers WHERE run_id=? ORDER BY round').bind(run.id).all()).results;
  const puzzle = await puzzleFor(env, run.date);
  let leaderboard = null;
  if (run.mode==='daily' && run.completed && run.next_round===7 && results.length===7 && results.every((a,i)=>a.round===i)) {
    // A leaderboard outage must not prevent the final answer or results from loading.
    try {
      const entry = await env.DB.prepare(`SELECT s.id FROM runs r LEFT JOIN verified_scores s ON s.run_id=r.id WHERE r.id=? AND ${eligible}`).bind(run.id).first();
      if(entry)leaderboard = {...editionFor(run), posted:entry.id!=null};
    } catch { console.warn('Leaderboard status unavailable.'); }
  }
  return { ...promptDTO(puzzle), leaderboard, runId: run.id, mode: run.mode, round: run.next_round, roundStart: run.round_start, pausedAt: run.paused_at || null, serverNow: Date.now(), completed: !!run.completed, results, score: results.reduce((s, r) => s + r.score, 0) };
}
// Reconcile after a write in one consistent owner-scoped statement.
async function savedRun(env,id,player){
  return env.DB.prepare(`SELECT r.*,(SELECT json_group_array(json_object(
    'round',round,'rawAnswer',raw_answer,'answer',answer,'tier',tier,'score',score))
    FROM (SELECT * FROM answers WHERE run_id=r.id ORDER BY round)) AS saved
    FROM runs r WHERE id=? AND player=?`).bind(id,player).first();
}
async function ownRun(env, id, player) {
  if (!/^[a-f0-9-]{36}$/.test(id || '')) return null;
  return env.DB.prepare('SELECT * FROM runs WHERE id=? AND player=?').bind(id, player || '').first();
}
async function limit(env, request, player, maximum = 100) {
  const window = Math.floor(Date.now() / 60000);
  const raw = `${player || ''}|${request.headers.get(env.CLIENT_IP_HEADER || 'CF-Connecting-IP') || 'local'}|${window}`;
  const key = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))].map(x => x.toString(16).padStart(2, '0')).join('');
  const count = await env.DB.prepare('INSERT INTO rate_limits(key,window,count) VALUES(?,?,1) ON CONFLICT(key,window) DO UPDATE SET count=count+1 RETURNING count').bind(key, window).first();
  if (env.PLATFORM !== 'vercel' ? count.count === 1 : lastRateCleanup !== window) {
    await env.DB.prepare('DELETE FROM rate_limits WHERE window<?').bind(window - 5).run();
    if (env.PLATFORM === 'vercel') lastRateCleanup = window;
  }
  return count.count <= maximum;
}
async function api(request, env, url) {
  const path = url.pathname, player = playerId(request);
  const date = path.endsWith('/status') ? null : etDate();
  if(request.method==='GET'&&path==='/api/profile')return json(await profile(env.DB,player,url.searchParams.get('run')));
  if (request.method === 'GET' && path === '/api/leaderboard') {
    const board = await listScores(env.DB, Number(url.searchParams.get('page') || 0), url.searchParams.get('section')==='shame');
    return json(board, board.error ? 400 : 200);
  }
  if(request.method==='GET'&&path==='/api/archive'){
    if(env.HISTORICAL_ARCHIVE!=='true')return json({editions:[]});
    const edition=url.searchParams.get('date');
    if(!edition)return json({editions:catalog(),source:'Microhx/krillion-answers',originalScores:true},200,{'Cache-Control':'public, max-age=300, s-maxage=86400'});
    if(!hasEdition(edition))return fail('Unknown historical edition.',404);
    const p=await historicalPuzzle(edition);
    return json({...promptDTO(p),answerCounts:p.prompts.map(x=>x.answerCount)});
  }
  if (path.startsWith('/api/party/')) return party(request,env,url,player,{limit,puzzleFor:async (e,excluded=[])=>{
    if(e.HISTORICAL_ARCHIVE==='true'){
      const selected=await randomDive(e.DB,[player],excluded);
      return historicalPuzzle(selected);
    }
    return puzzleFor(e,date??etDate());
  }});
  if (path.startsWith('/api/multiplayer/')) return multiplayer(request,env,url,player,{puzzleFor:async(e,edition,excluded=[],members=[player])=>{
    if(edition==='daily'&&liveEnabled(e))return livePuzzle(e,date);
    if(e.HISTORICAL_ARCHIVE!=='true')return puzzleFor(e,date);
    if(edition==='daily')return puzzleFor(e,date);
    const selected=await randomDive(e.DB,members,excluded);if(!selected)throw Error('Unknown historical edition');
    return historicalPuzzle(selected);
  },limit});
  if (request.method === 'GET' && path === '/api/today') {
    const enabled=liveEnabled(env), key=enabled?liveKey(date):date;
    const puzzle=enabled?await livePuzzle(env,date):await puzzleFor(env,date);
    const run=player?await env.DB.prepare("SELECT id,completed FROM runs WHERE player=? AND date=? AND mode='daily'").bind(player,key).first():null;
    const dto=puzzle?promptDTO(puzzle):{date,dayNumber:Math.floor((Date.parse(date)-Date.parse('2026-07-16'))/86400000)+1,resetsAt:resetAt(date),prompts:[],verifiedDaily:false};
    return json({...dto,dailySync:enabled,dailyPending:enabled&&!puzzle,archiveAvailable:env.HISTORICAL_ARCHIVE==='true',dailyCompleted:!!run?.completed,dailyRunId:run?.completed?run.id:null});
  }
  if (request.method === 'GET' && path === '/api/health') return json({ ok: true, name: SITE.name, database: !!(await env.DB.prepare('SELECT 1 AS ok').first()), storage: !!env.BUCKET, storageMode: env.PLATFORM === 'vercel' ? 'database-and-cdn' : 'r2' });
  if (request.method === 'GET' && path === '/api/state') {
    const run = await ownRun(env, url.searchParams.get('run'), player);
    return run ? json(await state(env, run)) : fail('Dive not found on this browser.', 404);
  }
  if (request.method === 'GET' && path === '/api/review') {
    const run = await ownRun(env, url.searchParams.get('run'), player);
    if (!run?.completed) return fail('Finish your dive before opening the answer sheet.', 403);
    const puzzle = await puzzleFor(env, run.date);
    if (puzzle.archiveId && url.searchParams.has('round')) {
      const round=Number(url.searchParams.get('round')), offset=Number(url.searchParams.get('offset')||0);
      if(!Number.isInteger(round)||round<0||round>6||!Number.isSafeInteger(offset)||offset<0||offset>2000000)return fail('Invalid review page.',400);
      return json(await reviewPage(env.DB,puzzle,round,offset,url.searchParams.get('q')||''));
    }
    const population = (await env.DB.prepare("SELECT r.id,SUM(a.score) AS score FROM runs r JOIN answers a ON a.run_id=r.id WHERE r.date=? AND r.mode='daily' AND r.completed=1 GROUP BY r.id").bind(run.date).all()).results;
    const own = await state(env, run);
    const others = population.filter(p => p.id !== run.id);
    const dist = Array.from({ length: 71 }, () => 0);
    others.forEach(p => dist[Math.min(70, Math.floor(p.score / 10))]++);
    return json({ archived:!!puzzle.archiveId, prompts: puzzle.archiveId ? puzzle.prompts.map(p=>({...p,answers:[]})) : puzzle.prompts.map(p => ({ ...p, answers: p.answers.map(a => ({ ...a, score: TIERS[a.tier].score })).sort((a,b) => b.score - a.score || a.answer.localeCompare(b.answer)) })), population: others.length, betterThan: others.length >= 5 ? Math.round(others.filter(p => p.score < own.score).length / others.length * 100) : null, dist });
  }
  if (request.method !== 'POST') return fail('Unknown endpoint.', 404);
  if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return fail('Cross-origin requests are not accepted.', 403);
  if (Number(request.headers.get('Content-Length') || 0) > 8000) return fail('Request is too large.', 413);
  const postingScore = path === '/api/leaderboard';
  if (postingScore ? !await limit(env, request, 'leaderboard', 20) : !await limit(env, request, player)) return fail('Too many requests. Take a breath and try again.', 429);
  let data; try { const raw = await request.text(); if (raw.length > 8000) return fail('Request is too large.', 413); data = JSON.parse(raw); } catch { return fail('Invalid request.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('Invalid request.');
  if(path==='/api/profile'){
    const id=player||crypto.randomUUID();
    const report=await profile(env.DB,id,null,data);
    if(report.error)return fail(report.error);
    return json(report,200,player?{}:{'Set-Cookie':`ok_player=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${url.protocol==='https:'?'; Secure':''}`});
  }
  if (postingScore) {
    const result = await addScore(env.DB, data, player);
    return result.error ? fail(result.error, result.status) : json(result, 201);
  }
  if (path === '/api/start') {
    const id=player||crypto.randomUUID(),archiveEnabled=env.HISTORICAL_ARCHIVE==='true';
    const enabled=liveEnabled(env), key=enabled?liveKey(date):date;
    let mode=data.practice===true?'practice':'daily',runDate=key,edition=data.edition;
    const daily=await env.DB.prepare("SELECT * FROM runs WHERE player=? AND date=? AND mode='daily'").bind(id,key).first();
    // A repeat daily request after completion is a fresh random historical run,
    // not another ranked daily score. Old clients and stale tabs also benefit.
    if(mode==='daily'&&daily?.completed&&archiveEnabled){mode='practice';edition='random';}
    let run=mode==='daily'?daily:null;
    if(!run){
      if(mode==='practice'&&archiveEnabled&&(edition!=='daily'||enabled&&!await livePuzzle(env,date))){
        const todayPuzzle=enabled?await livePuzzle(env,date):await puzzleFor(env,date);
        const selected=(!edition||edition==='daily'||edition==='random')
          ?await randomDive(env.DB,[id],[todayPuzzle?.originalDate].filter(Boolean)):chooseEdition(edition);
        if(!selected)return fail('Unknown historical edition.',400);
        runDate='archive:'+selected;
      }
      if(runDate.startsWith('live:')&&!await livePuzzle(env,date))return fail('Today’s Daily Dive is pending. Historical practice is available.',409);
      const puzzle=await puzzleFor(env,runDate);if(!runDate.startsWith('archive:')&&!runDate.startsWith('live:'))await saveSample(env,puzzle);
      const rid=crypto.randomUUID();
      run=await env.DB.prepare('INSERT OR IGNORE INTO runs(id,player,date,mode,round_start,created_at) VALUES(?,?,?,?,?,?) RETURNING *').bind(rid,id,runDate,mode,Date.now()+PREVIEW_MS,Date.now()).first();
      if(run)run.saved='[]';
      else run=mode==='daily'?await env.DB.prepare("SELECT * FROM runs WHERE player=? AND date=? AND mode='daily'").bind(id,key).first():await ownRun(env,rid,id);
    }
    return json({...await state(env,run),dailyCompleted:!!daily?.completed,dailyRunId:daily?.completed?daily.id:null},200,{'Set-Cookie':`ok_player=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${url.protocol==='https:'?'; Secure':''}`});
  }
  if (path === '/api/pause') {
    const run = await ownRun(env,data.runId,player);
    if (!run) return fail('Dive not found.',404);
    if (data.paused === true && !run.completed && run.round_start !== null && !run.paused_at && Date.now() <= run.round_start + ROUND_MS) {
      await env.DB.prepare('UPDATE runs SET paused_at=? WHERE id=? AND paused_at IS NULL').bind(Date.now(),run.id).run();
    } else if (data.paused === false && run.paused_at) {
      await env.DB.prepare('UPDATE runs SET round_start=round_start+?-paused_at,paused_at=NULL WHERE id=? AND paused_at IS NOT NULL').bind(Date.now(),run.id).run();
    }
    return json(await state(env,await savedRun(env,run.id,player)));
  }
  if (path === '/api/next') {
    const run = await ownRun(env, data.runId, player);
    if (!run) return fail('Dive not found.',404);
    if (run.paused_at) return fail('Close the menu to resume your dive.',409);
    if (run.completed || run.round_start !== null) return json(await state(env,run));
    const updated=await env.DB.prepare('UPDATE runs SET round_start=? WHERE id=? AND player=? AND round_start IS NULL AND completed=0 AND paused_at IS NULL RETURNING *')
      .bind(Date.now()+PREVIEW_MS,run.id,player).first();
    return json(await state(env,updated??await ownRun(env,run.id,player)));
  }
  if (path === '/api/answer') {
    const run = await ownRun(env,data.runId,player);
    if (!run) return fail('Dive not found.',404);
    if (run.paused_at) return fail('Close the menu to resume your dive.',409);
    if (run.completed || run.round_start === null || data.round !== run.next_round) return json({ state: await state(env, run), alreadyScored: true });
    if (Date.now() < run.round_start && env.LOCAL_DEVELOPMENT !== 'true') return fail('The answer window has not opened yet.',409);
    const puzzle = await puzzleFor(env,run.date), prompt = puzzle.prompts[run.next_round];
    const raw = typeof data.answer === 'string' ? data.answer.trim().slice(0,256) : '';
    const elapsed=Date.now()-run.round_start;
    const late = elapsed > ROUND_MS;
    // A small network grace period applies only to the client's timed submission.
    // A late manual request cannot revive an expired answer window.
    const timely = !late || (data.timeout === true && Date.now() <= run.round_start + ROUND_MS + 1500);
    const match = raw && timely ? await resolveAnswer(env.DB,puzzle,run.next_round,raw) : null;
    if (!match && raw && !late && !data.timeout) return json({ rejected: true, message: `“${raw}”: no echo. try again` });
    const result = { round: run.next_round, rawAnswer: raw || null, answer: match?.answer || null, tier: match?.tier || null, score: match ? TIERS[match.tier].score : 0, quip: match?.quip || null, promptText: prompt.text };
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO answers(run_id,round,raw_answer,answer,tier,score,created_at) SELECT id,?,?,?,?,?,? FROM runs WHERE id=? AND next_round=? AND round_start IS NOT NULL AND completed=0').bind(result.round,result.rawAnswer,result.answer,result.tier,result.score,now,run.id,result.round),
      ...(supportsProfiles(env.DB)?[env.DB.prepare('INSERT OR IGNORE INTO profile_rounds(run,round,ms,corrected,buddy,poked) SELECT ?,?,?,?,?,? WHERE changes()=1')
        .bind(run.id,result.round,elapsed,match?.correction?1:0,buddies.includes(data.buddy)?data.buddy:'krill',data.poked===true?1:0)]:[]),
      env.DB.prepare('UPDATE runs SET next_round=?,round_start=NULL,completed=? WHERE id=? AND next_round=? AND EXISTS(SELECT 1 FROM answers WHERE run_id=? AND round=?)').bind(result.round+1,result.round===6?1:0,run.id,result.round,run.id,result.round),
    ]);
    const fresh = await state(env, await savedRun(env,run.id,player));
    const accepted = fresh.results.find(r => r.round === result.round);
    return json({ result: { ...result, ...accepted }, state: fresh });
  }
  if (path === '/api/feedback') {
    if(data.kind==='change'){
      const text=typeof data.text==='string'?data.text.trim():'';
      if(!text||text.length>500)return fail('Write a request of 1–500 characters.');
      const id=player||crypto.randomUUID();
      const result=await env.DB.prepare(`INSERT INTO feedback(player,date,kind,text,created_at)
        SELECT ?,?,'change',?,? WHERE (SELECT count(*) FROM feedback WHERE player=? AND date=? AND kind='change')<3`)
        .bind(id,date,text,Date.now(),id,date).run();
      if(!result.meta.changes)return fail('You’ve sent three requests today. Try again tomorrow.',429);
      return json({ok:true},200,player?{}:{'Set-Cookie':`ok_player=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${url.protocol==='https:'?'; Secure':''}`});
    }
    if (!player) return fail('Play a dive first.',403);
    const text = String(data.text || '').trim().slice(0,1000), kind = data.kind === 'suggestion' ? 'suggestion' : 'rating';
    if (!text) return fail('Please enter a message.');
    const existing = await env.DB.prepare('SELECT COUNT(*) AS n FROM feedback WHERE player=? AND date=? AND kind<>?').bind(player,date,'change').first();
    if (existing.n >= 3) return fail('Thanks — enough feedback for today.',429);
    await env.DB.prepare('INSERT INTO feedback(player,date,kind,text,created_at) VALUES(?,?,?,?,?)').bind(player,date,kind,text,Date.now()).run();
    return json({ ok:true });
  }
  if (path === '/api/admin/sync') {
    if (!env.ADMIN_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.ADMIN_TOKEN}`) return fail('Not found.',404);
    if(liveEnabled(env)||env.HISTORICAL_ARCHIVE==='true'&&dailyEdition(date))return fail('Daily editions are immutable; use the authorized importer.',409);
    const p = await syncPuzzle(env,date); return json({ date:p.date, rounds:p.prompts.length });
  }
  return fail('Unknown endpoint.',404);
}
export default {
  async fetch(request,env,ctx) {
    const url = new URL(request.url);
    try {
      if (url.hostname === 'www.openkrillion.com') { url.hostname='openkrillion.com'; return Response.redirect(url.href,301); }
      if (url.pathname.startsWith('/api/')) return headers(await api(request,env,url));
      if (!['GET','HEAD'].includes(request.method)) return headers(fail('Method not allowed.',405));
      const docs = documents();
      if (docs[url.pathname]) return headers(new Response(request.method==='HEAD'?null:docs[url.pathname],{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-cache'}}));
      if (url.pathname === '/') return headers(new Response(request.method==='HEAD'?null:homePage(url.searchParams.get('lang') === 'zh' ? 'zh':'en',env),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'public, max-age=0, s-maxage=300, must-revalidate'}}));
      if (['/privacy','/about'].includes(url.pathname)) return headers(new Response(request.method==='HEAD'?null:infoPage(url.pathname),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'public, max-age=300'}}));
      if (url.pathname === '/robots.txt') return headers(new Response('User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: '+SITE.origin+'/sitemap.xml\n',{headers:{'Content-Type':'text/plain; charset=utf-8'}}));
      if (url.pathname === '/sitemap.xml') return headers(new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/about','/privacy'].map(p=>`<url><loc>${SITE.origin}${p}</loc></url>`).join('')+'</urlset>',{headers:{'Content-Type':'application/xml; charset=utf-8'}}));
      if (url.pathname === '/BingSiteAuth.xml' && env.BING_VERIFY) return headers(new Response(`<?xml version="1.0"?><users><user>${env.BING_VERIFY.replace(/[^a-zA-Z0-9]/g,'')}</user></users>`,{headers:{'Content-Type':'application/xml'}}));
      // R2 is private: expose only deliberately public, versioned assets.
      if (url.pathname.startsWith('/media/')) {
        const key=url.pathname.slice(7);
        if (!/^assets\/[a-zA-Z0-9/_.-]+$/.test(key)||key.includes('..')) return fail('Not found.',404);
        const object=await env.BUCKET?.get(key);
        if(!object)return fail('Not found.',404);
        const h=new Headers({'Cache-Control':'public, max-age=86400'});object.writeHttpMetadata(h);h.set('ETag',object.httpEtag);
        return headers(new Response(request.method==='HEAD'?null:object.body,{headers:h}));
      }
      const asset = await env.ASSETS.fetch(request);
      return headers(asset, asset.ok ? { 'Cache-Control': url.pathname.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : 'public, max-age=300' } : {});
    } catch (e) { console.error('Request failed:',e.message); return headers(fail('The signal is temporarily lost. Please retry.',503)); }
  },
  async scheduled(event,env,ctx) { if(liveEnabled(env)||env.HISTORICAL_ARCHIVE==='true'&&dailyEdition(etDate()))return; ctx.waitUntil(syncPuzzle(env).catch(e=>console.error('Scheduled reference sync failed:',e.message))); },
};
