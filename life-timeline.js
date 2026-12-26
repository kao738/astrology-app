/* ==========================================================================
   life-timeline.js — 人生年表
   生年月日から学校の節目を自動で並べ、できごとを足して、その時のトランジットを検証する。
   依存（index.html本体）：CD, calcPlanet, toJD, planetHouse, drawChart, getAspect系の定数, circDiff,
     calcTransitScore, getTransitInterp, findEphLunations, setTransitParts, getTransitJD, updateTransit ほか
   データは localStorage（KEY）に「生年月日」ごとに保存。外部には送らない。
   ========================================================================== */
const LifeTimeline = (() => {
  const $ = id => document.getElementById(id);
  const KEY = 'hoshiyomi_life_v1';
  const YEAR = 365.25;

  // ---- 設定・文言（ここを直接編集） ----
  const PATHS = [['jh','中学卒業まで'],['hs','高校卒業まで'],['junior','短大・専門卒（2年）'],['univ','4年制大学卒'],['master','大学院（修士）修了']];
  // 種類：[id, 表示名, 印, コメントから種類を推測する言葉]
  const CATS = [
    ['weather','天候・災害','🌀',/台風|地震|震災|津波|大雪|豪雪|大雨|豪雨|洪水|水害|噴火|竜巻|落雷|停電|猛暑|冷夏|災害/],
    ['move','引っ越し・転校','🏠',/引っ?越|転校|転居|移住|上京|転入/],
    ['family','家族・結婚','💞',/結婚|離婚|出産|妊娠|誕生|生まれ|入籍|婚約|父|母|祖父|祖母|兄|姉|弟|妹|息子|娘|子ども|死去|他界|亡くな/],
    ['work','仕事','💼',/就職|転職|退職|入社|独立|起業|開業|昇進|異動|仕事|バイト/],
    ['health','健康','🌿',/病気|入院|手術|怪我|けが|骨折|事故|通院|診断/],
    ['school','学校','🎒',/入学|卒業|受験|合格|学校|部活|留学|中退/],
    ['other','その他','✦',/$^/],
  ];
  const CAT = Object.fromEntries(CATS.map(c => [c[0],c]));
  // だれにでも訪れる天体の節目：[天体, 角度, 名前, 読み方]
  const CYCLES = [
    ['Chiron',0,'キロンリターン','おおむね50歳前後に一度。古い傷やコンプレックスを、経験や人を助ける力に変えていく節目として読まれます。'],
    ['Jupiter',0,'ジュピターリターン（木星回帰）','約12年に一度。成長・拡大・可能性の節目。新しい流れの始まりとして読まれます。'],
    ['Saturn',90,'土星スクエア','約7年ごとの土星の区切り。責任や現実との調整として読まれます。'],
    ['Saturn',180,'土星オポジション','土星が生まれた時の正反対へ。自立や立場の見直しとして読まれます。'],
    ['Saturn',0,'サターンリターン（土星回帰）','約29.5年に一度。責任・成熟・人生の基盤を組み直す節目として読まれます。'],
    ['Uranus',90,'天王星スクエア','約21年ごとの天王星の区切り。これまでの枠から出たくなる時期として読まれます。'],
    ['Uranus',180,'天王星オポジション','40歳前後。生き方の方向転換として読まれます。'],
    ['Uranus',0,'ウラヌスリターン（天王星回帰）','約84年で一周。自由・変革・独立の節目として読まれます。'],
    ['Neptune',90,'海王星スクエア','40歳前後。理想と現実の見直しとして読まれます。'],
    ['Neptune',180,'海王星オポジション','80歳前後。'],
    ['Pluto',90,'冥王星スクエア','世代によって時期が大きく違う節目。深い作り直しとして読まれます。'],
  ];
  // 天体ごとのリターン：[天体, 印, 名前, 周期, テーマ, 「重なっている」とみなす日数]
  const RETURNS = [
    ['Moon','☽','ルナリターン（月）','27.3日','感情・心・安心感',1],
    ['Mercury','☿','マーキュリーリターン（水星）','約1年を目安に変動','思考・学習・情報伝達',14],
    ['Venus','♀','ヴィーナスリターン（金星）','約1年を目安に変動','愛情・美意識・価値観',14],
    ['Sun','☉','ソーラーリターン（太陽）','約1年','自己実現・年間テーマ',14],
    ['Mars','♂','マーズリターン（火星）','約2年','行動力・欲求・挑戦',30],
    ['Jupiter','♃','ジュピターリターン（木星）','約12年','成長・拡大・可能性',90],
    ['Node','☊','ドラゴンヘッド回帰','約18.6年','人とのご縁・進む方向',90],
    ['Saturn','♄','サターンリターン（土星）','約29.5年','責任・成熟・人生の基盤',180],
    ['Chiron','⚷','キロンリターン','約50年','傷と癒し・経験を力に変える',180],
    ['Uranus','♅','ウラヌスリターン（天王星）','約84年','自由・変革・独立',180],
    ['Neptune','♆','ネプチューンリターン（海王星）','約165年','理想・精神性',0],
    ['Pluto','♇','プルートリターン（冥王星）','約248年','根本的な変容',0],
  ];
  // 一覧に並べるか選べるリターン：[設定名, 天体]
  const FAST = [['rMoon','Moon'],['rMercury','Mercury'],['rVenus','Venus'],['rMars','Mars']];
  const SYM = Object.fromEntries(RETURNS.map(x => [x[0],x[1]]));
  const SLOW = ['Jupiter','Saturn','Uranus','Neptune','Pluto'];
  const STEP = {Jupiter:12,Saturn:15,Uranus:20,Neptune:25,Pluto:30,Mercury:2,Venus:4,Mars:6,Chiron:20};
  // 誕生から何年先まで位置を計算しておくか（次のリターンを示すため、表示期間より長くとる）
  const SPAN = {Chiron:56,Uranus:90}, AHEAD = {Mercury:2,Venus:2,Mars:3,Jupiter:14,Saturn:31};
  // 生まれた直後の逆行による再通過は、リターンに数えない
  const FIRST = {Mercury:200,Venus:200,Mars:400,Chiron:8000}, GAP = {Mercury:120,Venus:120,Mars:250};
  // 日付があいまいな時は、その幅の中で大きく動いてしまう天体を外す
  const USABLE = {day:PLANETS.filter(p => p!=='Moon'),month:SLOW,season:SLOW.slice(1),year:SLOW.slice(2)};
  const orbOf = p => p==='Moon' ? 1 : SLOW.includes(p) ? 3 : 1.5;
  // 時期の言葉：[月, 日, 幅]。1〜3月は、学年で書いた時に翌年になる
  const TERMS = {'1学期':[6,1,'season'],'2学期':[10,15,'season'],'3学期':[2,10,'season'],'春休み':[3,28,'month'],'夏休み':[8,10,'month'],'冬休み':[1,1,'month'],
    '春':[4,15,'season'],'夏':[8,1,'season'],'秋':[10,15,'season'],'冬':[1,20,'season']};

  const st = {sel:null, edit:null, person:'', undo:null, lines:'tn', orb:3, srOff:0};
  let scan = null, scanNo = 0;

  // ---- 保存 ----
  function loadAll(){ try{ const o = JSON.parse(localStorage.getItem(KEY)); return o&&typeof o==='object'&&!Array.isArray(o) ? o : {}; }catch{ return {}; } }
  const blank = () => ({path:'univ',range:0,cycles:true,houses:false,points:false,wheel:'bi',sr:true,rMars:true,rVenus:false,rMercury:false,rMoon:false,homes:[],overrides:{},custom:[]});
  const data = () => ({...blank(),...loadAll()[CD.birthDate]});
  function save(patch){
    const all = loadAll(); all[CD.birthDate] = {...data(),...patch};
    try{ localStorage.setItem(KEY,JSON.stringify(all)); return true; }
    catch{ msg('保存できませんでした。ブラウザの保存容量か、プライベートモードの設定を確認してください。',true); return false; }
  }

  // ---- 日付 ----
  // できごとの時期 = {y,m,d,t:'HH:MM'か'', prec:'day'|'month'|'season'|'year', label}
  const p2 = n => String(n).padStart(2,'0');
  const esc = s => String(s).replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const birth = () => CD.birthDate.split('-').map(Number);
  const jdOf = w => { const [h,mi] = (w.t||'12:00').split(':').map(Number); return toJD(w.y,w.m,w.d,h,mi,9); };
  const nowJD = () => Date.now()/86400000+2440587.5;
  const dayText = jd => fmtDate(jd).replace(/-/g,'/');
  function when(w){
    if(w.prec==='day') return `${w.y}/${p2(w.m)}/${p2(w.d)}${w.t?' '+w.t:''}`;
    if(w.prec==='month') return `${w.y}年${w.m}月${w.label?`（${w.label}）`:''}`;
    return `${w.y}年${w.label?`（${w.label}）`:'ごろ'}`;
  }
  function ageAt(jd){
    const [y,m,d] = birth(), t = jdToJST(jd);
    return t.getUTCFullYear()-y-((t.getUTCMonth()+1)*100+t.getUTCDate()<m*100+d?1:0);
  }
  const validDay = (y,m,d) => m>=1&&m<=12&&d>=1&&d<=daysInMonth(y,m);

  // ---- 学校の初期値（4/2〜翌4/1生まれが同じ学年） ----
  function entryYear(){ const [y,m,d] = birth(); return y+(m*100+d>=402?7:6); }
  function defaults(path){
    const e = entryYear(), [by,bm,bd] = birth(), L = [];
    const add = (id,title,y,m,d) => L.push({id,title,cat:'school',date:{y,m,d,t:'',prec:'day'},auto:true});
    L.push({id:'birth',title:'誕生',cat:'family',date:{y:by,m:bm,d:bd,t:CD.solarHouse?'':CD.birthTime,prec:'day'},auto:true});
    add('es-in','小学校入学',e,4,6); add('es-out','小学校卒業',e+6,3,20);
    add('jh-in','中学校入学',e+6,4,6); add('jh-out','中学校卒業',e+9,3,12);
    if(path==='jh') return L;
    add('hs-in','高校入学',e+9,4,6); add('hs-out','高校卒業',e+12,3,1);
    if(path==='hs') return L;
    if(path==='junior'){ add('col-in','短大・専門学校入学',e+12,4,5); add('junior-out','短大・専門学校卒業',e+14,3,18); return L; }
    add('col-in','大学入学',e+12,4,5); add('univ-out','大学卒業',e+16,3,20);
    if(path==='master'){ add('ms-in','大学院入学',e+16,4,5); add('ms-out','大学院修了',e+18,3,22); }
    return L;
  }
  function events(){
    const D = data();
    const list = defaults(D.path).filter(e => !(D.overrides[e.id]||{}).hidden).map(e => e.id==='birth' ? {...e,memo:(D.overrides.birth||{}).memo||''} : {...e,memo:'',...D.overrides[e.id],changed:!!D.overrides[e.id]});
    return [...list,...D.custom].map(e => ({...e,jd:e.id==='birth'?CD.jd:jdOf(e.date)})).sort((a,b) => a.jd-b.jd);
  }

  // ---- コメント → できごと ----
  const ERA = {'昭和':1925,'平成':1988,'令和':2018,'大正':1911,S:1925,H:1988,R:2018,T:1911};
  const SCHOOL = {'小':[0,6],'中':[6,3],'高':[9,3],'大':[12,6],'短':[12,3],'専':[12,4]};
  const TERM_RE = new RegExp('^(?:の|\\s|、|,)*('+Object.keys(TERMS).join('|')+')(?:ごろ|ころ|頃)?');
  // 文の先頭から時期を読み取り {date,rest} を返す。読めなければ null
  function parsePeriod(s){
    let base = null, r = s, m;
    if((m = r.match(/^(昭和|平成|令和|大正|[SHRT])\s*(元|\d{1,2})(?=年|[\/.\-]\d)/i))){
      base = {y:ERA[m[1].toUpperCase()]+(m[2]==='元'?1:Number(m[2]))}; r = r.slice(m[0].length).replace(/^年/,'');
    }else if((m = r.match(/^(\d{4})(?:年|(?=[\/.\-]\d)|(?=\s))/))){ base = {y:Number(m[1])}; r = r.slice(m[0].length); }
    else if((m = r.match(/^(小(?:学校?)?|中(?:学校?)?|高等学校|高校?|大学?|短大|専門学校|専門)の?\s*([1-6一二三四五六])\s*(?:年生|年)?/))){
      const [off,max] = SCHOOL[m[1][0]], n = '一二三四五六'.indexOf(m[2])+1||Number(m[2]);
      if(n>max) return null;
      base = {sy:entryYear()+off+n-1,label:`${m[1][0]}${n}`}; r = r.slice(m[0].length);
    }else if((m = r.match(/^(年長|年中|年少)/))){ base = {sy:entryYear()-{年長:1,年中:2,年少:3}[m[1]],label:m[1]}; r = r.slice(m[0].length); }
    else if((m = r.match(/^(\d{1,3})[歳才]/))){ base = {age:Number(m[1]),label:`${m[1]}歳`}; r = r.slice(m[0].length); }
    if(!base) return null;
    r = r.replace(/^(?:のころ|の頃|ごろ|ころ|頃|のとき|の時|時|とき)(?=[にの、,:\s]|\d|[春夏秋冬])/,'');
    const [by,bm,bd] = birth();
    // 学年・年齢で書いた時は、月から西暦を決める
    const yearFor = (mo,d) => base.y||(base.sy!==undefined ? (mo>=4?base.sy:base.sy+1) : by+base.age+(mo*100+d>=bm*100+bd?0:1));
    let w = null;
    if((m = r.match(/^(?:の|\s|、|,)*(\d{1,2})月(?:(\d{1,2})日|(上旬|中旬|下旬))?/))||(base.y&&(m = r.match(/^[\/.\-](\d{1,2})(?:[\/.\-](\d{1,2}))?(?!\d)/)))){
      const mo = Number(m[1]), d = m[2] ? Number(m[2]) : {上旬:5,中旬:15,下旬:25}[m[3]]||15, y = yearFor(mo,d);
      if(!validDay(y,mo,d)) return null;
      w = {y,m:mo,d,t:'',prec:m[2]?'day':'month',label:m[2]?'':[base.label,m[3]].filter(Boolean).join('・')}; r = r.slice(m[0].length);
      let t;
      if(m[2]&&(t = r.match(/^\s*(?:の)?(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分)?)/))&&Number(t[1])<24&&Number(t[2]||t[3]||0)<60){ w.t = `${p2(t[1])}:${p2(t[2]||t[3]||0)}`; r = r.slice(t[0].length); }
    }else if((m = r.match(TERM_RE))){
      const [mo,d,prec] = TERMS[m[1]], season = m[1].length===1;
      w = {y:yearFor(mo,d),m:mo,d,t:'',prec,label:[base.label,m[1]+(season?'ごろ':'')].filter(Boolean).join('・')}; r = r.slice(m[0].length);
    }else if(base.y) w = {y:base.y,m:7,d:1,t:'',prec:'year',label:''};
    else if(base.sy!==undefined) w = {y:base.sy,m:10,d:1,t:'',prec:'year',label:base.label};
    else{ const x = new Date(Date.UTC(by+base.age,bm-1+6,Math.min(bd,28))); w = {y:x.getUTCFullYear(),m:x.getUTCMonth()+1,d:x.getUTCDate(),t:'',prec:'year',label:base.label+'のころ'}; }
    r = r.replace(/^(?:ごろ|ころ|頃)/,'').replace(/^(?:には|に|は|の)?[\s、,:]*/,'').replace(/[。\s]+$/,'');
    return {date:w,rest:r};
  }
  const catOf = t => (CATS.find(c => c[3].test(t))||CAT.other)[0];
  // 1行 → {error} / {override:id,date} / {event}
  function parseLine(line){
    const s = line.normalize('NFKC').replace(/^[\s・*●○\-]+/,'').replace(/(小学|中学)(?=(?:入学|卒業))/,'$1校').trim();
    for(const e of defaults(data().path)){
      if(e.id==='birth'||!s.startsWith(e.title)) continue;
      const r = s.slice(e.title.length).replace(/^\s*(?:は|を|が|:|、)?\s*/,'');
      const md = r.match(/^(\d{1,2})(?:月|\/)(\d{1,2})日?(.*)$/);
      const p = md ? (validDay(e.date.y,Number(md[1]),Number(md[2]))?{date:{y:e.date.y,m:Number(md[1]),d:Number(md[2]),t:'',prec:'day'},rest:md[3]}:null) : parsePeriod(r);
      if(p&&/^(?:に変更|に|です|でした|だった)?[。\s]*$/.test(p.rest)) return {override:e.id,date:p.date};
    }
    const p = parsePeriod(s);
    if(!p) return {error:'時期が読み取れません'};
    if(!p.rest) return {error:'できごとの内容がありません'};
    if(jdOf(p.date)<CD.jd-1) return {error:'生まれる前の日付です'};
    const same = defaults(data().path).find(e => e.id!=='birth'&&e.title===p.rest);
    if(same) return {override:same.id,date:p.date};
    return {event:{title:p.rest,date:p.date,cat:catOf(p.rest),memo:''}};
  }
  const newId = () => 'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  function addComments(){
    const D = data(), overrides = {...D.overrides}, custom = [...D.custom], left = [], errs = [];
    let n = 0, last = null;
    $('lifeComment').value.split('\n').forEach(line => {
      if(!line.trim()) return;
      const r = parseLine(line);
      if(r.error){ left.push(line); errs.push(`「${line.trim()}」：${r.error}`); return; }
      if(r.override){ overrides[r.override] = {...overrides[r.override],date:r.date,hidden:false}; last = r.override; }
      else{ last = newId(); custom.push({...r.event,id:last}); }
      n++;
    });
    if(!n&&!errs.length){ msg('できごとを書いてから押してください。',true); return; }
    if(n&&!save({overrides,custom})) return;
    $('lifeComment').value = left.join('\n');
    msg([n?`${n}件を年表に反映しました。`:'',errs.length?errs.join('／')+'。例：「小5の8月 引っ越し」のように、時期を先頭に書いてください。':''].filter(Boolean).join(' '),errs.length>0);
    render(); if(last&&n===1) select(last);
  }

  // ---- 天体の動き（誕生〜20年後を一度だけ計算して使い回す） ----
  const lonOf = (p,jd) => p==='Chiron' ? Chiron.lon(jd) : p==='Node' ? SkyEvents.calcMeanNodeLon(jd) : calcPlanet(p,jd);
  function startScan(){
    const no = ++scanNo, a = CD.jd, b = nowJD()+21*YEAR, S = {a,b,pos:{},ready:false};
    scan = S;
    const todo = [...SLOW,'Mars','Venus','Mercury','Chiron'];
    (function next(){
      if(no!==scanNo) return;
      const p = todo.shift();
      if(!p){ S.ready = true; render(); return; }
      const v = []; const stop = Math.max(b+(AHEAD[p]||0)*YEAR,a+(SPAN[p]||0)*YEAR)+STEP[p];
      for(let t=a;t<stop;t+=STEP[p]){ const x = lonOf(p,t); if(x===null) break; v.push(x); }
      S.pos[p] = v; setTimeout(next,0);
    })();
  }
  // 天体pが黄経targetを通る瞬間（符号つきの差で見るので0°・180°も拾える）
  function crossings(p,target,from,to){
    const v = scan.pos[p], s = STEP[p], out = [];
    if(!v) return out;
    const i0 = Math.max(0,Math.floor((from-scan.a)/s)), i1 = Math.min(v.length-1,Math.ceil((to-scan.a)/s));
    for(let i=i0;i<i1;i++){
      const x = circDiff(v[i],target), y = circDiff(v[i+1],target);
      if((x<0)===(y<0)||Math.abs(x)>90) continue;
      let lo = scan.a+i*s, hi = lo+s;
      for(let k=0;k<22;k++){ const m = (lo+hi)/2; if((circDiff(lonOf(p,m),target)<0)===(x<0)) lo = m; else hi = m; }
      if(hi>=from&&hi<=to) out.push(hi);
    }
    return out;
  }
  const targets = (deg,ang) => ang===0||ang===180 ? [deg+ang] : [deg+ang,deg-ang];
  // 逆行で行き来する通過を1つの節目にまとめる
  function group(jds,gap = 550){ const g = []; jds.forEach(j => { const l = g[g.length-1]; if(l&&j-l[l.length-1]<gap) l.push(j); else g.push([j]); }); return g; }
  const natalPoints = () => ({...CD.pos,...(CD.solarHouse?{}:{AC:CD.houses[0],MC:CD.houses[9]})});
  const nName = n => PNAMES[n]||n;
  // ドラゴンヘッド（平均交点）は後ろ向きに約18.6年で一周する。[半周の回数, 日時]
  function nodeTurns(end){
    const n0 = SkyEvents.calcMeanNodeLon(CD.jd), out = [];
    for(let k=1;;k++){
      let t = CD.jd+k*3399.19;
      for(let i=0;i<6;i++) t += circDiff(SkyEvents.calcMeanNodeLon(t),n0+k*180)/0.0529538;
      if(t>end) return out;
      out.push([k,t]);
    }
  }
  // 月が生まれた時の位置に戻る、tに一番近い瞬間
  function moonNear(t){ for(let i=0;i<12;i++){ const d = circDiff(CD.pos.Moon,calcPlanet('Moon',t)); t += d/13.176; if(Math.abs(d)<1e-6) break; } return t; }
  function moonReturns(end){
    if(scan.moon&&scan.moon.end>=end) return scan.moon.v.filter(t => t<=end);
    const v = []; for(let t=moonNear(CD.jd+27.32);t<=end;t=moonNear(t+27.32)) v.push(t);
    scan.moon = {end,v}; return v;
  }
  // 天体pのリターンのうち、jdの直前と直後。今まさにその瞬間ならnowに入れる
  function around(p,jd){
    let L;
    if(p==='Sun'){ const n = solarIndex(jd+0.01); L = [n-1,n,n+1].filter(k => k>0).map(solarJD); }
    else if(p==='Moon'){ const t = moonNear(jd); L = [moonNear(t-27.32),t,moonNear(t+27.32)].filter(x => x>CD.jd+20); }
    else if(p==='Node') L = nodeTurns(jd+7000).filter(x => x[0]%2===0).map(x => x[1]);
    else{ const c = scan.ret||(scan.ret = {}); L = c[p]||(c[p] = crossings(p,lonOf(p,CD.jd),CD.jd+(FIRST[p]||2*YEAR),Infinity)); }
    const now = L.find(t => Math.abs(t-jd)<0.01);
    return {now,prev:L.filter(t => t<jd-0.01).pop(),next:L.find(t => t>jd+0.01)};
  }
  const span = d => d<1 ? `${Math.round(d*24)}時間` : d<60 ? `${Math.round(d)}日` : d<730 ? `${Math.round(d/30.44)}か月` : `${(d/YEAR).toFixed(1)}年`;
  function renderReturns(e,jd){
    if(!scan||!scan.ready){ $('lifeReturns').innerHTML = '<div class="hcard-p">計算中…</div>'; return; }
    const prec = e.sky||e.id==='birth' ? 'day' : e.date.prec, wide = SPREAD[prec];
    $('lifeReturns').innerHTML = RETURNS.map(([p,sym,name,period,theme,near]) => {
      const head = `${sym}&#xFE0E; ${name}`, foot = `<small>${period}・${theme}</small>`;
      if(p==='Neptune'||p==='Pluto'){
        const go = ((calcPlanet(p,jd)-CD.pos[p])%360+360)%360;
        return `<div class="hcard-p">${head}　一生のうちには訪れません（${jd-CD.jd<YEAR?'':`この時は一周の約${Math.round((go>350?0:go)/3.6)}%。`}一周が長いため）${foot}</div>`;
      }
      if((p==='Moon'&&prec!=='day')||(prec==='year'&&near<=30)) return `<div class="hcard-p">${head}　時期に幅があるため判定していません${foot}</div>`;
      if(p==='Chiron'&&!scan.pos.Chiron.length) return '';
      const a = around(p,jd), day = t => dayText(t)+(p==='Moon'&&!CD.solarHouse?' '+jdToLocalHM(t,9):'');
      const hit = a.now!==undefined||[a.prev,a.next].some(t => t!==undefined&&Math.abs(t-jd)<=near&&wide<=Math.max(near,1)+2);
      const txt = a.now!==undefined ? '<b>ちょうどこの時</b>' : [a.prev!==undefined?`前回 ${day(a.prev)}（${span(jd-a.prev)}前）`:'前回なし',a.next!==undefined?`次回 ${day(a.next)}（${span(a.next-jd)}後）`:''].filter(Boolean).join('　');
      return `<div class="hcard-p${hit?' life-hit':''}">${head}${hit&&a.now===undefined?'　<b>重なっています</b>':''}<br>${txt}${foot}</div>`;
    }).join('');
  }
  function skyRows(D,end){
    if(!scan||!scan.ready) return [];
    const key = [end|0,D.cycles,D.houses,D.points,...FAST.map(f => D[f[0]])].join(); if(scan.key===key) return scan.rows;
    const out = [], from = CD.jd+2*YEAR;
    const add = (p,target,title,note,kind) => group(crossings(p,target,from,end)).forEach(g => out.push({id:`sky-${kind}-${p}-${target.toFixed(2)}-${Math.round(g[0])}`,sky:true,p,title,note,jd:g[0],passes:g}));
    if(D.cycles) CYCLES.filter(c => scan.pos[c[0]].length).forEach(([p,ang,name,note]) => targets(lonOf(p,CD.jd),ang).forEach(t => add(p,t,name,note,'c'+ang)));
    if(D.houses) SLOW.slice(1).forEach(p => CD.houses.forEach((c,i) => add(p,c,`${PNAMES[p]}が第${i+1}ハウスへ`,`${HOUSE_INFO[i][0]}：${HOUSE_INFO[i][1]}`,'h')));
    if(D.points){
      const N = natalPoints();
      ['Sun','Moon','AC','MC'].filter(n => n in N&&!(n==='Moon'&&CD.solarHouse)).forEach(n => SLOW.slice(1).forEach(p => MAJOR_ASPECTS.filter(a => [0,90,180].includes(a.ang)).forEach(a =>
        targets(N[n],a.ang).forEach(t => add(p,t,`${PNAMES[p]} ${a.sym} ネイタル${nName(n)}`,PNAMES[n]?getTransitInterp(p,n,a):`${PNAMES[p]}が${n}に${a.name}。`,`p${n}${a.ang}`)))));
    }
    if(D.cycles) nodeTurns(end).forEach(([k,t]) => out.push({id:`sky-node-${k}`,sky:true,p:'Node',title:k%2?'ドラゴンヘッドの折り返し（半周）':'ドラゴンヘッド回帰',
      note:k%2?'約18.6年周期のちょうど半分。これまでの流れを見直す時期として読まれます。':'約18.6年に一度。人とのご縁や進む方向が切り替わる節目として読まれます。',jd:t,passes:[t]}));
    FAST.forEach(([k,p]) => {
      if(!D[k]) return;
      const R = RETURNS.find(x => x[0]===p), note = `周期は${R[3]}。テーマは${R[4]}。`;
      const gs = p==='Moon' ? moonReturns(end).map(t => [t]) : group(crossings(p,CD.pos[p],CD.jd+FIRST[p],end),GAP[p]);
      gs.forEach((g,i) => out.push({id:`ret-${p}-${i+1}`,sky:true,p,title:R[2],note,jd:g[0],passes:g}));
    });
    scan.key = key; return scan.rows = out;
  }

  // ---- ソーラーリターン（太陽が生まれた時の位置に戻る瞬間の図。次の誕生日までの1年を読む） ----
  const SUN_YEAR = 365.24219, SR_ORB = 8;
  const SR_AXES = [[0,'AC'],[9,'MC'],[6,'DC'],[3,'IC']];
  // 幅のある時期が、次の誕生日をまたぐかどうかの判定に使う日数
  const SPREAD = {day:0.5,month:16,season:46,year:184};
  let _sj = {who:'',m:{}};
  function solarJD(n){
    if(n<=0) return CD.jd;
    if(_sj.who!==CD.jd) _sj = {who:CD.jd,m:{}};
    return _sj.m[n]||(_sj.m[n] = calcSolarJD(n));
  }
  function calcSolarJD(n){
    let t = CD.jd+n*SUN_YEAR;
    for(let i=0;i<8;i++){ const d = circDiff(CD.pos.Sun,calcPlanet('Sun',t)); t += d/0.9856; if(Math.abs(d)<1e-7) break; }
    return t;
  }
  function solarIndex(jd){
    let n = Math.max(0,Math.floor((jd-CD.jd)/SUN_YEAR));
    while(solarJD(n+1)<=jd) n++;
    while(n>0&&solarJD(n)>jd) n--;
    return n;
  }
  // 住んでいた場所。{id,date,name,lat,lon} は引っ越した日から、{n,…}（v15.1までの形）は n歳の誕生日から、{id,only:n,…} は n歳の1年だけ使う
  const homeKey = h => h.id||'n'+h.n;
  const homeSpan = w => w.prec==='day' ? [toJD(w.y,w.m,w.d,0,0,9),toJD(w.y,w.m,w.d,24,0,9)] : w.prec==='month' ? [toJD(w.y,w.m,1,0,0,9),toJD(w.y,w.m,daysInMonth(w.y,w.m),24,0,9)] : [toJD(w.y,1,1,0,0,9),toJD(w.y,12,31,24,0,9)];
  function homes(){
    const all = data().homes, L = all.filter(h => !h.only).map(h => { const [from,to] = h.date ? homeSpan(h.date) : [solarJD(h.n)-1e-4,0]; return {...h,from,to:h.date&&h.date.prec!=='day'?to:0}; }).sort((a,b) => a.from-b.from);
    const H = [{birth:true,name:CD.birthPlace,lat:CD.lat,lon:CD.lon,from:-Infinity,to:0},...L];
    H.only = Object.fromEntries(all.filter(h => h.only).map(h => [h.only,h]));
    return H;
  }
  const homeAt = (H,n) => n<=0 ? H[0] : H.only[n]||H.filter(h => h.from<=solarJD(n)).pop();
  const homeText = h => h.birth ? '生まれた場所' : h.only ? `${h.only}歳の1年だけ` : h.date ? `${when(h.date)}〜` : `${h.n}歳の誕生日〜`;
  // 引っ越しの月・年の中に誕生日があると、引っ越しの前か後か決められない
  const homeFuzzy = (H,n) => n>0&&!H.only[n]&&H.find(h => h.to&&solarJD(n)>=h.from&&solarJD(n)<h.to);
  let _solar = {who:'',m:{}};
  function solar(n,H = homes()){
    if(_solar.who!==CD.jd) _solar = {who:CD.jd,m:{}};
    const h = homeAt(H,n), key = [n,h.lat,h.lon,CD.solarHouse].join();
    if(_solar.m[key]) return {..._solar.m[key],home:h};
    const jd = solarJD(n), pos = {}; PLANETS.forEach(p => pos[p] = calcPlanet(p,jd));
    const houses = CD.solarHouse ? null : calcHouses(jd,h.lat,h.lon), ang = [];
    if(houses) PLANETS.forEach(p => SR_AXES.forEach(([i,ax]) => { const o = diffAbs(pos[p],houses[i]); if(o<=SR_ORB) ang.push({p,ax,o}); }));
    ang.sort((a,b) => a.o-b.o);
    _solar.m[key] = {n,jd,pos,houses,ang};
    return {..._solar.m[key],home:h};
  }
  const signOf = deg => SIGNS[degToSDD(deg).si];
  const solarText = S => S.houses ? `AC ${signOf(S.houses[0])}・太陽 第${planetHouse(S.pos.Sun,S.houses)}ハウス${S.ang.length?'・'+S.ang.map(a => `${PNAMES[a.p]}が${a.ax}`).join('、'):''}` : `月 ${signOf(S.pos.Moon)}`;
  function solarRows(D,end){
    if(!D.sr) return [];
    const H = homes(), out = [];
    for(let n=1;;n++){
      const jd = solarJD(n); if(jd>end) break;
      out.push({id:`sr-${n}`,sky:true,sr:n,p:'Sun',title:'ソーラーリターン',memo:solarText(solar(n,H)),jd,passes:[jd]});
    }
    return out;
  }
  const ageOf = e => e.sr||ageAt(e.jd);

  // その日時の、ネイタルへのアスペクト（狭いオーブ）。強い順
  function contacts(jd,planets){
    const N = natalPoints(), out = [];
    planets.forEach(t => {
      const a = calcPlanet(t,jd), b = calcPlanet(t,jd+0.25);
      Object.keys(N).forEach(n => {
        if(n==='Moon'&&CD.solarHouse) return; // 時刻不明だと月は最大で±7°ほどずれる
        MAJOR_ASPECTS.forEach(asp => {
          const o = Math.abs(diffAbs(a,N[n])-asp.ang);
          if(o<=orbOf(t)) out.push({t,n,asp,o,near:Math.abs(diffAbs(b,N[n])-asp.ang)<o,score:calcTransitScore(t,PNAMES[n]?n:'Sun',asp,o*3)});
        });
      });
    });
    return out.sort((x,y) => y.score-x.score);
  }
  const usable = e => e.sr ? PLANETS.filter(p => p!=='Sun'&&!(p==='Moon'&&CD.solarHouse)) : e.sky ? USABLE.day : e.date.t ? PLANETS : USABLE[e.date.prec];

  // ---- 表示：一覧 ----
  function msg(t,err,undo){ const m = $('lifeMsg'); m.textContent = t; m.classList.toggle('err',!!err); $('lifeUndo').hidden = !undo; }
  const chip = c => `<span class="abadge a-${c.asp.cls}">${PNAMES[c.t]}${c.asp.sym}${nName(c.n)}</span>`;
  const _chips = {};
  function chips(e){
    const k = [e.jd,CD.jd,CD.houses[0],e.sky||e.date.prec].join();
    return _chips[k]||(_chips[k] = contacts(e.jd,usable(e).filter(p => SLOW.includes(p))).slice(0,3).map(chip).join(' '));
  }
  let shown = [];
  function render(){
    if(!CD||!$('pane-life').classList.contains('active')) return;
    const D = data(), now = nowJD(), end = now+D.range*YEAR;
    $('lifePath').value = D.path; $('lifeRange').value = String(D.range);
    ['sr','cycles',...FAST.map(f => f[0]),'houses','points'].forEach(k => $('life-'+k).checked = D[k]);
    $('lifeWho').textContent = `${CD.birthDate.replace(/-/g,'/')} 生まれ・${CD.birthPlace}・現在${ageAt(now)}歳`;
    $('lifeSolar').hidden = !CD.solarHouse;
    $('lifeHidden').hidden = !Object.values(D.overrides).some(o => o.hidden);
    const evs = events().filter(e => !e.auto||e.jd<=end);
    const srs = solarRows(D,end);
    shown = [...evs,...srs,...skyRows(D,end)].sort((a,b) => a.jd-b.jd);
    let html = '', lastAge = null, passed = false;
    shown.forEach(e => {
      if(!passed&&e.jd>now){ html += '<div class="life-now">いま</div>'; passed = true; }
      const age = ageOf(e), c = e.sky ? null : CAT[e.cat]||CAT.other;
      html += `<button type="button" class="life-row${e.sr?' sr':e.sky?' sky':''}${st.sel===e.id?' active':''}${e.jd>now?' future':''}" data-ev="${esc(e.id)}" aria-pressed="${st.sel===e.id}">
        <span class="life-age">${age===lastAge?'':age+'歳'}</span>
        <span class="life-body"><span class="life-when">${e.sky?dayText(e.jd)+(e.passes.length>1?`　ほか${e.passes.length-1}回`:''):esc(when(e.date))+(e.auto&&!e.changed&&e.id!=='birth'?' 目安':'')}</span>
        <span class="life-title">${e.sky?SYM[e.p]+'&#xFE0E;':c[2]} ${esc(e.title)}</span>${e.memo?`<span class="life-memo">${esc(e.memo)}</span>`:''}
        ${e.sky||e.id==='birth'?'':`<span class="life-chips">${chips(e)}</span>`}</span></button>`;
      lastAge = age;
    });
    if(!passed) html += '<div class="life-now">いま</div>';
    renderHomes();
    $('lifeList').innerHTML = html;
    $('lifeCount').textContent = `できごと ${evs.length}件${scan&&scan.ready?`・天体の節目とリターン ${shown.length-evs.length-srs.length}件`:'・天体の節目を計算中…'}${srs.length?`・ソーラーリターン ${srs.length}回`:''}`;
    renderDetail();
  }

  // ---- 表示：詳細 ----
  const current = () => shown.find(e => e.id===st.sel);
  function select(id,scroll){
    if(st.sel!==id) st.srOff = 0;
    st.sel = id;
    const e = current(); if(!e){ render(); return; }
    $('lifeSrMsg').textContent = ''; if(e.sr) $('lifeSrBox').open = true;
    goTo(e.jd);
    const row = $('lifeList').querySelector(`[data-ev="${CSS.escape(id)}"]`);
    if(row){ const L = $('lifeList'); L.scrollTop += row.getBoundingClientRect().top-L.getBoundingClientRect().top-L.clientHeight/3; if(!scroll) row.focus({preventScroll:true}); }
    if(scroll&&window.innerWidth<1000) $('lifeDetail').scrollIntoView({behavior:'smooth',block:'start'});
  }
  // 画面上部のトランジット日時も同じ日時に合わせる
  function goTo(jd){
    const t = new Date(Math.round(((jd-2440587.5)*86400000+9*3600000)/60000)*60000);
    setTransitParts(t.getUTCFullYear(),t.getUTCMonth()+1,t.getUTCDate(),t.getUTCHours(),t.getUTCMinutes());
    updateTransit();
  }
  function skyNotes(jd){
    const out = [], hs = deg => CD.solarHouse ? '' : `・ネイタル第${planetHouse(deg,CD.houses)}ハウス`;
    findEphLunations(jd-30,jd+30).filter(x => x.ecl).forEach(x => {
      const deg = calcPlanet(x.q===0?'Sun':'Moon',x.jd), N = natalPoints();
      const hit = Object.keys(N).filter(n => !(n==='Moon'&&CD.solarHouse)&&(diffAbs(deg,N[n])<=3||diffAbs(deg,N[n])>=177)).map(nName);
      out.push(`<b>${x.ecl}</b>　${dayText(x.jd)}　${posText(deg)}${hs(deg)}${hit.length?`<small>ネイタルの${hit.join('・')}と3°以内の軸上</small>`:''}`);
    });
    if(scan&&scan.ready) SLOW.forEach(p => { for(let k=0;k<12;k++) crossings(p,k*30,jd-60,jd+60).forEach(j => { const s = degToSDD(calcPlanet(p,j+0.5)).si; out.push(`<b>${PNAMES[p]}が${elSpan(s,SIGNS[s])}へ移動</b>　${dayText(j)}`); }); });
    SLOW.forEach((a,i) => SLOW.slice(i+1).forEach(b => MAJOR_ASPECTS.forEach(x => { const o = Math.abs(diffAbs(calcPlanet(a,jd),calcPlanet(b,jd))-x.ang); if(o<=2) out.push(`<b>${PNAMES[a]} ${x.sym} ${PNAMES[b]}</b>　${x.name}・オーブ${o.toFixed(1)}°`); })));
    const r = PLANETS.filter(p => ltDirectionAt(p,jd)==='R');
    out.push(`逆行中：${r.length?r.map(p => PNAMES[p]).join('・'):'なし'}`);
    return out;
  }
  function drawWheel(tp){
    const S = data().wheel==='tri' ? solar(yearOf(current(),getTransitJD())) : null;
    const w = $('lifeDetail').clientWidth-28;
    drawChart($('lifeChart'),CD.pos,CD.houses,tp,Math.max(260,Math.min(S?760:640,w)),null,{mode:st.lines,orb:st.orb,mid:S&&{pos:S.pos,jd:S.jd,houses:S.houses,
      label:['中央 ソーラーリターン',S.n?`${S.n}歳の1年`:'生まれた年（ネイタルと同じ）',dayText(S.jd),...(CD.solarHouse?[]:[S.home.name])]}});
  }

  // ---- 三重円：ネイタル（N）× ソーラーリターン（S）× トランジット（T） ----
  // 図に出ている日時が入る年。できごとから動かした時は、動かした先の年になる
  const yearOf = (e,jd) => Math.max(0,(e.sr&&Math.abs(jd-e.jd)<0.001?e.sr:solarIndex(jd+0.001))+st.srOff);
  // S側の点。太陽は毎年ネイタルと同じ位置なので外す
  const solarPoints = S => { const o = {...S.pos}; delete o.Sun; if(CD.solarHouse) delete o.Moon; else{ o.AC = S.houses[0]; o.MC = S.houses[9]; } return o; };
  function pairs(A,B,orb,skip){
    const out = [];
    Object.keys(A).forEach(a => Object.keys(B).forEach(b => MAJOR_ASPECTS.forEach(asp => {
      const o = Math.abs(diffAbs(A[a],B[b])-asp.ang); if(o<=orb(a)&&!(skip&&skip(a,b,asp))) out.push({a,b,asp,o});
    })));
    return out.sort((x,y) => x.o-y.o);
  }
  function triple(S,jd,planets){
    const N = natalPoints(), P = solarPoints(S), T = Object.fromEntries(planets.map(p => [p,calcPlanet(p,jd)]));
    if(CD.solarHouse) delete N.Moon;
    // 土星より遠い天体は1年でほとんど動かないので、自分自身との0°は重なりに数えない
    const ts = pairs(T,P,orbOf,(a,b,x) => a===b&&x.ang===0&&SLOW.indexOf(a)>0), sn = pairs(P,N,() => 3), tn = pairs(T,N,orbOf), all = [];
    ts.forEach(x => sn.filter(y => y.a===x.b).forEach(y => { const z = tn.find(q => q.a===x.a&&q.b===y.b); if(z) all.push({t:x.a,s:x.b,n:y.b,ts:x,sn:y,tn:z,o:Math.max(x.o,y.o,z.o)}); }));
    return {ts,sn,all:all.sort((a,b) => a.o-b.o)};
  }
  // その1年のふだんの重なりの数（1週間おき52日の平均と範囲）。できごとの日が特別かどうかを比べるため
  const _usual = {};
  function usual(S,planets){
    const k = [CD.jd,CD.houses[0],S.n,S.home.lat,S.home.lon,planets.join('')].join();
    if(_usual[k]) return _usual[k];
    const v = Array.from({length:52},(_,i) => triple(S,S.jd+3.5+i*7,planets).all.length);
    return _usual[k] = {avg:v.reduce((a,b) => a+b)/52,min:Math.min(...v),max:Math.max(...v),v};
  }
  function renderTriple(e,jd){
    const on = data().wheel==='tri'; $('lifeTri').hidden = !on; if(!on) return;
    const n = yearOf(e,jd), S = solar(n), same = Math.abs(jd-S.jd)<0.01, R = triple(S,jd,usable(e));
    const pair = (x,f,g) => `<span class="abadge a-${x.asp.cls}">${f} ${nName(x.a)} ${x.asp.sym} ${g} ${nName(x.b)}</span> ${x.o.toFixed(1)}°`;
    const list = (L,f,g,none) => L.length ? `<div class="hcard-p life-pairs">${L.slice(0,12).map(x => `<span>${pair(x,f,g)}</span>`).join('')}${L.length>12?`<small>ほか${L.length-12}件</small>`:''}</div>` : `<div class="hcard-p">${none}</div>`;
    let html = '<p class="m-msg">T＝トランジット、S＝その年のソーラーリターン、N＝ネイタル。上の日時を動かすと、その年の中でいつ重なるかを探せます。</p>';
    if(!n) html += '<div class="hcard-p">最初の誕生日までは、ソーラーリターン図がネイタル図と同じです。</div>';
    else{
      html += '<h4 class="t">3つが重なる所（ずれの小さい順）</h4>'+(same?'':(u => `<div class="hcard-p">この日時は <b>${R.all.length}件</b>。この1年のふだんの日は平均${u.avg.toFixed(1)}件（${u.min}〜${u.max}件）${R.all.length>u.max*0.999&&u.max>u.min?'で、1年の中でも特に多い時です':''}。<small>重なりはふだんの日にも起きます。平均との差と、ずれの小ささを見てください。</small></div>`)(usual(S,usable(e))))+(same?'<div class="hcard-p">ソーラーリターンの瞬間なので、中央と外側は同じ位置です。できごとを選ぶか、上の日時を進めると見られます。</div>'
        : R.all.length ? R.all.slice(0,8).map(x => `<div class="hcard-p life-hit"><b>T ${nName(x.t)} × S ${nName(x.s)} × N ${nName(x.n)}</b>　ずれ最大${x.o.toFixed(1)}°<div class="life-pairs"><span>${pair(x.ts,'T','S')}</span><span>${pair(x.sn,'S','N')}</span><span>${pair(x.tn,'T','N')}</span></div></div>`).join('')+(R.all.length>8?`<div class="hcard-p"><small>ほか${R.all.length-8}件</small></div>`:'')
        : '<div class="hcard-p">この日時には、3つが同時に重なる所はありません。</div>');
      if(!same) html += '<h4 class="t">トランジット → ソーラーリターン（その年のテーマが動く時）</h4>'+list(R.ts,'T','S','狭いオーブで重なるアスペクトはありません。');
      html += '<h4 class="t">ソーラーリターン → ネイタル（その1年を通した重なり・3°以内）</h4>'+list(R.sn,'S','N','3°以内のアスペクトはありません。');
    }
    $('lifeTri').innerHTML = html;
  }
  // できごとが入っている「誕生日からの1年」のソーラーリターン図
  function renderSolar(e){
    const at = getTransitJD()||e.jd, stay = Math.abs(at-e.jd)<0.001, n = yearOf(e,at), S = solar(n), next = solarJD(n+1), H = homes();
    renderPlace(n,S);
    const time = jd => `${dayText(jd)}${CD.solarHouse?'ごろ':' '+jdToLocalHM(jd,9)}`;
    $('lifeSrHead').textContent = `${st.srOff?'':'この年の'}ソーラーリターン（${n}歳の1年）：${solarText(S)}`;
    let html = `<div class="hcard-p">${n?time(S.jd):'生まれた瞬間（ネイタル図と同じ）'} から ${dayText(next)} まで</div>`;
    const sp = e.sky||e.id==='birth' ? 0 : e.date.t ? 0 : SPREAD[e.date.prec];
    if(stay&&!st.srOff&&sp&&(next-e.jd<sp||(n&&e.jd-S.jd<sp))) html += '<div class="hcard-p"><small>できごとの時期に幅があり、誕生日の前後どちらの年に入るか決めきれません。前後の年も見比べてください。</small></div>';
    if(S.houses){
      const sh = planetHouse(S.pos.Sun,S.houses), mh = planetHouse(S.pos.Moon,S.houses), ah = planetHouse(S.houses[0],CD.houses);
      const row = (t,h) => `<div class="hcard-p"><b>${t}</b><small>${HOUSE_INFO[h-1][0]}：${HOUSE_INFO[h-1][1]}</small></div>`;
      html += row(`太陽が第${sh}ハウス（その年の中心になるテーマ）`,sh)+row(`月が${posText(S.pos.Moon)}・第${mh}ハウス（気持ちが向く場所）`,mh)
        +(n?row(`ACが${posText(S.houses[0])}・ネイタルの第${ah}ハウス（その年の入り口）`,ah):'')
        +(S.ang.length?S.ang.map(a => `<div class="hcard-p"><b>${PNAMES[a.p]}が${a.ax}のそば（${a.o.toFixed(1)}°）</b><small>${HOUSE_NATAL[a.p]}が、その年に目立ちやすい配置として読まれます。</small></div>`).join(''):`<div class="hcard-p"><small>AC・MC・DC・ICの${SR_ORB}°以内に天体はありません。</small></div>`);
    }else html += '<div class="hcard-p"><small>出生時刻が不明のため、リターンの時刻は半日ほど、月は7°ほどずれることがあります。ACとハウスは時刻で大きく変わるので表示していません。</small></div>';
    $('lifeSrText').innerHTML = html;
    $('lifeSrPrev').disabled = n<=0; $('lifeSrNow').hidden = !st.srOff;
    const fz = homeFuzzy(H,n);
    $('lifeSrPlace').hidden = CD.solarHouse||!n;
    $('lifeSrPlaceText').innerHTML = `計算した場所：<b>${esc(S.home.name)}</b>（${homeText(S.home)}）${fz?`<br>引っ越しの時期（${when(fz.date)}）の中に誕生日があるため、前後が決めきれず「${esc(S.home.name)}」で計算しています。引っ越しの月日を入れると正確になります。`:''}`;
    if(!$('lifeSrBox').open) return;
    const w = $('lifeDetail').clientWidth-28;
    drawChart($('lifeSrChart'),S.pos,S.houses||calcSolarHouses(S.pos.Sun),null,Math.max(260,Math.min(560,w)),{jd:S.jd,sel:null,orb:5,
      left:[n?`${n}歳のソーラーリターン`:'ネイタル',time(S.jd).split(' ')],right:[CD.solarHouse?'時刻不明':S.home.name,CD.solarHouse?['ハウスは太陽起点']:[]]});
  }

  // ---- 引っ越しの記録（ソーラーリターンの場所） ----
  const homeSay = (t,err) => { $('homeMsg').textContent = t; $('homeMsg').classList.toggle('err',!!err); };
  const homeUI = {no:0,cands:null,box:'homeCands',say:homeSay}, placeSay = (t,err) => { $('placeMsg').textContent = t; $('placeMsg').classList.toggle('err',!!err); };
  const placeUI = {no:0,cands:null,box:'placeCands',say:placeSay};
  function renderHomes(){
    const H = homes(), last = H.length-1, count = last+Object.keys(H.only).length;
    $('homeHead').textContent = `🏠 引っ越しの記録${count?`（${count}件）`:''}：ソーラーリターンの場所`;
    $('homeList').innerHTML = H.map((h,i) => {
      // この場所で迎えた誕生日（何歳から何歳まで）
      const a = h.birth ? 1 : solarIndex(h.from)+1, z = i<last ? solarIndex(H[i+1].from) : Infinity;
      const use = z<a ? '誕生日を迎えていないため、ソーラーリターンには使いません' : `${a===z?`${a}歳`:`${a}歳〜${z===Infinity?'':z+'歳'}`}のソーラーリターンに使用`;
      const n = h.to&&solarIndex(h.to)>solarIndex(h.from) ? '。誕生日と重なる時期なので、月日まで入れると正確です' : '';
      return `<div class="hcard-p"><b>${homeText(h)}　${esc(h.name)}</b>${h.birth?'':` <button type="button" class="nav-btn" data-hedit="${homeKey(h)}">直す</button> <button type="button" class="nav-btn" data-hdel="${homeKey(h)}">削除</button>`}<small>${use}${n}</small></div>`;
    }).join('')+Object.values(H.only).map(h => `<div class="hcard-p"><b>${homeText(h)}　${esc(h.name)}</b> <button type="button" class="nav-btn" data-hdel="${homeKey(h)}">削除</button><small>年表の「この時の場所」で指定</small></div>`).join('');
    const mv = events().filter(e => e.cat==='move');
    $('homeFromWrap').hidden = !mv.length;
    $('homeFrom').innerHTML = '<option value="">選ぶと日付が入ります</option>'+mv.map(e => `<option value="${esc(e.id)}">${esc(`${when(e.date)} ${e.title}`)}</option>`).join('');
  }
  function homeDate(w){ $('homeY').value = w?w.y:''; $('homeM').value = w&&(w.prec==='day'||w.prec==='month')?w.m:''; $('homeD').value = w&&w.prec==='day'?w.d:''; }
  function homeReset(){ homeUI.no++; st.homeEdit = null; homeUI.cands = null; homeDate(null); $('homePlace').value = ''; $('homeCands').innerHTML = ''; $('homeSave').textContent = '登録'; $('homeCancel').hidden = true; homeSay(''); }
  function homeEdit(key){
    const h = data().homes.find(x => homeKey(x)===key); if(!h) return;
    homeReset(); st.homeEdit = key;
    let w = h.date; if(!w){ const t = jdToJST(solarJD(h.n)); w = {y:t.getUTCFullYear(),m:t.getUTCMonth()+1,d:t.getUTCDate(),prec:'day'}; }
    homeDate(w); $('homePlace').value = h.name; $('homeSave').textContent = '変更を保存'; $('homeCancel').hidden = false; $('homeY').focus();
  }
  // 入力欄の時期。まちがいがあれば文字列（理由）を返す
  function readHomeDate(){
    const y = Number($('homeY').value), m = Number($('homeM').value), dt = $('homeD').value.trim(), d = Number(dt);
    if(!Number.isInteger(y)||y<1800||y>2200) return '引っ越した年を西暦4けたで入れてください。';
    if(dt&&!m) return '日を入れる時は、月も選んでください。';
    if(dt&&(!Number.isInteger(d)||!validDay(y,m,d))) return 'その日付は存在しません。';
    const w = {y,m:m||1,d:d||1,t:'',prec:d?'day':m?'month':'year',label:''};
    if(homeSpan(w)[1]<=CD.jd) return '生まれる前の日付です。';
    if(data().homes.some(h => h.date&&homeKey(h)!==st.homeEdit&&when(h.date)===when(w))) return '同じ時期の記録がすでにあります。一覧の「直す」から変更してください。';
    return w;
  }
  function storeHome(p){
    const w = readHomeDate(); if(typeof w==='string') return homeSay(w,true);
    if(!(Math.abs(p.lat)<=66&&Math.abs(p.lon)<=180)) return homeSay('緯度66°より北・南の場所は、ハウスを計算できません。',true);
    const old = st.homeEdit, id = old&&!/^n\d+$/.test(old) ? old : 'h'+newId();
    if(!save({homes:[...data().homes.filter(h => homeKey(h)!==old),{id,date:w,name:p.name,lat:p.lat,lon:p.lon}]})) return homeSay('保存できませんでした。',true);
    homeReset(); homeSay(`${when(w)}から「${p.name}」（北緯${p.lat.toFixed(2)}° 東経${p.lon.toFixed(2)}°）で計算します。`.replace(/北緯-/,'南緯').replace(/東経-/,'西経')); render();
  }
  function submitHome(ev){
    ev.preventDefault();
    const w = readHomeDate(); if(typeof w==='string') return homeSay(w,true);
    findPlace($('homePlace').value,homeUI,storeHome);
  }
  // 市区町村名から場所を探して pick に渡す。同じ名前が複数あれば候補のボタンを出す
  async function findPlace(raw,ui,pick){
    const q = raw.normalize('NFKC').trim(), who = st.person, no = ++ui.no;
    $(ui.box).innerHTML = ''; ui.cands = null; ui.pick = pick;
    if(!q) return ui.say('市区町村を入れてください。',true);
    const known = [...homes(),...data().homes].find(h => h.name===raw.trim()||h.name===q), c = CITIES[q.toLowerCase()]||CITIES[q.replace(/市$/,'')];
    if(known) return pick({name:known.name,lat:known.lat,lon:known.lon});
    if(c) return pick({name:q,lat:c[0],lon:c[1]});
    ui.say(`「${q}」を探しています…`);
    let L;
    try{
      const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=10&accept-language=ja&layer=address`);
      if(!res.ok) throw 0;
      L = await res.json();
    }catch{ if(no===ui.no) ui.say('地名検索につながりませんでした。近くの県庁所在地の名前なら、検索なしで使えます。',true); return; }
    if(no!==ui.no||who!==st.person) return;
    // 「府中市（広島県）」のように、都道府県つきの名前にする
    const seen = new Set(), area = L.filter(x => x.class==='boundary'||x.class==='place');
    ui.cands = (area.length?area:L).map(x => {
      const p = String(x.display_name).split(', ').filter(t => t!=='日本'&&!/^[\d-]+$/.test(t)), rest = p.slice(1).reverse().join(' ');
      return {name:rest?`${p[0]}（${rest}）`:p[0],lat:parseFloat(x.lat),lon:parseFloat(x.lon)};
    }).filter(x => !seen.has(x.name)&&seen.add(x.name));
    if(!ui.cands.length) return ui.say(`「${q}」は見つかりませんでした。「市」「町」までつけるか、都道府県名を先頭につけて試してください。`,true);
    if(ui.cands.length===1) return pick(ui.cands[0]);
    ui.say('同じ名前の場所があります。どれか選んでください。');
    $(ui.box).innerHTML = ui.cands.map((x,i) => `<button type="button" class="action-btn" data-cand="${i}">${esc(x.name)}</button>`).join('');
  }

  // ---- できごとの画面の「この時の場所」：その日時が入る1年のソーラーリターンに使う ----
  const ownPlace = (h,n) => h.only===n||(!h.only&&!h.date&&h.n===n);
  function renderPlace(n,S){
    const key = [st.person,n,S.home.name,S.home.lat].join(), off = CD.solarHouse||!n;
    if(placeUI.key!==key){ if(placeUI.n!==n||placeUI.who!==st.person) placeSay(''); placeUI.key = key; placeUI.n = n; placeUI.who = st.person; placeUI.no++; placeUI.cands = null; $('placeCands').innerHTML = ''; $('placeInput').value = S.home.name; $('placeScope').value = 'once'; }
    $('placeRow').hidden = off;
    $('placeNote').textContent = CD.solarHouse ? '出生時刻が不明のため、場所を変えても図は変わりません（ACとハウスを出していないため）。'
      : !n ? '生まれてから1歳の誕生日までは、出生地で計算します。' : `${n}歳の誕生日（${dayText(S.jd)}）からの1年のソーラーリターンを、この場所で計算します。いまは「${S.home.name}」（${homeText(S.home)}）。`;
    $('placeBack').hidden = off||!data().homes.some(h => ownPlace(h,n));
  }
  function setPlaceAt(p,n){
    if(!(Math.abs(p.lat)<=66&&Math.abs(p.lon)<=180)) return placeSay('緯度66°より北・南の場所は、ハウスを計算できません。',true);
    const once = $('placeScope').value==='once', was = solar(n), at = {name:p.name,lat:p.lat,lon:p.lon};
    if(!save({homes:[...data().homes.filter(h => !ownPlace(h,n)),once?{id:'o'+newId(),only:n,...at}:{n,...at}]})) return placeSay('保存できませんでした。',true);
    placeDone(n,was,`${n}歳${once?'の1年':'から先'}を「${p.name}」で計算しました。`);
  }
  function placeDone(n,was,text){
    const now = solar(n), ac = S => posText(S.houses[0]).replace(/<[^>]+>/g,'');
    $('lifeSrBox').open = true; placeUI.key = ''; $('placeInput').blur(); render();
    placeSay(`${text}ソーラーリターンのAC：${ac(was)}${ac(was)===ac(now)?'（変わらず）':` → ${ac(now)}`}。下のソーラーリターン図と、三重円の中央が変わります（二重円は出生地のままです）。`);
  }
  function removeHome(key){
    const D = data(), h = D.homes.find(x => homeKey(x)===key); if(!h) return;
    if(!save({homes:D.homes.filter(x => homeKey(x)!==key)})) return;
    homeReset(); st.undo = {who:CD.birthDate,homes:D.homes}; msg(`場所の記録「${h.name}」を削除しました。`,false,true); render();
  }
  function renderDetail(tp){
    const e = current(); $('lifeEmpty').hidden = !!e; $('lifeCard').hidden = !e;
    if(!e) return;
    const jd = getTransitJD(); if(!jd) return;
    const i = shown.indexOf(e), moved = Math.abs(jd-e.jd)>1/1000, own = !e.sky;
    $('lifePrev').disabled = i<=0; $('lifeNext').disabled = i>=shown.length-1;
    $('lifeTitle').textContent = e.sr?`${e.sr}歳のソーラーリターン`:e.title;
    $('lifeSub').textContent = `${e.sky?dayText(e.jd)+(e.sr?(CD.solarHouse?'ごろ':' '+jdToLocalHM(e.jd,9)):''):when(e.date)}・${ageOf(e)}歳${e.memo?'　'+e.memo:''}${e.note?'　'+e.note:''}`;
    $('lifeMoved').hidden = !moved;
    $('lifeMovedText').textContent = `図は ${dayText(jd)} ${jdToLocalHM(jd+1/86400,9)} を表示中`;
    $('lifePasses').innerHTML = e.passes&&e.passes.length>1 ? '逆行で行き来するため複数回：'+e.passes.map(j => `<button type="button" class="nav-btn" data-pass="${j}">${dayText(j)}</button>`).join(' ') : '';
    $('lifeEdit').hidden = !own; $('lifeDel').hidden = !own||e.id==='birth'; $('lifeReset').hidden = !(e.auto&&e.changed);
    $('lifeDel').textContent = e.auto ? 'この項目を隠す' : '削除';
    const tri = data().wheel==='tri'; $('lifeWheel').value = tri?'tri':'bi';
    ['ts','sn'].forEach(v => { const o = $('lifeLines').querySelector(`[value=${v}]`); o.hidden = o.disabled = !tri; });
    if(!tri&&/^(ts|sn)$/.test(st.lines)) st.lines = 'tn'; $('lifeLines').value = st.lines;
    drawWheel(tp||getTodayPos());
    renderTriple(e,jd); renderSolar(e); renderReturns(e,jd);
    if(e.id==='birth'&&!moved){ $('lifeContacts').innerHTML = '<div class="hcard-p">生まれた瞬間なので、内側と外側の天体は同じ位置です。</div>'; }
    else{
      const use = usable(e), list = contacts(jd,use), skip = PLANETS.filter(p => !use.includes(p));
      const N = natalPoints();
      $('lifeContacts').innerHTML = (list.length?list.map(c => {
        const ex = SLOW.includes(c.t)&&scan&&scan.ready ? targets(N[c.n],c.asp.ang).flatMap(t => crossings(c.t,t,jd-400,jd+400)).sort((a,b) => a-b) : [];
        return `<div class="hcard-p">${chip(c)} オーブ${c.o.toFixed(1)}°・${c.near?'近づく途中':'離れる途中'}${ex.length?`・ぴったりの日 ${ex.map(dayText).join('、')}`:''}<small>${PNAMES[c.n]?getTransitInterp(c.t,c.n,c.asp):`${PNAMES[c.t]}が${c.n==='AC'?'AC（自分・環境の入り口）':'MC（社会での立場）'}に${c.asp.name}。`}</small></div>`;
      }).join(''):'<div class="hcard-p">狭いオーブで重なるアスペクトはありません。</div>')
      +(own&&e.date.prec!=='day'?`<div class="hcard-p"><small>日付に幅があるため、その間に大きく動く${skip.map(p => PNAMES[p]).join('・')}は外しています。</small></div>`:e.sr?'<div class="hcard-p"><small>太陽は毎年同じ位置に戻るため外しています。</small></div>':skip.length?'<div class="hcard-p"><small>月は1日で約13°動くため、時刻を入れた時だけ表示します。</small></div>':'');
    }
    $('lifeHouses').innerHTML = CD.solarHouse ? '<div class="hcard-p">出生時刻が不明のため、ハウスは判定していません。</div>'
      : SLOW.map(p => { const deg = calcPlanet(p,jd), h = planetHouse(deg,CD.houses); return `<div class="hcard-p">${PSYM[p]}&#xFE0E; ${PNAMES[p]}　${posText(deg)}　第${h}ハウス「${HOUSE_INFO[h-1][0]}」<small>${HOUSE_TRANSIT[p]}</small></div>`; }).join('');
    $('lifeSky').innerHTML = skyNotes(jd).map(s => `<div class="hcard-p">${s}</div>`).join('');
  }

  // ---- 入力フォーム ----
  const SEASON_M = ['春','夏','秋','冬'];
  function openForm(e){
    st.edit = e ? e.id : null;
    const w = e&&e.date, b = e&&e.id==='birth';
    $('lifeFormTitle').textContent = e ? `「${e.title}」を編集` : 'できごとを追加';
    $('lfTitle').value = e?e.title:''; $('lfCat').value = e?e.cat:'other'; $('lfMemo').value = e?e.memo||'':'';
    $('lfY').value = w?w.y:'';
    const s = w&&w.prec==='season' ? SEASON_M.find(x => (w.label||'').includes(x+'ごろ')) : '';
    $('lfM').value = !w||w.prec==='year' ? '' : s||(w.prec==='season'?'':w.m);
    $('lfD').value = w&&w.prec==='day'?w.d:''; $('lfT').value = w&&w.t||'';
    ['lfTitle','lfCat','lfY','lfM','lfD','lfT'].forEach(id => $(id).disabled = !!b||(id==='lfCat'&&!!(e&&e.auto)));
    st.form0 = formDate(); $('lifeForm').hidden = false; $('lfErr').textContent = '';
    $('lifeForm').scrollIntoView({behavior:'smooth',block:'center'}); $(b?'lfMemo':'lfTitle').focus({preventScroll:true});
  }
  const formDate = () => ['lfY','lfM','lfD','lfT'].map(id => $(id).value).join('|');
  function submitForm(ev){
    ev.preventDefault();
    const err = t => { $('lfErr').textContent = t; }, D = data();
    const old = st.edit&&events().find(e => e.id===st.edit), memo = $('lfMemo').value.trim();
    if(st.edit==='birth'){ if(save({overrides:{...D.overrides,birth:{memo}}})) closeForm(); return; }
    const title = $('lfTitle').value.trim(); if(!title) return err('できごとの名前を入れてください。');
    let date;
    if(old&&formDate()===st.form0) date = old.date;
    else{
      const y = Number($('lfY').value), M = $('lfM').value, d = Number($('lfD').value)||0, t = $('lfT').value;
      if(!Number.isInteger(y)||y<1800||y>2200) return err('年は西暦4けたで入れてください。');
      if(d&&!Number(M)) return err('日を入れる時は、月も選んでください。');
      if(t&&!d) return err('時刻を入れる時は、日も入れてください。');
      if(TERMS[M]) date = {y,m:TERMS[M][0],d:TERMS[M][1],t:'',prec:'season',label:M+'ごろ'};
      else if(!M) date = {y,m:7,d:1,t:'',prec:'year',label:''};
      else{
        if(d&&!validDay(y,Number(M),d)) return err('その日付は存在しません。');
        date = {y,m:Number(M),d:d||15,t,prec:d?'day':'month',label:''};
      }
      // 生まれた年だけの入力（代表日が誕生日より前になる）は受け付ける
      if(jdOf(date)<CD.jd-1&&!(date.prec!=='day'&&date.y===birth()[0])) return err('生まれる前の日付です。');
    }
    let id = st.edit, ok;
    if(old&&old.auto) ok = save({overrides:{...D.overrides,[id]:{title,date,memo}}});
    else{
      const item = {id:id||newId(),title,cat:!old&&$('lfCat').value==='other'?catOf(title):$('lfCat').value,date,memo}; id = item.id;
      ok = save({custom:old?D.custom.map(c => c.id===id?item:c):[...D.custom,item]});
    }
    if(!ok) return err('保存できませんでした。');
    msg(old?'変更しました。':'追加しました。'); closeForm(id);
  }
  function closeForm(id){ $('lifeForm').hidden = true; st.edit = null; render(); if(id) select(id); }
  function removeCurrent(){
    const e = current(), D = data(); if(!e||e.sky) return;
    st.undo = {who:CD.birthDate,overrides:D.overrides,custom:D.custom};
    const ok = e.auto ? save({overrides:{...D.overrides,[e.id]:{...D.overrides[e.id],hidden:true}}}) : save({custom:D.custom.filter(c => c.id!==e.id)});
    if(!ok) return;
    st.sel = null; $('lifeForm').hidden = true; msg(`「${e.title}」を${e.auto?'隠しました':'削除しました'}。`,false,true); render();
  }

  // ---- 書き出し・読み込み ----
  function csv(){
    const q = s => String(s).replace(/"/g,'""');
    downloadCSV(`life-${CD.birthDate}.csv`,[['時期','年齢','種類','できごと','メモ','ネイタルへの主なアスペクト','その年のソーラーリターン'],...shown.map(e => [e.sky?e.passes.map(dayText).join('・'):when(e.date),ageOf(e),e.sr?'ソーラーリターン':e.sky?'天体の節目':(CAT[e.cat]||CAT.other)[1],e.title,e.memo||e.note||'',
      e.sky||e.id==='birth'?'':contacts(e.jd,usable(e)).slice(0,6).map(c => `${PNAMES[c.t]}${c.asp.name}${nName(c.n)}(${c.o.toFixed(1)}°)`).join('・'),e.sky?'':(n => `${n}歳：${solarText(solar(n))}`)(solarIndex(e.jd))].map(q))]);
  }
  function backup(){
    const u = URL.createObjectURL(new Blob([JSON.stringify({app:'hoshiyomi-life',version:1,people:loadAll()},null,1)],{type:'application/json'}));
    const a = document.createElement('a'); a.href = u; a.download = `hoshiyomi-life-${dayText(nowJD()).replace(/\//g,'-')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u),1000);
  }
  const okDate = w => w&&['y','m','d'].every(k => Number.isInteger(w[k]))&&validDay(w.y,w.m,w.d)&&USABLE[w.prec]&&/^(\d\d:\d\d)?$/.test(w.t||'');
  async function restore(file){
    try{
      const j = JSON.parse(await file.text()); if(j.app!=='hoshiyomi-life'||!j.people) throw 0;
      const all = loadAll(); let n = 0;
      Object.entries(j.people).forEach(([k,v]) => {
        if(!/^\d{4}-\d\d-\d\d$/.test(k)||!v||!Array.isArray(v.custom)) return;
        const mine = {...blank(),...all[k]}, add = v.custom.filter(c => c&&/^[\w-]+$/.test(c.id)&&typeof c.title==='string'&&okDate(c.date));
        const ov = Object.fromEntries(Object.entries(v.overrides||{}).filter(([,o]) => o&&(!o.date||okDate(o.date))));
        const hs = (Array.isArray(v.homes)?v.homes:[]).filter(h => h&&(h.only?Number.isInteger(h.only)&&h.only>0&&/^\w+$/.test(h.id):h.date?okDate(h.date)&&/^\w+$/.test(h.id):Number.isInteger(h.n)&&h.n>0)&&typeof h.name==='string'&&Math.abs(h.lat)<=66&&Math.abs(h.lon)<=180);
        all[k] = {...mine,homes:[...mine.homes.filter(h => !hs.some(x => homeKey(x)===homeKey(h))),...hs],path:PATHS.some(p => p[0]===v.path)?v.path:mine.path,overrides:{...mine.overrides,...ov},custom:[...mine.custom.filter(c => !add.some(x => x.id===c.id)),...add]};
        n++;
      });
      if(!n) throw 0;
      localStorage.setItem(KEY,JSON.stringify(all)); msg(`${n}人分の年表を読み込みました。`); render();
    }catch{ msg('読み込めませんでした。この画面の「バックアップ保存」で作ったファイルを選んでください。',true); }
  }

  // トランジット日時・チャートが変わるたびに index.html の renderAll から呼ばれる
  function onUpdate(tp){
    const who = [CD.birthDate,CD.jd,CD.houses.join()].join();
    if(who!==st.person){
      if(!st.person.startsWith(CD.birthDate)){ st.sel = null; st.undo = null; $('lifeComment').value = ''; msg(''); }
      st.person = who; $('lifeForm').hidden = true; homeReset(); scan = null; scanNo++;
    }
    if(!$('pane-life').classList.contains('active')) return;
    if(!scan){ startScan(); render(); return; }
    document.querySelectorAll('#lifeList .life-row').forEach(b => { const on = b.dataset.ev===st.sel; b.classList.toggle('active',on); b.setAttribute('aria-pressed',on); });
    renderDetail(tp);
  }

  (function init(){
    $('lifePath').innerHTML = PATHS.map(([v,t]) => `<option value="${v}">${t}</option>`).join('');
    $('lfCat').innerHTML = CATS.map(c => `<option value="${c[0]}">${c[2]} ${c[1]}</option>`).join('');
    $('lfM').innerHTML = '<option value="">不明</option>'+Array.from({length:12},(_,i) => `<option value="${i+1}">${i+1}月</option>`).join('')+SEASON_M.map(s => `<option value="${s}">${s}ごろ</option>`).join('');
    document.querySelector('[data-tab="life"]').addEventListener('click',() => { if(!CD) return; if(!scan) startScan(); render(); });
    $('lifePath').addEventListener('change',e => { save({path:e.target.value}); render(); });
    $('lifeRange').addEventListener('change',e => { save({range:Number(e.target.value)}); render(); });
    ['sr','cycles',...FAST.map(f => f[0]),'houses','points'].forEach(k => $('life-'+k).addEventListener('change',e => { save({[k]:e.target.checked}); render(); }));
    $('lifeAddComment').addEventListener('click',addComments);
    $('lifeAdd').addEventListener('click',() => openForm(null));
    $('lifeForm').addEventListener('submit',submitForm);
    $('lfCancel').addEventListener('click',() => closeForm());
    $('lifeList').addEventListener('click',e => { const b = e.target.closest('[data-ev]'); if(b) select(b.dataset.ev,true); });
    $('lifePrev').addEventListener('click',() => { const e = shown[shown.indexOf(current())-1]; if(e) select(e.id); });
    $('lifeNext').addEventListener('click',() => { const e = shown[shown.indexOf(current())+1]; if(e) select(e.id); });
    $('lifeBack').addEventListener('click',() => goTo(current().jd));
    $('lifePasses').addEventListener('click',e => { const b = e.target.closest('[data-pass]'); if(b) goTo(Number(b.dataset.pass)); });
    $('lifeEdit').addEventListener('click',() => openForm(current()));
    $('lifeDel').addEventListener('click',removeCurrent);
    $('lifeReset').addEventListener('click',() => { const id = st.sel, o = {...data().overrides}; delete o[id]; if(save({overrides:o})){ msg('初期値に戻しました。'); render(); select(id); } });
    $('lifeUndo').addEventListener('click',() => { const u = st.undo; if(u&&u.who===CD.birthDate){ const {who,...old} = u; if(save(old)) msg('元に戻しました。'); } st.undo = null; render(); });
    $('lifeHidden').addEventListener('click',() => { const o = Object.fromEntries(Object.entries(data().overrides).map(([k,v]) => [k,{...v}])); Object.keys(o).forEach(k => { delete o[k].hidden; if(!Object.keys(o[k]).length) delete o[k]; }); if(save({overrides:o})) msg('隠した項目を戻しました。'); render(); });
    $('lifeLines').insertAdjacentHTML('beforeend','<option value="ts">トランジット → ソーラーリターン</option><option value="sn">ソーラーリターン → ネイタル</option>');
    $('lifeWheel').addEventListener('change',e => { save({wheel:e.target.value}); renderDetail(); });
    $('lifeLines').addEventListener('change',e => { st.lines = e.target.value; renderDetail(); });
    $('lifeOrb').addEventListener('change',e => { st.orb = Number(e.target.value); renderDetail(); });
    const cities = Object.keys(CITIES).filter(k => !/^[a-z ]+$/.test(k)); $('lifeCities').innerHTML = cities.map(c => `<option value="${c}">`).join('');
    const shift = d => { st.srOff = d&&st.srOff+d; $('lifeSrMsg').textContent = ''; renderDetail(); };
    $('lifeSrPrev').addEventListener('click',() => shift(-1)); $('lifeSrNext').addEventListener('click',() => shift(1)); $('lifeSrNow').addEventListener('click',() => shift(0));
    $('lifeSrBox').addEventListener('toggle',() => { if(CD&&current()) renderSolar(current()); });
    $('homeM').innerHTML = '<option value="">不明</option>'+Array.from({length:12},(_,i) => `<option value="${i+1}">${i+1}月</option>`).join('');
    $('lifeSrOpen').addEventListener('click',() => { $('homeBox').open = true; $('homeBox').scrollIntoView({behavior:'smooth',block:'start'}); });
    $('homeForm').addEventListener('submit',submitHome);
    $('homeCancel').addEventListener('click',homeReset);
    $('homeFrom').addEventListener('change',e => { const x = events().find(v => v.id===e.target.value); if(x) homeDate(x.date); });
    $('homeCands').addEventListener('click',e => { const b = e.target.closest('[data-cand]'); if(b&&homeUI.cands) storeHome(homeUI.cands[b.dataset.cand]); });
    $('placeForm').addEventListener('submit',e => { e.preventDefault(); const n = placeUI.n; findPlace($('placeInput').value,placeUI,p => setPlaceAt(p,n)); });
    $('placeCands').addEventListener('click',e => { const b = e.target.closest('[data-cand]'); if(b&&placeUI.cands) placeUI.pick(placeUI.cands[b.dataset.cand]); });
    $('placeInput').addEventListener('focus',e => e.target.select());
    $('placeBack').addEventListener('click',() => { const n = placeUI.n, was = solar(n); if(save({homes:data().homes.filter(h => !ownPlace(h,n))})) placeDone(n,was,`指定を取り消し、「${solar(n).home.name}」に戻しました。`); });
    $('homeList').addEventListener('click',e => { const a = e.target.closest('[data-hedit]'), b = e.target.closest('[data-hdel]'); if(a) homeEdit(a.dataset.hedit); if(b) removeHome(b.dataset.hdel); });
    $('lifeCsv').addEventListener('click',csv);
    $('lifeBackup').addEventListener('click',backup);
    $('lifeRestore').addEventListener('click',() => $('lifeFile').click());
    $('lifeFile').addEventListener('change',e => { const f = e.target.files[0]; if(f) restore(f); e.target.value = ''; });
    window.addEventListener('resize',() => { if(CD&&$('pane-life').classList.contains('active')&&current()){ drawWheel(getTodayPos()); renderSolar(current()); } });
  })();

  return {homes,homeAt,triple,usual,solar,solarJD,solarIndex,around,onUpdate,parseLine,events,crossings,skyRows,contacts,select,state:st,get scan(){return scan;}};
})();
