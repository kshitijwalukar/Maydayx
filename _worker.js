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
// ---- daily challenge, leaderboards and gift totals ----
const OK=[R => R.td.fpm < 150,R => Math.abs(R.td.x) <= 5,R => R.td.fpm < 150 && Math.abs(R.td.x) <= 5,R => Math.abs(R.err) <= 3 && R.td.fpm < 150 && Math.abs(R.td.x) <= 5,R => Math.abs(R.err) <= 5,R => R.td.fpm < 350,R => R.td.fpm < 200 && Math.abs(R.td.x) <= 3,R => Math.abs(R.err) <= 15,R => R.td.fpm < 250,() => true,R => Math.abs(R.err) <= 3,R => R.td.d >= 300 && R.td.d <= 480,R => R.td.d <= 600];
const DAYS=[[1658,0,0,0,3600],[1481,0,0,1,3509],[1959,0,0,2,3813],[800,[150,350],0,3,950],[1589,0,0,1,3658],[290,[24,40],[70,8,60],4,300],[1279,0,0,5,3400],[1100,0,0,6,4000],[1000,0,0,7,3633],[1842,0,0,7,3661],[1903,0,0,8,2134],[1100,0,0,0,2281],[1288,0,0,1,3290],[1290,0,0,9,2797],[1749,0,0,10,4260],[1578,0,0,1,3509],[1646,0,0,11,3813],[1454,0,0,5,1700],[1364,0,0,12,3658],[1000,0,0,7,3458],[1291,0,0,7,3400],[2078,0,0,8,4000],[1810,0,0,0,3633],[1433,0,0,1,3661],[1901,0,0,9,2134],[1174,0,0,10,2281],[1326,0,0,1,3290],[1100,0,0,11,2797],[1869,0,0,5,4260],[1609,0,0,12,3509],[1000,0,0,7,3813],[1458,0,0,7,1700],[1450,0,0,8,3658],[1785,0,0,0,3458],[1578,0,0,1,3400],[1553,0,0,9,4000],[1309,0,0,10,3633],[1468,0,0,1,3661],[1888,0,0,11,2134],[1177,0,0,5,2281],[1397,0,0,12,3290],[1000,0,0,7,2797],[1830,0,0,7,4260],[1348,0,0,8,3509],[1546,0,0,0,3813],[1442,0,0,1,1700],[1572,0,0,9,3658],[1584,0,0,10,3458],[1582,0,0,1,3400],[1998,0,0,11,4000],[1542,0,0,5,3633],[1502,0,0,12,3661],[1000,0,0,7,2134],[1100,0,0,7,2281],[1418,0,0,8,3290],[1275,0,0,0,2797],[2079,0,0,1,4260],[1268,0,0,9,3509],[1632,0,0,10,3813],[1408,0,0,1,1700],[1461,0,0,11,3658],[1385,0,0,5,3458],[1460,0,0,12,3400],[1000,0,0,7,4000],[1880,0,0,7,3633],[1811,0,0,8,3661],[1884,0,0,0,2134],[1182,0,0,1,2281],[1196,0,0,9,3290],[1183,0,0,10,2797],[1568,0,0,1,4260],[1477,0,0,11,3509],[1660,0,0,5,3813],[1426,0,0,12,1700],[1000,0,0,7,3658],[1726,0,0,7,3458],[1647,0,0,8,3400],[1533,0,0,0,4000],[1519,0,0,1,3633],[1875,0,0,9,3661],[1844,0,0,10,2134],[1165,0,0,1,2281],[1348,0,0,11,3290],[1149,0,0,5,2797],[2070,0,0,12,4260],[1000,0,0,7,3509],[1843,0,0,7,3813],[1451,0,0,8,1700],[1816,0,0,0,3658],[1303,0,0,1,3458],[1517,0,0,9,3400],[1938,0,0,10,4000],[1332,0,0,1,3633],[1753,0,0,11,3661],[1890,0,0,5,2134],[1100,0,0,12,2281],[1000,0,0,7,3290],[1197,0,0,7,2797],[1914,0,0,8,4260],[1592,0,0,0,3509],[1942,0,0,1,3813],[1434,0,0,9,1700],[1560,0,0,10,3658],[1538,0,0,1,3458],[1360,0,0,11,3400],[1527,0,0,5,4000],[1609,0,0,12,3633],[1000,0,0,7,3661],[1873,0,0,7,2134],[1100,0,0,8,2281],[1474,0,0,0,3290],[1444,0,0,1,2797],[2160,0,0,9,4260],[1632,0,0,10,3509],[1532,0,0,1,3813],[1451,0,0,11,1700],[1567,0,0,5,3658],[1605,0,0,12,3458],[1000,0,0,7,3400],[1931,0,0,7,4000],[1576,0,0,8,3633],[1764,0,0,0,3661],[1854,0,0,1,2134],[1100,0,0,9,2281],[1303,0,0,10,3290],[1211,0,0,1,2797],[1940,0,0,11,4260],[1481,0,0,5,3509],[1385,0,0,12,3813],[1000,0,0,7,1700],[1656,0,0,7,3658],[1729,0,0,8,3458],[1643,0,0,0,3400],[1584,0,0,1,4000],[1502,0,0,9,3633],[1371,0,0,10,3661],[1861,0,0,1,2134],[1100,0,0,11,2281],[1368,0,0,5,3290],[1195,0,0,12,2797],[1000,0,0,7,4260],[1797,0,0,7,3509],[1435,0,0,8,3813],[1463,0,0,0,1700],[1744,0,0,1,3658],[1696,0,0,9,3458],[1243,0,0,10,3400],[1948,0,0,1,4000],[1592,0,0,11,3633],[1430,0,0,5,3661],[1895,0,0,12,2134],[1000,0,0,7,2281],[1668,0,0,7,3290],[1100,0,0,8,2797],[2178,0,0,0,4260],[1446,0,0,1,3509],[1461,0,0,9,3813],[1421,0,0,10,1700],[1874,0,0,1,3658],[1682,0,0,11,3458],[1468,0,0,5,3400],[1515,0,0,12,4000],[1000,0,0,7,3633],[1367,0,0,7,3661],[1866,0,0,8,2134],[1100,0,0,0,2281],[1303,0,0,1,3290],[1100,0,0,9,2797],[1632,0,0,10,4260],[1476,0,0,1,3509],[1656,0,0,11,3813],[1456,0,0,5,1700],[1471,0,0,12,3658],[1000,0,0,7,3458],[1629,0,0,7,3400],[1799,0,0,8,4000],[1411,0,0,0,3633],[1418,0,0,1,3661],[1897,0,0,9,2134],[1100,0,0,10,2281],[1469,0,0,1,3290],[1346,0,0,11,2797],[1563,0,0,5,4260],[1771,0,0,12,3509],[1000,0,0,7,3813],[1402,0,0,7,1700],[1459,0,0,8,3658],[1331,0,0,0,3458],[1253,0,0,1,3400],[1676,0,0,9,4000],[1337,0,0,10,3633],[1849,0,0,1,3661],[1880,0,0,11,2134],[1100,0,0,5,2281],[1522,0,0,12,3290],[1000,0,0,7,2797],[1967,0,0,7,4260],[1385,0,0,8,3509],[1948,0,0,0,3813],[1401,0,0,1,1700],[1746,0,0,9,3658],[1434,0,0,10,3458],[1609,0,0,1,3400],[1600,0,0,11,4000],[1345,0,0,5,3633],[1387,0,0,12,3661],[1000,0,0,7,2134],[1140,0,0,7,2281],[1221,0,0,8,3290],[1327,0,0,0,2797],[2039,0,0,1,4260],[1688,0,0,9,3509],[1666,0,0,10,3813],[1435,0,0,1,1700],[1735,0,0,11,3658],[1677,0,0,5,3458],[1428,0,0,12,3400],[1000,0,0,7,4000],[1435,0,0,7,3633],[1355,0,0,8,3661],[1863,0,0,0,2134],[1100,0,0,1,2281],[1535,0,0,9,3290],[1201,0,0,10,2797],[1999,0,0,1,4260],[1381,0,0,11,3509],[1795,0,0,5,3813],[1443,0,0,12,1700],[1000,0,0,7,3658],[1268,0,0,7,3458],[1697,0,0,8,3400],[1909,0,0,0,4000],[1695,0,0,1,3633],[1761,0,0,9,3661],[1880,0,0,10,2134],[1100,0,0,1,2281],[1667,0,0,11,3290],[1100,0,0,5,2797],[1624,0,0,12,4260],[1000,0,0,7,3509],[1807,0,0,7,3813],[1414,0,0,8,1700],[1838,0,0,0,3658],[1674,0,0,1,3458],[1558,0,0,9,3400],[1824,0,0,10,4000],[1874,0,0,1,3633],[1403,0,0,11,3661],[1846,0,0,5,2134],[1182,0,0,12,2281],[1000,0,0,7,3290],[1102,0,0,7,2797],[2072,0,0,8,4260],[1319,0,0,0,3509],[1464,0,0,1,3813],[1451,0,0,9,1700],[1688,0,0,10,3658],[1372,0,0,1,3458],[1476,0,0,11,3400],[1689,0,0,5,4000],[1394,0,0,12,3633],[1000,0,0,7,3661],[1893,0,0,7,2134],[1100,0,0,8,2281],[1462,0,0,0,3290],[1396,0,0,1,2797],[2212,0,0,9,4260],[1425,0,0,10,3509],[1548,0,0,1,3813],[1451,0,0,11,1700],[1556,0,0,5,3658],[1651,0,0,12,3458],[1000,0,0,7,3400],[1665,0,0,7,4000],[1837,0,0,8,3633],[1682,0,0,0,3661],[1880,0,0,1,2134],[1161,0,0,9,2281],[1372,0,0,10,3290],[1254,0,0,1,2797],[1860,0,0,11,4260],[1669,0,0,5,3509],[1892,0,0,12,3813],[1000,0,0,7,1700],[1717,0,0,7,3658],[1397,0,0,8,3458],[1627,0,0,0,3400],[1764,0,0,1,4000],[1789,0,0,9,3633],[1457,0,0,10,3661],[1887,0,0,1,2134],[1100,0,0,11,2281],[1234,0,0,5,3290],[1396,0,0,12,2797],[1000,0,0,7,4260],[1564,0,0,7,3509],[1549,0,0,8,3813],[1412,0,0,0,1700],[1607,0,0,1,3658],[1457,0,0,9,3458],[1509,0,0,10,3400],[1968,0,0,1,4000],[1673,0,0,11,3633],[1757,0,0,5,3661],[1839,0,0,12,2134],[1000,0,0,7,2281],[1525,0,0,7,3290],[1289,0,0,8,2797],[1610,0,0,0,4260],[1613,0,0,1,3509],[1412,0,0,9,3813],[1425,0,0,10,1700],[1834,0,0,1,3658],[1713,0,0,11,3458],[1768,0,0,5,3400],[1957,0,0,12,4000],[1000,0,0,7,3633],[1700,0,0,7,3661],[1850,0,0,8,2134],[1136,0,0,0,2281],[1448,0,0,1,3290],[1142,0,0,9,2797],[1969,0,0,10,4260],[1398,0,0,1,3509],[1610,0,0,11,3813],[1407,0,0,5,1700],[1675,0,0,12,3658],[1000,0,0,7,3458],[1279,0,0,7,3400],[1478,0,0,8,4000],[1535,0,0,0,3633],[1516,0,0,1,3661],[1880,0,0,9,2134],[1100,0,0,10,2281],[1601,0,0,1,3290],[1102,0,0,11,2797],[1784,0,0,5,4260],[1525,0,0,12,3509],[1000,0,0,7,3813],[1419,0,0,7,1700],[1360,0,0,8,3658],[1380,0,0,0,3458],[1239,0,0,1,3400],[1714,0,0,9,4000],[1836,0,0,10,3633],[1453,0,0,1,3661],[1902,0,0,11,2134],[1112,0,0,5,2281],[1268,0,0,12,3290],[1000,0,0,7,2797],[2115,0,0,7,4260],[1689,0,0,8,3509],[1958,0,0,0,3813],[1441,0,0,1,1700],[1610,0,0,9,3658],[1584,0,0,10,3458],[1763,0,0,1,3400],[2028,0,0,11,4000],[1376,0,0,5,3633],[1650,0,0,12,3661],[1000,0,0,7,2134],[1100,0,0,7,2281],[1363,0,0,8,3290],[1167,0,0,0,2797],[1677,0,0,1,4260],[1686,0,0,9,3509],[1629,0,0,10,3813],[1433,0,0,1,1700],[1527,0,0,11,3658],[1329,0,0,5,3458],[1709,0,0,12,3400],[1000,0,0,7,4000],[1646,0,0,7,3633],[1842,0,0,8,3661],[1836,0,0,0,2134],[1100,0,0,1,2281],[1644,0,0,9,3290],[1158,0,0,10,2797],[1878,0,0,1,4260],[1553,0,0,11,3509],[1910,0,0,5,3813],[1445,0,0,12,1700],[1000,0,0,7,3658],[1746,0,0,7,3458],[1439,0,0,8,3400],[1907,0,0,0,4000],[1774,0,0,1,3633],[1374,0,0,9,3661],[1876,0,0,10,2134],[1100,0,0,1,2281],[1688,0,0,11,3290],[1409,0,0,5,2797],[2180,0,0,12,4260],[1000,0,0,7,3509],[1794,0,0,7,3813],[1469,0,0,8,1700],[1405,0,0,0,3658],[1565,0,0,1,3458],[1278,0,0,9,3400],[1927,0,0,10,4000]]; // per day: stop line, landing zone, stop fall-off, challenge, runway length
const LAUNCH=Date.UTC(2026,11,21,18,30), today=()=>Math.max(1,Math.floor((Date.now()-LAUNCH)/864e5)+1);
const DAILY=new Set(['fly','past_fly','land','past_land','report_crashes','track','past_track','day_board','day_me','day_ace','totals']);
export function score(day,fpm,x,dist,err){
  const [,tz,fall,k]=DAYS[day-1], cl=v=>Math.max(0,Math.min(1,v)), drop=(v,b,w,p)=>Math.pow(cl(1-(v-b)/(w-b)),p||1);
  const [z0,z1]=tz||[300,500], [fs,fc,fz]=fall||[120,20,400], out=dist<z0?z0-dist:dist>z1?dist-z1:0;
  return Math.round(280*drop(fpm,60,700)+240*drop(Math.abs(err),.5,fs,1.5)+160*drop(Math.abs(x),.3,fc)+120*drop(out,0,fz)+(OK[k]({td:{fpm,x,d:dist},err})?200:0));
}
async function dailySetup(db){
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS mx_flights(id TEXT PRIMARY KEY,player TEXT,day INTEGER,past INTEGER,started INTEGER,used INTEGER DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS mx_daily(day INTEGER,player TEXT,best INTEGER,board INTEGER,tries INTEGER DEFAULT 0,landed INTEGER DEFAULT 0,beaten INTEGER DEFAULT 0,PRIMARY KEY(day,player))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS mx_pilots(player TEXT PRIMARY KEY,name TEXT,country_code TEXT)`)
  ]);
}
// rank, best and tries of one player on one day (board = best score flown on the day itself)
async function dayMe(db,day,player){
  const m=await db.prepare(`SELECT d.board,d.tries,p.name FROM mx_daily d LEFT JOIN mx_pilots p ON p.player=d.player WHERE d.day=? AND d.player=?`).bind(day,player).first();
  if(!m||m.board==null)return null;
  const r=await db.prepare(`SELECT COUNT(*)+1 AS rank FROM mx_daily d JOIN mx_pilots p ON p.player=d.player WHERE d.day=? AND d.board>?`).bind(day,m.board).first();
  return {rank:r.rank,score:m.board,tries:m.tries,named:!!m.name};
}
const counts=(db,day)=>db.prepare(`SELECT COUNT(*) AS players,COALESCE(SUM(tries),0) AS attempts,COALESCE(SUM(beaten),0) AS beat,COALESCE(SUM(landed>0),0) AS landed FROM mx_daily WHERE day=?`).bind(day).first();
const TOTALS=`SELECT d.player,SUM(d.best) AS total,COUNT(d.best) AS n,p.name,p.country_code AS country FROM mx_daily d LEFT JOIN mx_pilots p ON p.player=d.player WHERE d.best IS NOT NULL GROUP BY d.player`;
async function totalMe(db,player){
  const m=await db.prepare(`SELECT * FROM (${TOTALS}) WHERE player=?`).bind(player).first(); if(!m)return null;
  const r=await db.prepare(`SELECT COUNT(*)+1 AS rank FROM (${TOTALS}) WHERE name IS NOT NULL AND total>?`).bind(m.total).first();
  const mine={}; for(const x of (await db.prepare(`SELECT day,best FROM mx_daily WHERE player=? AND best IS NOT NULL`).bind(player).all()).results)mine[x.day]=x.best;
  return {total:m.total,n:m.n,rank:r.rank,named:!!m.name,mine};
}
export async function daily(db,fn,b){
  await dailySetup(db);
  const player=String(b.p_player||'').slice(0,40), day=Number(b.p_day)|0, t=today();
  if(fn==='fly'||fn==='past_fly'){
    const past=fn==='past_fly';
    if(!player||day<1||day>DAYS.length||(past?day>=t+1:Math.abs(day-t)>1))return null;
    const id=crypto.randomUUID(), last=await db.prepare(`SELECT started FROM mx_flights WHERE player=? ORDER BY started DESC LIMIT 1`).bind(player).first();
    if(last&&Date.now()-last.started<2000)return null;
    await db.prepare(`INSERT INTO mx_flights VALUES(?,?,?,?,?,0)`).bind(id,player,day,past?1:0,Date.now()).run();
    if(!past)await db.prepare(`INSERT INTO mx_daily(day,player,tries) VALUES(?,?,1) ON CONFLICT(day,player) DO UPDATE SET tries=tries+1`).bind(day,player).run();
    return id;
  }
  if(fn==='land'||fn==='past_land'){
    const f=await db.prepare(`SELECT * FROM mx_flights WHERE id=? AND player=?`).bind(String(b.p_flight||''),player).first();
    if(!f||!!f.past!==(fn==='past_land'))return {};
    const [fpm,x,dist,err]=[b.p_fpm,b.p_x,b.p_d,b.p_err].map(v=>typeof v==='number'?v:NaN), len=DAYS[f.day-1][4], age=Date.now()-f.started;
    // a real landing takes time and stays on the runway
    if(![fpm,x,dist,err].every(Number.isFinite)||age<22000||age>240000||fpm<0||fpm>950||Math.abs(x)>32||dist<-60||dist>len||Math.abs(err)>len)return {};
    const used=await db.prepare(`UPDATE mx_flights SET used=1 WHERE id=? AND used=0`).bind(f.id).run();
    if(!used.meta.changes)return {}; // one landing per take-off
    const s=score(f.day,fpm,x,dist,err), won=OK[DAYS[f.day-1][3]]({td:{fpm,x,d:dist},err})?1:0, board=f.past?null:s;
    await db.prepare(`INSERT INTO mx_daily(day,player,best,board,tries,landed,beaten) VALUES(?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(day,player) DO UPDATE SET best=MAX(COALESCE(mx_daily.best,0),?3),board=CASE WHEN ?4 IS NULL THEN mx_daily.board ELSE MAX(COALESCE(mx_daily.board,0),?4) END,landed=mx_daily.landed+?6,beaten=mx_daily.beaten+?7`)
      .bind(f.day,player,s,board,f.past?0:1,f.past?0:1,f.past?0:won).run();
    if(f.past)return {saved:s,me:await totalMe(db,player)};
    const c=await counts(db,f.day); return {saved:s,me:await dayMe(db,f.day,player),players:c.players,landed:c.landed};
  }
  if(fn==='day_me')return {players:(await counts(db,day)).players,me:await dayMe(db,day,player)};
  if(fn==='day_board'||fn==='day_ace'){
    const top=(await db.prepare(`SELECT p.name,p.country_code AS country,d.board AS score,d.tries,(d.player=?) AS me FROM mx_daily d JOIN mx_pilots p ON p.player=d.player WHERE d.day=? AND d.board IS NOT NULL ORDER BY d.board DESC LIMIT 10`).bind(player,day).all()).results;
    if(fn==='day_ace')return top[0]?{name:top[0].name,score:top[0].score}:null;
    const c=await counts(db,day);
    return {players:c.players,attempts:c.attempts,beat:c.beat,top:top.map((p,i)=>({...p,rank:i+1,me:!!p.me})),me:await dayMe(db,day,player)};
  }
  if(fn==='totals'){
    const top=(await db.prepare(`SELECT * FROM (${TOTALS}) WHERE name IS NOT NULL ORDER BY total DESC LIMIT 20`).all()).results;
    return {days:t,top:top.map((p,i)=>({rank:i+1,name:p.name,country:p.country,total:p.total,n:p.n,me:p.player===player})),me:await totalMe(db,player)};
  }
  return {ok:true};
}

// one mission on one day (India time)
async function dayRank(db,player,mission,yesterday){
  const day=yesterday?`date('now','+330 minutes','-1 day')`:TODAY, args=[mission||''];
  const all=(await db.prepare(`SELECT d.player,d.best AS score,d.tries,p.name,p.country_code AS country FROM mx_days d LEFT JOIN mx_pilots p ON p.player=d.player WHERE d.mission=?1 AND d.day=${day} AND d.best>0 ORDER BY d.best DESC`).bind(...args).all()).results;
  const stats=await db.prepare(`SELECT ${SUMS} FROM mx_days WHERE mission=?1 AND day=${day}`).bind(...args).first();
  const txt=n=>n===1?'1 try':n+' tries', row=(x,i)=>({rank:i+1,name:x.name,score:x.score,country:x.country,me:x.player===player,sub:txt(x.tries||1)});
  const named=all.filter(x=>x.name).map(row), mine=all.find(x=>x.player===player);
  const me=mine?named.find(x=>x.me)||{rank:named.filter(x=>x.score>mine.score).length+1,name:'You',score:mine.score,me:true,sub:txt(mine.tries||1)}:null;
  return {top:named.slice(0,10),me,stats};
}

async function handleApi(request,env){
  if(request.method==='GET'){ const u=new URL(request.url); // the game's last-try way to open a day's board
    if(u.pathname==='/api/day_board'&&env.DB){ try{return json(await daily(env.DB,'day_board',{p_day:u.searchParams.get('day')}))}catch(e){return json({error:'Server error'},500)} } }
  if(request.method!=='POST')return json({error:'POST only'},405);
  let b={}; try{b=await request.json()}catch(e){}
  const fn=new URL(request.url).pathname.split('/').pop();
  const db=env.DB;
  if(!db)return json({error:'D1 binding DB missing'},500);
  try{
    if(DAILY.has(fn))return json(await daily(db,fn,b));
    await db.prepare(`CREATE TABLE IF NOT EXISTS mx_state(mission TEXT PRIMARY KEY,visible INTEGER,locked INTEGER,hint TEXT)`).run();
    await db.prepare(`CREATE TABLE IF NOT EXISTS mx_featured(id INTEGER PRIMARY KEY,data TEXT)`).run();
    let feat={}; try{feat=JSON.parse((await db.prepare(`SELECT data FROM mx_featured WHERE id=1`).first())?.data||'{}')}catch(e){}
    const featOn=feat.show&&feat.mission;
    if(fn==='mx_gift'){
      const read=async()=>{try{return JSON.parse((await db.prepare(`SELECT data FROM mx_featured WHERE id=2`).first())?.data||'{}')}catch(e){return {}}};
      if(b.key!=null){ if(!await isAdmin(b.key))return json({error:'Wrong password'},403);
        if(b.save)await db.prepare(`INSERT OR REPLACE INTO mx_featured VALUES(2,?1)`).bind(JSON.stringify({title:String(b.save.title||'').trim().slice(0,40),date:/^\d{4}-\d\d-\d\d$/.test(b.save.date)?b.save.date:''})).run();
        return json({gift:await read()}); }
      const gift=await read(), ids=(Array.isArray(b.missions)?b.missions:[]).slice(0,80).map(String); let top=0,rank=1;
      if(gift.title&&ids.length){ try{ const sums=`SELECT SUM(best) t FROM mx_scores WHERE mission IN (${ids.map(()=>'?').join(',')}) GROUP BY player`;
        top=(await db.prepare(`SELECT MAX(t) n FROM (${sums})`).bind(...ids).first())?.n||0;
        rank=((await db.prepare(`SELECT COUNT(*) n FROM (${sums}) WHERE t>?`).bind(...ids,b.points|0).first())?.n||0)+1; }catch(e){} }
      return json({gift,top,rank});
    }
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
    if(fn.startsWith('mx_'))await db.batch([db.prepare(`CREATE TABLE IF NOT EXISTS mx_scores(player TEXT,mission TEXT,best INTEGER,tries INTEGER,PRIMARY KEY(player,mission))`),db.prepare(`CREATE TABLE IF NOT EXISTS mx_pilots(player TEXT PRIMARY KEY,name TEXT,country_code TEXT)`)]);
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
      b.p_score=Math.max(0,Math.min(1000,b.p_score|0));
      await db.prepare(`INSERT INTO mx_scores(player,mission,best,tries) VALUES(?1,?2,?3,1) ON CONFLICT(player,mission) DO UPDATE SET best=max(mx_scores.best,excluded.best),tries=mx_scores.tries+1`).bind(b.p_player,b.p_mission,b.p_score|0).run();
      return json({ok:true});
    }
    if(fn==='mx_mission_board'&&(b.p_when==='today'||b.p_when==='yesterday'))return json(await dayRank(db,b.p_player,b.p_mission,b.p_when==='yesterday'));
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
