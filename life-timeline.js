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
    ['Jupiter',0,'木星回帰','約12年に一度。木星が生まれた時の位置に戻る。広がりや新しい流れの始まりとして読まれます。'],
    ['Saturn',90,'土星スクエア','約7年ごとの土星の区切り。責任や現実との調整として読まれます。'],
    ['Saturn',180,'土星オポジション','土星が生まれた時の正反対へ。自立や立場の見直しとして読まれます。'],
    ['Saturn',0,'土星回帰','約29年に一度。人生の土台を組み直す節目として読まれます。'],
    ['Uranus',90,'天王星スクエア','約21年ごとの天王星の区切り。これまでの枠から出たくなる時期として読まれます。'],
    ['Uranus',180,'天王星オポジション','40歳前後。生き方の方向転換として読まれます。'],
    ['Uranus',0,'天王星回帰','約84年で一周。'],
    ['Neptune',90,'海王星スクエア','40歳前後。理想と現実の見直しとして読まれます。'],
    ['Neptune',180,'海王星オポジション','80歳前後。'],
    ['Pluto',90,'冥王星スクエア','世代によって時期が大きく違う節目。深い作り直しとして読まれます。'],
  ];
  const SLOW = ['Jupiter','Saturn','Uranus','Neptune','Pluto'];
  const STEP = {Jupiter:12,Saturn:15,Uranus:20,Neptune:25,Pluto:30};
  // 日付があいまいな時は、その幅の中で大きく動いてしまう天体を外す
  const USABLE = {day:PLANETS.filter(p => p!=='Moon'),month:SLOW,season:SLOW.slice(1),year:SLOW.slice(2)};
  const orbOf = p => p==='Moon' ? 1 : SLOW.includes(p) ? 3 : 1.5;
  // 時期の言葉：[月, 日, 幅]。1〜3月は、学年で書いた時に翌年になる
  const TERMS = {'1学期':[6,1,'season'],'2学期':[10,15,'season'],'3学期':[2,10,'season'],'春休み':[3,28,'month'],'夏休み':[8,10,'month'],'冬休み':[1,1,'month'],
    '春':[4,15,'season'],'夏':[8,1,'season'],'秋':[10,15,'season'],'冬':[1,20,'season']};

  const st = {sel:null, edit:null, person:'', undo:null, lines:'tn', orb:3};
  let scan = null, scanNo = 0;

  // ---- 保存 ----
  function loadAll(){ try{ const o = JSON.parse(localStorage.getItem(KEY)); return o&&typeof o==='object'&&!Array.isArray(o) ? o : {}; }catch{ return {}; } }
  const blank = () => ({path:'univ',range:0,cycles:true,houses:false,points:false,overrides:{},custom:[]});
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
  const dayText = jd => fmtDate(jd+9/24).replace(/-/g,'/');
  function when(w){
    if(w.prec==='day') return `${w.y}/${p2(w.m)}/${p2(w.d)}${w.t?' '+w.t:''}`;
    if(w.prec==='month') return `${w.y}年${w.m}月${w.label?`（${w.label}）`:''}`;
    return `${w.y}年${w.label?`（${w.label}）`:'ごろ'}`;
  }
  function ageAt(jd){
    const [y,m,d] = birth(), t = jdToDate(jd+9/24);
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
  function startScan(){
    const no = ++scanNo, a = CD.jd, b = nowJD()+21*YEAR, S = {a,b,pos:{},ready:false};
    scan = S;
    const todo = [...SLOW];
    (function next(){
      if(no!==scanNo) return;
      const p = todo.shift();
      if(!p){ S.ready = true; render(); return; }
      const v = []; for(let t=a;t<b+STEP[p];t+=STEP[p]) v.push(calcPlanet(p,t));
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
      for(let k=0;k<22;k++){ const m = (lo+hi)/2; if((circDiff(calcPlanet(p,m),target)<0)===(x<0)) lo = m; else hi = m; }
      if(hi>=from&&hi<=to) out.push(hi);
    }
    return out;
  }
  const targets = (deg,ang) => ang===0||ang===180 ? [deg+ang] : [deg+ang,deg-ang];
  // 逆行で行き来する通過を1つの節目にまとめる
  function group(jds){ const g = []; jds.forEach(j => { const l = g[g.length-1]; if(l&&j-l[l.length-1]<550) l.push(j); else g.push([j]); }); return g; }
  const natalPoints = () => ({...CD.pos,...(CD.solarHouse?{}:{AC:CD.houses[0],MC:CD.houses[9]})});
  const nName = n => PNAMES[n]||n;
  function skyRows(D,end){
    if(!scan||!scan.ready) return [];
    const key = [end|0,D.cycles,D.houses,D.points].join(); if(scan.key===key) return scan.rows;
    const out = [], from = CD.jd+2*YEAR;
    const add = (p,target,title,note,kind) => group(crossings(p,target,from,end)).forEach(g => out.push({id:`sky-${kind}-${p}-${target.toFixed(2)}-${Math.round(g[0])}`,sky:true,p,title,note,jd:g[0],passes:g}));
    if(D.cycles) CYCLES.forEach(([p,ang,name,note]) => targets(CD.pos[p],ang).forEach(t => add(p,t,name,note,'c'+ang)));
    if(D.houses) SLOW.slice(1).forEach(p => CD.houses.forEach((c,i) => add(p,c,`${PNAMES[p]}が第${i+1}ハウスへ`,`${HOUSE_INFO[i][0]}：${HOUSE_INFO[i][1]}`,'h')));
    if(D.points){
      const N = natalPoints();
      ['Sun','Moon','AC','MC'].filter(n => n in N&&!(n==='Moon'&&CD.solarHouse)).forEach(n => SLOW.slice(1).forEach(p => MAJOR_ASPECTS.filter(a => [0,90,180].includes(a.ang)).forEach(a =>
        targets(N[n],a.ang).forEach(t => add(p,t,`${PNAMES[p]} ${a.sym} ネイタル${nName(n)}`,PNAMES[n]?getTransitInterp(p,n,a):`${PNAMES[p]}が${n}に${a.name}。`,`p${n}${a.ang}`)))));
    }
    scan.key = key; return scan.rows = out;
  }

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
  const usable = e => e.sky ? USABLE.day : e.date.t ? PLANETS : USABLE[e.date.prec];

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
    ['cycles','houses','points'].forEach(k => $('life-'+k).checked = D[k]);
    $('lifeWho').textContent = `${CD.birthDate.replace(/-/g,'/')} 生まれ・${CD.birthPlace}・現在${ageAt(now)}歳`;
    $('lifeSolar').hidden = !CD.solarHouse;
    $('lifeHidden').hidden = !Object.values(D.overrides).some(o => o.hidden);
    const evs = events().filter(e => !e.auto||e.jd<=end);
    shown = [...evs,...skyRows(D,end)].sort((a,b) => a.jd-b.jd);
    let html = '', lastAge = null, passed = false;
    shown.forEach(e => {
      if(!passed&&e.jd>now){ html += '<div class="life-now">いま</div>'; passed = true; }
      const age = ageAt(e.jd), c = e.sky ? null : CAT[e.cat]||CAT.other;
      html += `<button type="button" class="life-row${e.sky?' sky':''}${st.sel===e.id?' active':''}${e.jd>now?' future':''}" data-ev="${esc(e.id)}" aria-pressed="${st.sel===e.id}">
        <span class="life-age">${age===lastAge?'':age+'歳'}</span>
        <span class="life-body"><span class="life-when">${e.sky?dayText(e.jd)+(e.passes.length>1?`　ほか${e.passes.length-1}回`:''):esc(when(e.date))+(e.auto&&!e.changed&&e.id!=='birth'?' 目安':'')}</span>
        <span class="life-title">${e.sky?PSYM[e.p]+'&#xFE0E;':c[2]} ${esc(e.title)}</span>${e.memo?`<span class="life-memo">${esc(e.memo)}</span>`:''}
        ${e.sky||e.id==='birth'?'':`<span class="life-chips">${chips(e)}</span>`}</span></button>`;
      lastAge = age;
    });
    if(!passed) html += '<div class="life-now">いま</div>';
    $('lifeList').innerHTML = html;
    $('lifeCount').textContent = `できごと ${evs.length}件${scan&&scan.ready?`・天体の節目 ${shown.length-evs.length}件`:'・天体の節目を計算中…'}`;
    renderDetail();
  }

  // ---- 表示：詳細 ----
  const current = () => shown.find(e => e.id===st.sel);
  function select(id,scroll){
    st.sel = id;
    const e = current(); if(!e){ render(); return; }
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
    const w = $('lifeDetail').clientWidth-28;
    drawChart($('lifeChart'),CD.pos,CD.houses,tp,Math.max(260,Math.min(640,w)),null,{mode:st.lines,orb:st.orb});
  }
  function renderDetail(tp){
    const e = current(); $('lifeEmpty').hidden = !!e; $('lifeCard').hidden = !e;
    if(!e) return;
    const jd = getTransitJD(); if(!jd) return;
    const i = shown.indexOf(e), moved = Math.abs(jd-e.jd)>1/1000, own = !e.sky;
    $('lifePrev').disabled = i<=0; $('lifeNext').disabled = i>=shown.length-1;
    $('lifeTitle').textContent = e.title;
    $('lifeSub').textContent = `${e.sky?dayText(e.jd):when(e.date)}・${ageAt(e.jd)}歳${e.memo?'　'+e.memo:''}${e.note?'　'+e.note:''}`;
    $('lifeMoved').hidden = !moved;
    $('lifeMovedText').textContent = `図は ${dayText(jd)} ${jdToLocalHM(jd+1/86400,9)} を表示中`;
    $('lifePasses').innerHTML = e.passes&&e.passes.length>1 ? '逆行で行き来するため複数回：'+e.passes.map(j => `<button type="button" class="nav-btn" data-pass="${j}">${dayText(j)}</button>`).join(' ') : '';
    $('lifeEdit').hidden = !own; $('lifeDel').hidden = !own||e.id==='birth'; $('lifeReset').hidden = !(e.auto&&e.changed);
    $('lifeDel').textContent = e.auto ? 'この項目を隠す' : '削除';
    drawWheel(tp||getTodayPos());
    if(e.id==='birth'&&!moved){ $('lifeContacts').innerHTML = '<div class="hcard-p">生まれた瞬間なので、内側と外側の天体は同じ位置です。</div>'; }
    else{
      const use = usable(e), list = contacts(jd,use), skip = PLANETS.filter(p => !use.includes(p));
      const N = natalPoints();
      $('lifeContacts').innerHTML = (list.length?list.map(c => {
        const ex = SLOW.includes(c.t)&&scan&&scan.ready ? targets(N[c.n],c.asp.ang).flatMap(t => crossings(c.t,t,jd-400,jd+400)).sort((a,b) => a-b) : [];
        return `<div class="hcard-p">${chip(c)} オーブ${c.o.toFixed(1)}°・${c.near?'近づく途中':'離れる途中'}${ex.length?`・ぴったりの日 ${ex.map(dayText).join('、')}`:''}<small>${PNAMES[c.n]?getTransitInterp(c.t,c.n,c.asp):`${PNAMES[c.t]}が${c.n==='AC'?'AC（自分・環境の入り口）':'MC（社会での立場）'}に${c.asp.name}。`}</small></div>`;
      }).join(''):'<div class="hcard-p">狭いオーブで重なるアスペクトはありません。</div>')
      +(own&&e.date.prec!=='day'?`<div class="hcard-p"><small>日付に幅があるため、その間に大きく動く${skip.map(p => PNAMES[p]).join('・')}は外しています。</small></div>`:skip.length?'<div class="hcard-p"><small>月は1日で約13°動くため、時刻を入れた時だけ表示します。</small></div>':'');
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
    downloadCSV(`life-${CD.birthDate}.csv`,[['時期','年齢','種類','できごと','メモ','ネイタルへの主なアスペクト'],...shown.map(e => [e.sky?e.passes.map(dayText).join('・'):when(e.date),ageAt(e.jd),e.sky?'天体の節目':(CAT[e.cat]||CAT.other)[1],e.title,e.memo||e.note||'',
      e.sky||e.id==='birth'?'':contacts(e.jd,usable(e)).slice(0,6).map(c => `${PNAMES[c.t]}${c.asp.name}${nName(c.n)}(${c.o.toFixed(1)}°)`).join('・')].map(q))]);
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
        all[k] = {...mine,path:PATHS.some(p => p[0]===v.path)?v.path:mine.path,overrides:{...mine.overrides,...ov},custom:[...mine.custom.filter(c => !add.some(x => x.id===c.id)),...add]};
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
      st.person = who; $('lifeForm').hidden = true; scan = null; scanNo++;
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
    ['cycles','houses','points'].forEach(k => $('life-'+k).addEventListener('change',e => { save({[k]:e.target.checked}); render(); }));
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
    $('lifeUndo').addEventListener('click',() => { const u = st.undo; if(u&&u.who===CD.birthDate&&save({overrides:u.overrides,custom:u.custom})) msg('元に戻しました。'); st.undo = null; render(); });
    $('lifeHidden').addEventListener('click',() => { const o = Object.fromEntries(Object.entries(data().overrides).map(([k,v]) => [k,{...v}])); Object.keys(o).forEach(k => { delete o[k].hidden; if(!Object.keys(o[k]).length) delete o[k]; }); if(save({overrides:o})) msg('隠した項目を戻しました。'); render(); });
    $('lifeLines').addEventListener('change',e => { st.lines = e.target.value; renderDetail(); });
    $('lifeOrb').addEventListener('change',e => { st.orb = Number(e.target.value); renderDetail(); });
    $('lifeCsv').addEventListener('click',csv);
    $('lifeBackup').addEventListener('click',backup);
    $('lifeRestore').addEventListener('click',() => $('lifeFile').click());
    $('lifeFile').addEventListener('change',e => { const f = e.target.files[0]; if(f) restore(f); e.target.value = ''; });
    window.addEventListener('resize',() => { if(CD&&$('pane-life').classList.contains('active')&&current()) drawWheel(getTodayPos()); });
  })();

  return {onUpdate,parseLine,events,crossings,skyRows,contacts,select,state:st,get scan(){return scan;}};
})();
