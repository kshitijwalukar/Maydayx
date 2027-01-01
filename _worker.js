const json=(x,st=200)=>new Response(JSON.stringify(x),{status:st,headers:{'Content-Type':'application/json'}});
async function board(db,player,mission){
  let top,me=null;
  if(mission){
    top=(await db.prepare(`SELECT p.name,p.country_code AS country,s.best AS score,(s.player=?1) AS me FROM mx_scores s JOIN mx_pilots p ON p.player=s.player WHERE s.mission=?2 ORDER BY s.best DESC LIMIT 10`).bind(player,mission).all()).results;
    const mine=await db.prepare(`SELECT best FROM mx_scores WHERE player=?1 AND mission=?2`).bind(player,mission).first();
    if(mine){const r=await db.prepare(`SELECT COUNT(*)+1 AS rank FROM mx_scores WHERE mission=?1 AND best>?2`).bind(mission,mine.best).first();
      me={rank:r.rank,name:'You',score:mine.best,me:true};}
  }else{
    top=(await db.prepare(`SELECT p.name,p.country_code AS country,SUM(s.best) AS score,(s.player=?1) AS me,COUNT(*)||' flights' AS sub FROM mx_scores s JOIN mx_pilots p ON p.player=s.player GROUP BY s.player,p.name,p.country_code ORDER BY score DESC LIMIT 10`).bind(player).all()).results;
    const mine=await db.prepare(`SELECT SUM(best) AS score FROM mx_scores WHERE player=?1`).bind(player).first();
    if(mine&&mine.score!=null){const r=await db.prepare(`SELECT COUNT(*)+1 AS rank FROM (SELECT SUM(best) t FROM mx_scores GROUP BY player) WHERE t>?1`).bind(mine.score).first();
      me={rank:r.rank,name:'You',score:mine.score,me:true};}
  }
  top=top.map((x,i)=>({rank:i+1,name:x.name,score:x.score,me:!!x.me,country:x.country,...(x.sub?{sub:x.sub}:{})}));
  return {top,me};
}
async function handleApi(request,env){
  if(request.method!=='POST')return json({error:'POST only'},405);
  let b={}; try{b=await request.json()}catch(e){}
  const fn=new URL(request.url).pathname.split('/').pop();
  const db=env.DB;
  if(!db)return json({error:'D1 binding DB missing'},500);
  try{
    await db.prepare(`CREATE TABLE IF NOT EXISTS mx_state(mission TEXT PRIMARY KEY,visible INTEGER,locked INTEGER,hint TEXT)`).run();
    if(fn==='mx_hidden'||fn==='mx_admin_set'){
      if(fn==='mx_admin_set'){
        const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(b.key||''))))].map(x=>x.toString(16).padStart(2,'0')).join('');
        if(hash!=='54a3831c345c6d35ec25e54046933d1e623eda66140c56d424a782010469742d')return json({error:'Wrong password'},403);
        if(b.mission)await db.prepare(`INSERT OR REPLACE INTO mx_state VALUES(?1,?2,?3,?4)`).bind(b.mission,b.visible?1:0,b.locked&&!b.visible?1:0,b.locked&&!b.visible?String(b.hint||'').slice(0,200):'').run();
      }
      const hidden=[],locked={};
      for(const r of (await db.prepare(`SELECT * FROM mx_state`).all()).results){ if(r.locked)locked[r.mission]=r.hint; else if(!r.visible)hidden.push(r.mission); }
      return json({hidden,locked});
    }
    if(b.p_mission){ const r=await db.prepare(`SELECT visible FROM mx_state WHERE mission=?1`).bind(b.p_mission).first(); if(r&&!r.visible)return json({error:'Mission not available'},403); }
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    return env.ASSETS.fetch(request);
  }
};
