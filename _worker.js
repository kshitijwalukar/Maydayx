const json=(x,st=200)=>new Response(JSON.stringify(x),{status:st,headers:{'Content-Type':'application/json'}});
const ADMIN='54a3831c345c6d35ec25e54046933d1e623eda66140c56d424a782010469742d';
async function isAdmin(key){ return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(key||''))))].map(x=>x.toString(16).padStart(2,'0')).join('')===ADMIN; }
const TODAY=`date('now','+330 minutes')`; // India time
const SUMS=`COUNT(DISTINCT player) AS pilots,COALESCE(SUM(tries),0) AS tries,COALESCE(SUM(landed),0) AS landed,COALESCE(SUM(crashed),0) AS crashed,COALESCE(SUM(beaten),0) AS beaten,COALESCE(MAX(best),0) AS best`;
async function setup(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS mx_days(day TEXT,player TEXT,mission TEXT,tries INTEGER DEFAULT 0,landed INTEGER DEFAULT 0,crashed INTEGER DEFAULT 0,beaten INTEGER DEFAULT 0,best INTEGER DEFAULT 0,PRIMARY KEY(day,player,mission))`).run();
  // one time: carry over the landings already saved before analytics existed
  await db.prepare(`INSERT OR IGNORE INTO mx_days SELECT 'earlier',player,mission,tries,tries,0,0,best FROM mx_scores WHERE NOT EXISTS(SELECT 1 FROM mx_days)`).run();
}
async function adminStats(db){
  const all=async q=>(await db.prepare(q).all()).results;
  const who=`(SELECT p.name FROM mx_scores s JOIN mx_pilots p ON p.player=s.player`;
  return {
    total:(await all(`SELECT ${SUMS} FROM mx_days`))[0],
    today:(await all(`SELECT ${SUMS} FROM mx_days WHERE day=${TODAY}`))[0],
    week:(await all(`SELECT ${SUMS} FROM mx_days WHERE day<>'earlier' AND day>date(${TODAY},'-7 days')`))[0],
    named:(await all(`SELECT COUNT(*) AS n,COUNT(DISTINCT NULLIF(country_code,'')) AS countries FROM mx_pilots`))[0],
    top:(await all(`SELECT p.name,p.country_code AS country,s.mission,s.best AS score FROM mx_scores s JOIN mx_pilots p ON p.player=s.player ORDER BY s.best DESC LIMIT 10`)),
    missions:await all(`SELECT mission,${SUMS},${who} WHERE s.mission=d.mission ORDER BY s.best DESC LIMIT 1) AS leader FROM mx_days d GROUP BY mission ORDER BY tries DESC`),
    days:await all(`SELECT day,${SUMS} FROM mx_days WHERE day<>'earlier' GROUP BY day ORDER BY day DESC LIMIT 14`),
    countries:await all(`SELECT country_code AS country,COUNT(*) AS n FROM mx_pilots WHERE country_code<>'' GROUP BY country_code ORDER BY n DESC LIMIT 10`)
  };
}
async function board(db,player,mission){
  let top,me=null;
  const stats=await db.prepare(`SELECT ${SUMS} FROM mx_days WHERE ?1 IS NULL OR mission=?1`).bind(mission||null).first();
  const txt=n=>n===1?'1 try':n+' tries';
  if(mission){
    top=(await db.prepare(`SELECT p.name,p.country_code AS country,s.best AS score,(s.player=?1) AS me,COALESCE((SELECT SUM(tries) FROM mx_days d WHERE d.player=s.player AND d.mission=s.mission),1) AS tries FROM mx_scores s JOIN mx_pilots p ON p.player=s.player WHERE s.mission=?2 ORDER BY s.best DESC LIMIT 10`).bind(player,mission).all()).results;
    const mine=await db.prepare(`SELECT best FROM mx_scores WHERE player=?1 AND mission=?2`).bind(player,mission).first();
    if(mine){const r=await db.prepare(`SELECT COUNT(*)+1 AS rank FROM mx_scores WHERE mission=?1 AND best>?2`).bind(mission,mine.best).first();
      const t=await db.prepare(`SELECT SUM(tries) AS n FROM mx_days WHERE player=?1 AND mission=?2`).bind(player,mission).first();
      me={rank:r.rank,name:'You',score:mine.best,me:true,sub:txt(t.n||1)};}
  }else{
    top=(await db.prepare(`SELECT p.name,p.country_code AS country,SUM(s.best) AS score,(s.player=?1) AS me,COALESCE((SELECT SUM(tries) FROM mx_days d WHERE d.player=s.player),1) AS tries FROM mx_scores s JOIN mx_pilots p ON p.player=s.player GROUP BY s.player,p.name,p.country_code ORDER BY score DESC LIMIT 10`).bind(player).all()).results;
    const mine=await db.prepare(`SELECT SUM(best) AS score FROM mx_scores WHERE player=?1`).bind(player).first();
    if(mine&&mine.score!=null){const r=await db.prepare(`SELECT COUNT(*)+1 AS rank FROM (SELECT SUM(best) t FROM mx_scores GROUP BY player) WHERE t>?1`).bind(mine.score).first();
      const t=await db.prepare(`SELECT SUM(tries) AS n FROM mx_days WHERE player=?1`).bind(player).first();
      me={rank:r.rank,name:'You',score:mine.score,me:true,sub:txt(t.n||1)};}
  }
  top=top.map((x,i)=>({rank:i+1,name:x.name,score:x.score,me:!!x.me,country:x.country,sub:txt(x.tries)}));
  return {top,me,stats};
}
async function handleApi(request,env){
  if(request.method!=='POST')return json({error:'POST only'},405);
  let b={}; try{b=await request.json()}catch(e){}
  const fn=new URL(request.url).pathname.split('/').pop();
  const db=env.DB;
  if(!db)return json({error:'D1 binding DB missing'},500);
  try{
    await db.prepare(`CREATE TABLE IF NOT EXISTS mx_state(mission TEXT PRIMARY KEY,visible INTEGER,locked INTEGER,hint TEXT)`).run();
    await db.prepare(`CREATE TABLE IF NOT EXISTS mx_featured(id INTEGER PRIMARY KEY,data TEXT)`).run();
    let feat={}; try{feat=JSON.parse((await db.prepare(`SELECT data FROM mx_featured WHERE id=1`).first())?.data||'{}')}catch(e){}
    const featOn=feat.show&&feat.mission;
    if(fn==='mx_admin_featured'){
      if(!await isAdmin(b.key))return json({error:'Wrong password'},403);
      if(b.save){ const t=(v,n)=>String(v||'').trim().slice(0,n);
        feat={mission:t(b.save.mission,40),show:!!b.save.show,live:!!b.save.live,unlock:t(b.save.unlock,60),title:t(b.save.title,32),desc:t(b.save.desc,140),badges:t(b.save.badges,80)};
        await db.prepare(`INSERT OR REPLACE INTO mx_featured VALUES(1,?1)`).bind(JSON.stringify(feat)).run(); }
      return json({featured:feat});
    }
    if(fn==='mx_hidden'||fn==='mx_admin_set'){
      if(fn==='mx_admin_set'){
        if(!await isAdmin(b.key))return json({error:'Wrong password'},403);
        if(b.mission)await db.prepare(`INSERT OR REPLACE INTO mx_state VALUES(?1,?2,?3,?4)`).bind(b.mission,b.visible?1:0,b.locked&&!b.visible?1:0,b.locked&&!b.visible?String(b.hint||'').slice(0,200):'').run();
      }
      const hidden=[],locked={};
      for(const r of (await db.prepare(`SELECT * FROM mx_state`).all()).results){ if(r.locked)locked[r.mission]=r.hint; else if(!r.visible)hidden.push(r.mission); }
      if(fn==='mx_admin_set'||!featOn)return json({hidden,locked});
      // the featured game follows its own switch: off = locked for everyone, on = open
      const i=hidden.indexOf(feat.mission); if(i>=0)hidden.splice(i,1);
      if(feat.live)delete locked[feat.mission]; else locked[feat.mission]=feat.unlock||'Coming soon';
      return json({hidden,locked,featured:feat});
    }
    if(b.p_mission){ const r=await db.prepare(`SELECT visible FROM mx_state WHERE mission=?1`).bind(b.p_mission).first(); const f=featOn&&b.p_mission===feat.mission; if(f?!feat.live:r&&!r.visible)return json({error:'Mission not available'},403); }
    if(fn==='mx_admin_stats'){
      if(!await isAdmin(b.key))return json({error:'Wrong password'},403);
      await setup(db); return json(await adminStats(db));
    }
    if(fn==='mx_log'){
      const player=String(b.p_player||'').slice(0,40), mission=String(b.p_mission||'').slice(0,40);
      if(!player||!mission)return json({error:'Missing data'},400);
      const start=b.p_event==='start', crashed=!start&&!!b.p_crashed, score=start||crashed?0:Math.max(0,Math.min(1000,b.p_score|0));
      await setup(db);
      await db.prepare(`INSERT INTO mx_days VALUES(${TODAY},?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(day,player,mission) DO UPDATE SET tries=tries+excluded.tries,landed=landed+excluded.landed,crashed=crashed+excluded.crashed,beaten=beaten+excluded.beaten,best=max(best,excluded.best)`)
        .bind(player,mission,start?1:0,!start&&!crashed?1:0,crashed?1:0,!start&&!crashed&&b.p_won?1:0,score).run();
      return json({ok:true});
    }
    if(fn.endsWith('_board'))await setup(db);
    if(fn==='mx_check_name'){
      const r=await db.prepare(`SELECT 1 x FROM mx_pilots WHERE lower(name)=lower(trim(?1)) AND player<>?2`).bind(b.p_name||'',b.p_player||'').first();
      return json({exists:!!r});
    }
    if(fn==='mx_set_pilot'){
      const r=await db.prepare(`SELECT 1 x FROM mx_pilots WHERE lower(name)=lower(trim(?1)) AND player<>?2`).bind(b.p_name||'',b.p_player||'').first();
      if(r)return json({exists:true});
      await db.prepare(`INSERT INTO mx_pilots(player,name,country_code) VALUES(?1,trim(?2),?3) ON CONFLICT(player) DO UPDATE SET name=excluded.name,country_code=excluded.country_code`).bind(b.p_player,b.p_name,b.p_country||'').run();
      return json({ok:true});
    }
    if(fn==='mx_mission_land'){
      await db.prepare(`INSERT INTO mx_scores(player,mission,best,tries) VALUES(?1,?2,?3,1) ON CONFLICT(player,mission) DO UPDATE SET best=max(mx_scores.best,excluded.best),tries=mx_scores.tries+1`).bind(b.p_player,b.p_mission,b.p_score|0).run();
      return json({ok:true});
    }
    if(fn==='mx_mission_board')return json(await board(db,b.p_player,b.p_mission));
    if(fn==='mx_overall_board')return json(await board(db,b.p_player,null));
    return json({ok:true}); // fly/report_crashes etc: accepted, not stored
  }catch(e){return json({error:String(e&&e.message||e)},500)}
}


// ---- download guard ----
const PUBLIC=/^\/(s\.png|favicon\.png|manifest\.webmanifest|assets\/(icon-192|icon-512|logo)\.png)$/; // link previews and install icons
const PREVIEW=/facebookexternalhit|Facebot|Twitterbot|WhatsApp|TelegramBot|Discordbot|LinkedInBot|Slackbot|Googlebot|bingbot/i;
async function serveFile(request,env){
  const url=new URL(request.url), path=url.pathname, h=request.headers;
  if(PUBLIC.test(path))return env.ASSETS.fetch(request);
  const page=path==='/'||path.endsWith('.html')||!path.split('/').pop().includes('.');
  // real browsers send these headers; plain curl, wget and most downloader apps don't
  if(page?h.get('Sec-Fetch-Mode')==='navigate':h.get('Sec-Fetch-Site')==='same-origin')return env.ASSETS.fetch(request);
  if(path==='/'&&PREVIEW.test(h.get('User-Agent')||'')){ // title and share image only, never the game
    const html=await (await env.ASSETS.fetch(new Request(url.origin+'/'))).text();
    const tags=(html.match(/<title>[^<]*<\/title>|<meta [^>]*(property="og:|name="twitter:|name="description")[^>]*>/g)||[]).join('');
    return new Response('<!doctype html><meta charset="utf-8">'+tags,{headers:{'Content-Type':'text/html;charset=utf-8'}});
  }
  return new Response('Play MAYDAY X in your browser.',{status:403,headers:{'Cache-Control':'no-store'}});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    return serveFile(request, env);
  }
};
