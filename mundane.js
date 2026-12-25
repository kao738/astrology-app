/* ==========================================================================
   mundane.js — マンデン図（ネイタルなしの一重円）
   その瞬間の空を、選んだ場所を基準にしたハウスで見る。
   天体の位置は場所を変えても同じで、変わるのは AC・MC・ハウス。
   依存（index.html本体）：calcPlanet, calcHouses, planetHouse, drawChart, getAspect,
     findEphLunations, bindHold, posText, degToSDD, ltDirectionAt, circDiff, PLANETS ほか
   ========================================================================== */
const Mundane = (() => {
  const $ = id => document.getElementById(id);
  const KEY = 'hoshiyomi_mundane_v1';
  const MAX_LAT = 66; // これより極側はプラシダスのハウスが成り立たない

  // 場所の候補：[名前, 緯度, 経度, タイムゾーン]。追加はここに1行足すだけ
  const PLACES = {
    '日本': [
      ['東京',35.6762,139.6503,'Asia/Tokyo'],['札幌',43.0618,141.3545,'Asia/Tokyo'],['仙台',38.2682,140.8694,'Asia/Tokyo'],
      ['名古屋',35.1815,136.9066,'Asia/Tokyo'],['京都',35.0116,135.7681,'Asia/Tokyo'],['大阪',34.6937,135.5023,'Asia/Tokyo'],
      ['奈良',34.6851,135.8050,'Asia/Tokyo'],['広島',34.3853,132.4553,'Asia/Tokyo'],['福岡',33.5904,130.4017,'Asia/Tokyo'],['那覇',26.2124,127.6809,'Asia/Tokyo']],
    'アジア': [
      ['北京（中国）',39.9042,116.4074,'Asia/Shanghai'],['上海（中国）',31.2304,121.4737,'Asia/Shanghai'],['香港',22.3193,114.1694,'Asia/Hong_Kong'],
      ['台北（台湾）',25.0330,121.5654,'Asia/Taipei'],['ソウル（韓国）',37.5665,126.9780,'Asia/Seoul'],['平壌（北朝鮮）',39.0392,125.7625,'Asia/Pyongyang'],
      ['マニラ（フィリピン）',14.5995,120.9842,'Asia/Manila'],['ハノイ（ベトナム）',21.0278,105.8342,'Asia/Ho_Chi_Minh'],['バンコク（タイ）',13.7563,100.5018,'Asia/Bangkok'],
      ['シンガポール',1.3521,103.8198,'Asia/Singapore'],['ジャカルタ（インドネシア）',-6.2088,106.8456,'Asia/Jakarta'],['ニューデリー（インド）',28.6139,77.2090,'Asia/Kolkata']],
    '中東': [
      ['エルサレム',31.7683,35.2137,'Asia/Jerusalem'],['テヘラン（イラン）',35.6892,51.3890,'Asia/Tehran'],['リヤド（サウジアラビア）',24.7136,46.6753,'Asia/Riyadh'],
      ['ドバイ（UAE）',25.2048,55.2708,'Asia/Dubai'],['アンカラ（トルコ）',39.9334,32.8597,'Europe/Istanbul']],
    'ヨーロッパ・ロシア': [
      ['ロンドン（イギリス）',51.5074,-0.1278,'Europe/London'],['パリ（フランス）',48.8566,2.3522,'Europe/Paris'],['ベルリン（ドイツ）',52.5200,13.4050,'Europe/Berlin'],
      ['ブリュッセル（EU本部）',50.8503,4.3517,'Europe/Brussels'],['ローマ（イタリア）',41.9028,12.4964,'Europe/Rome'],['マドリード（スペイン）',40.4168,-3.7038,'Europe/Madrid'],
      ['チューリッヒ（スイス）',47.3769,8.5417,'Europe/Zurich'],['ジュネーブ（国連機関）',46.2044,6.1432,'Europe/Zurich'],['キーウ（ウクライナ）',50.4501,30.5234,'Europe/Kiev'],['モスクワ（ロシア）',55.7558,37.6173,'Europe/Moscow']],
    '南北アメリカ': [
      ['ワシントンD.C.（アメリカ）',38.9072,-77.0369,'America/New_York'],['ニューヨーク',40.7128,-74.0060,'America/New_York'],['シカゴ',41.8781,-87.6298,'America/Chicago'],
      ['ロサンゼルス',34.0522,-118.2437,'America/Los_Angeles'],['オタワ（カナダ）',45.4215,-75.6972,'America/Toronto'],['メキシコシティ',19.4326,-99.1332,'America/Mexico_City'],
      ['ブラジリア（ブラジル）',-15.7939,-47.8828,'America/Sao_Paulo'],['ブエノスアイレス（アルゼンチン）',-34.6037,-58.3816,'America/Argentina/Buenos_Aires']],
    'アフリカ・オセアニア': [
      ['カイロ（エジプト）',30.0444,31.2357,'Africa/Cairo'],['ナイロビ（ケニア）',-1.2921,36.8219,'Africa/Nairobi'],['プレトリア（南アフリカ）',-25.7479,28.2293,'Africa/Johannesburg'],
      ['キャンベラ（オーストラリア）',-35.2809,149.1300,'Australia/Sydney'],['シドニー',-33.8688,151.2093,'Australia/Sydney'],['ウェリントン（ニュージーランド）',-41.2866,174.7756,'Pacific/Auckland']],
  };
  const ALL = Object.values(PLACES).flat().map(([name,lat,lon,tz]) => ({name,lat,lon,tz}));

  // マンデン占星術でのハウスと天体の象意（文言はここを直接編集）
  const HOUSES = [
    ['国民と国の雰囲気','国全体の状態・世の中の空気・国民の気質'],
    ['経済と財政','国の収入・通貨・金融・国民の資産'],
    ['情報と交通','報道・通信・交通・教育・近隣の国'],
    ['国土と暮らし','土地・住宅・農業・天候・野党'],
    ['娯楽と投機','子ども・芸能・スポーツ・投機的な相場'],
    ['労働と健康','働く人・公衆衛生・公務・軍の実務'],
    ['外交と対立','条約・同盟相手・貿易交渉・戦争'],
    ['負債と再編','国債・税・保険・外国資本・死と再生'],
    ['海外と司法','貿易・外国・裁判・宗教・大学・航空'],
    ['政府と権力','首相や元首・政権・国の評価'],
    ['議会と仲間','国会・立法・友好国・団体'],
    ['隠れたもの','病院・収容施設・諜報・秘密・水面下の動き'],
  ];
  const BODY = {
    Sun:'元首・政府・権威',Moon:'国民・世論・生活必需品',Mercury:'報道・通信・商取引・若者',Venus:'文化・和平・お金の巡り',
    Mars:'軍事・争い・火災や事故',Jupiter:'拡大・好景気・司法・宗教',Saturn:'引き締め・不足・制度・高齢者',
    Uranus:'急変・技術革新・改革運動',Neptune:'石油・海・医薬・うわさや不透明さ',Pluto:'巨大な権力や資本・根本的な再編',
  };
  const AXES = [[0,'AC','国民の前面に出やすい'],[9,'MC','政府や国の顔として目立ちやすい'],[6,'DC','外交や対外関係に表れやすい'],[3,'IC','国土や暮らしの足もとに表れやすい']];
  const AXIS_ORB = 8;
  const SEASONS = [['mar_equinox','春分図'],['jun_solstice','夏至図'],['sep_equinox','秋分図'],['dec_solstice','冬至図']];

  const st = { t: Date.now(), basis: 'jst', place: ALL[0], label: '', sel: null, orb: 5 };
  let cur = null, searchNo = 0;

  // ---- 時刻 ----
  const p2 = n => String(n).padStart(2,'0');
  const _fmt = {};
  // その瞬間の、そのタイムゾーンでの時差（ミリ秒。夏時間も反映）
  function offsetMs(t,tz){
    const f = _fmt[tz] || (_fmt[tz] = new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'}));
    const o = {}; f.formatToParts(t).forEach(x => o[x.type] = Number(x.value));
    return Date.UTC(o.year,o.month-1,o.day,o.hour,o.minute,o.second) - Math.floor(t/1000)*1000;
  }
  const offAt = (t,basis) => basis==='jst' ? 9*3600000 : offsetMs(t,st.place.tz);
  function partsAt(t,basis){
    const d = new Date(t+offAt(t,basis));
    return [d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes()];
  }
  // 入力した日時 → 瞬間。時差は求めた瞬間のものに合わせ直す
  function fromParts([y,mo,d,h,mi],basis){
    const w = Date.UTC(y,mo-1,d,h,mi);
    let t = w - offAt(w,basis);
    return w - offAt(t,basis);
  }
  const fmtParts = ([y,mo,d,h,mi]) => `${y}/${p2(mo)}/${p2(d)} ${p2(h)}:${p2(mi)}`;
  function offLabel(){
    const m = Math.round(offsetMs(st.t,st.place.tz)/60000), a = Math.abs(m);
    return `UTC${m<0?'−':'+'}${Math.floor(a/60)}${a%60?':'+p2(a%60):''}`;
  }

  function setTime(t,label=''){
    const y = new Date(t).getUTCFullYear();
    if(y<1800||y>2200){ render(); return; }
    st.t = t; st.label = label; render();
  }
  function shift(unit,n){
    if(unit==='Y'||unit==='M'){
      let [y,mo,d,h,mi] = partsAt(st.t,st.basis);
      const k = y*12+mo-1+(unit==='Y'?12*n:n);
      y = Math.floor(k/12); mo = k%12+1;
      setTime(fromParts([y,mo,Math.min(d,daysInMonth(y,mo)),h,mi],st.basis));
    }else setTime(st.t + n*{D:86400000,H:3600000,Min:60000}[unit]);
  }
  const UNITS = ['Y','M','D','H','Min'], F = UNITS.map(u => $('mf'+u));
  function commit(){
    const now = partsAt(st.t,st.basis), lim = [[1800,2200],[1,12],[1,31],[0,23],[0,59]];
    const v = F.map((el,i) => { const s = el.value.normalize('NFKC').trim(); return /^\d+$/.test(s) ? Math.min(lim[i][1],Math.max(lim[i][0],Number(s))) : now[i]; });
    v[2] = Math.min(v[2],daysInMonth(v[0],v[1]));
    if(v.some((x,i) => x!==now[i])) setTime(fromParts(v,st.basis)); else render();
  }

  // ---- 節目（四季図・新月・満月・食） ----
  const jdOf = t => t/86400000+2440587.5, tOf = jd => (jd-2440587.5)*86400000;
  function goSeason(i){
    const y = partsAt(st.t,st.basis)[0];
    // +1秒：計算の端数で太陽が前のサインの29°59'と表示されるのを防ぐ
    setTime(Astronomy.Seasons(y)[SEASONS[i][0]].date.getTime()+1000,`${y}年 ${SEASONS[i][1]}`);
  }
  function goLunation(kind,dir){
    const jd = jdOf(st.t), eps = 1/1440, span = kind==='ecl' ? 220 : 32;
    const hit = findEphLunations(dir>0?jd+eps:jd-span, dir>0?jd+span:jd-eps).filter(x => kind==='ecl' ? x.ecl : x.q===(kind==='new'?0:2));
    const e = dir>0 ? hit[0] : hit[hit.length-1];
    if(e) setTime(tOf(e.jd),(e.q===0?'新月図':'満月図')+(e.ecl?`（${e.ecl}）`:''));
  }

  // ---- 場所 ----
  const coordText = p => `${p.lat<0?'南緯':'北緯'}${Math.abs(p.lat).toFixed(2)}° ${p.lon<0?'西経':'東経'}${Math.abs(p.lon).toFixed(2)}°`;
  function msg(text,err){ const m = $('mPlaceMsg'); m.textContent = text; m.classList.toggle('err',!!err); }
  function nearest(lat,lon){
    const r = Math.PI/180, c = p => Math.sin(lat*r)*Math.sin(p.lat*r)+Math.cos(lat*r)*Math.cos(p.lat*r)*Math.cos((lon-p.lon)*r);
    return ALL.reduce((a,b) => c(b)>c(a) ? b : a);
  }
  function save(){ try{ localStorage.setItem(KEY,JSON.stringify({place:st.place,basis:st.basis})); }catch{} }
  function setPlace(p){ st.place = p; save(); render(); }
  function setCustom(name,lat,lon){
    if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180)){ msg('緯度は−90〜90、経度は−180〜180の数字で入力してください。',true); return; }
    if(Math.abs(lat)>MAX_LAT){ msg(`緯度${MAX_LAT}°より極に近い場所は、プラシダスのハウスを計算できません。場所は変更していません。`,true); return; }
    const n = nearest(lat,lon);
    setPlace({name,lat,lon,tz:n.tz,tzFrom:n.name});
  }
  async function search(){
    const q = $('mSearch').value.trim(); if(!q) return;
    const no = ++searchNo;
    const known = ALL.find(p => p.name.split('（')[0]===q);
    if(known){ setPlace(known); return; }
    const own = CITIES[q.toLowerCase()];
    if(own){ setCustom(q,own[0],own[1]); return; }
    msg(`「${q}」を探しています…`);
    try{
      const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&accept-language=ja`);
      if(!res.ok) throw new Error(res.status);
      const d = await res.json();
      if(no!==searchNo) return;
      if(!d.length){ msg(`「${q}」は見つかりませんでした。別の書き方か、緯度・経度で指定してください。`,true); return; }
      setCustom(q,parseFloat(d[0].lat),parseFloat(d[0].lon));
    }catch(e){ if(no===searchNo) msg('地名検索につながりませんでした。緯度・経度でも指定できます。',true); }
  }

  // ---- 計算 ----
  function compute(){
    const jd = jdOf(st.t), pos = {}, houses = calcHouses(jd,st.place.lat,st.place.lon);
    PLANETS.forEach(p => pos[p] = calcPlanet(p,jd));
    const aspects = [];
    PLANETS.forEach((a,i) => PLANETS.slice(i+1).forEach(b => { const x = getAspect(pos[a],pos[b]); if(x&&parseFloat(x.orb)<=st.orb) aspects.push({a,b,...x}); }));
    aspects.sort((x,y) => x.orb-y.orb);
    const angular = [];
    PLANETS.forEach(p => AXES.forEach(([i,ax,mean]) => { const o = Math.abs(circDiff(pos[p],houses[i])); if(o<=AXIS_ORB) angular.push({p,ax,mean,o}); }));
    angular.sort((x,y) => x.o-y.o);
    const inHouse = HOUSES.map((_,i) => PLANETS.filter(p => planetHouse(pos[p],houses)===i+1));
    return {jd,pos,houses,aspects,angular,inHouse,retro:p => ltDirectionAt(p,jd)==='R'};
  }

  // ---- 表示 ----
  const esc = s => s.replace(/[&<>"]/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const sym = p => `${PSYM[p]}&#xFE0E; ${PNAMES[p]}`;
  const R = p => cur.retro(p) ? ' <span class="eph-r">R</span>' : '';
  const ruler = n => SIGN_RULER[degToSDD(cur.houses[n-1]).si];

  function card(n){
    const [name,area] = HOUSES[n-1], rl = ruler(n), rh = planetHouse(cur.pos[rl],cur.houses), list = cur.inHouse[n-1];
    return `<div class="hcard"><h3>第${n}ハウス　${name}</h3><div class="hcard-area">${area}</div>
      <div>始まり：${posText(cur.houses[n-1])}</div>
      <div>支配星：${sym(rl)}（第${rh}ハウス「${HOUSES[rh-1][0]}」）</div>
      <h4>入っている天体</h4>${list.length?list.map(p => `<div class="hcard-p">${sym(p)}　${posText(cur.pos[p])}${R(p)}<small>${BODY[p]}</small></div>`).join(''):'<div class="hcard-p">なし</div>'}</div>`;
  }
  // 読みどころ：[見出し, 文の配列]
  function points(){
    const out = [];
    out.push(['軸に近い天体（8°以内）',cur.angular.length?cur.angular.map(x => `${PNAMES[x.p]}が${x.ax}から${x.o.toFixed(1)}°。「${BODY[x.p]}」のテーマが、${x.mean}配置とも読み取れます。`):['なし']]);
    const crowded = cur.inHouse.map((l,i) => [i,l]).filter(([,l]) => l.length>=3);
    if(crowded.length) out.push(['天体が集まるハウス',crowded.map(([i,l]) => `第${i+1}ハウス「${HOUSES[i][0]}」に${l.map(p => PNAMES[p]).join('・')}。`)]);
    out.push(['国民と政府の支配星',[1,10].map(n => { const r = ruler(n), h = planetHouse(cur.pos[r],cur.houses); return `第${n}ハウス「${HOUSES[n-1][0]}」の支配星は${PNAMES[r]}で、第${h}ハウス「${HOUSES[h-1][0]}」にあります。`; })]);
    return out;
  }
  function heading(){ return `${st.label||'マンデン図'}｜${st.place.name}`; }
  function timeLines(){
    const j = '日本時間 '+fmtParts(partsAt(st.t,'jst'));
    return st.place.tz==='Asia/Tokyo' ? [j] : [j,`現地時間 ${fmtParts(partsAt(st.t,'local'))}（${offLabel()}）`];
  }

  function drawWheel(){
    const w = $('mundaneView').clientWidth||680;
    const size = Math.max(280,Math.min(760,w>=880?w-366:w,Math.max(560,window.innerHeight-80)));
    drawChart($('mChart'),cur.pos,cur.houses,null,size,{jd:cur.jd,sel:st.sel,orb:st.orb,left:[st.label||'マンデン図',timeLines().map(s => s.replace(/（UTC.*/,''))],right:[st.place.name,coordText(st.place).split(' ')]});
  }
  function render(){
    if($('mundaneView').hidden) return;
    cur = compute();
    partsAt(st.t,st.basis).forEach((v,i) => F[i].value = i>2?p2(v):v);
    $('mBasis').value = st.basis;
    $('mOtherTime').textContent = timeLines().join(' ／ ');
    const i = ALL.findIndex(p => p.name===st.place.name&&p.lat===st.place.lat), custom = $('mPlace').querySelector('[value="custom"]');
    custom.hidden = i>=0; custom.textContent = st.place.name;
    $('mPlace').value = i>=0 ? String(i) : 'custom';
    $('mLat').value = st.place.lat; $('mLon').value = st.place.lon;
    msg(`${coordText(st.place)}${st.place.tzFrom?`／現地時間は、近い都市「${st.place.tzFrom}」の時差で表示しています`:''}`);
    $('mTitle').textContent = heading();
    drawWheel();
    $('mTable').innerHTML = PLANETS.map(p => `<tr><td>${sym(p)}</td><td>${posText(cur.pos[p])}${R(p)}</td><td>${planetHouse(cur.pos[p],cur.houses)}</td></tr>`).join('')
      + [['AC',0],['MC',9]].map(([n,k]) => `<tr><td>${n}</td><td>${posText(cur.houses[k])}</td><td></td></tr>`).join('');
    $('mHousePick').innerHTML = HOUSES.map((x,k) => `<button type="button" data-house="${k+1}" class="${st.sel===k+1?'active':''}" aria-pressed="${st.sel===k+1}" aria-label="第${k+1}ハウス ${x[0]}">${k+1}</button>`).join('');
    $('mHouseDetail').innerHTML = st.sel ? card(st.sel) : '<p class="house-hint">番号か、図の中のハウスを押すと詳細が出ます。</p>';
    $('mPoints').innerHTML = points().map(([h,l]) => `<h4>${h}</h4>${l.map(s => `<div class="hcard-p">${s}</div>`).join('')}`).join('');
    $('mAspects').innerHTML = cur.aspects.map(x => `<tr><td>${sym(x.a)}</td><td>${sym(x.b)}</td><td><span class="abadge a-${x.cls}">${x.sym} ${x.name}</span></td><td>${x.orb}°</td></tr>`).join('')||'<tr><td colspan="4">このオーブではありません</td></tr>';
    $('mHouses').innerHTML = HOUSES.map((_,k) => card(k+1)).join('');
  }

  // note用：Markdownの表
  function copyText(){
    const pt = d => { const s = degToSDD(d); return `${SIGNS[s.si]} ${s.d}°${p2(s.m)}'`; };
    return [`## ${heading()}`,'',...timeLines().map(s => '- '+s),`- 場所 ${st.place.name}（${coordText(st.place)}）`,'',
      '| 天体 | 位置 | ハウス | ハウスのテーマ |','| --- | --- | --- | --- |',
      ...PLANETS.map(p => { const h = planetHouse(cur.pos[p],cur.houses); return `| ${PNAMES[p]} | ${pt(cur.pos[p])}${cur.retro(p)?'（逆行）':''} | 第${h}ハウス | ${HOUSES[h-1][0]} |`; }),
      `| AC | ${pt(cur.houses[0])} | | |`,`| MC | ${pt(cur.houses[9])} | | |`,'',
      `### アスペクト（オーブ${st.orb}°以内）`,'','| 天体 | アスペクト | 天体 | オーブ |','| --- | --- | --- | --- |',
      ...cur.aspects.map(x => `| ${PNAMES[x.a]} | ${x.name} | ${PNAMES[x.b]} | ${x.orb}° |`),'',
      '### 読みどころ','',...points().flatMap(([h,l]) => [`**${h}**`,...l.map(s => '- '+s),''])].join('\n');
  }

  // ---- 画面切り替え・操作 ----
  function setMode(mode){
    const m = mode==='mundane';
    $('mundaneView').hidden = !m; $('natalView').hidden = m;
    document.querySelectorAll('[data-mode]').forEach(b => { const on = b.dataset.mode===mode; b.classList.toggle('active',on); b.setAttribute('aria-pressed',on); });
    history.replaceState(null,'',m?'#mundane':location.pathname+location.search);
    if(m) render(); else if(CD) renderWheel(getTodayPos());
  }
  function selectHouse(n){ st.sel = st.sel===n ? null : n; render(); }

  (function init(){
    try{
      const s = JSON.parse(localStorage.getItem(KEY)), p = s&&s.place;
      if(p&&typeof p.name==='string'&&Math.abs(p.lat)<=MAX_LAT&&Math.abs(p.lon)<=180){ offsetMs(0,p.tz); st.place = p; if(s.basis==='local') st.basis = 'local'; }
    }catch{}
    let k = 0;
    $('mPlace').innerHTML = Object.entries(PLACES).map(([g,l]) => `<optgroup label="${g}">${l.map(p => `<option value="${k++}">${esc(p[0])}</option>`).join('')}</optgroup>`).join('')+'<option value="custom" hidden></option>';
    document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click',() => setMode(b.dataset.mode)));
    $('mPlace').addEventListener('change',e => { searchNo++; if(e.target.value!=='custom') setPlace(ALL[Number(e.target.value)]); });
    $('mSearchForm').addEventListener('submit',e => { e.preventDefault(); search(); });
    $('mCoordForm').addEventListener('submit',e => {
      e.preventDefault(); searchNo++;
      const n = id => { const s = $(id).value.normalize('NFKC').replace(/[−ー]/g,'-').trim(); return s===''?NaN:Number(s); };
      const la = n('mLat'), lo = n('mLon');
      setCustom(`指定地点（${la}, ${lo}）`,la,lo);
    });
    $('mBasis').addEventListener('change',e => { st.basis = e.target.value; save(); render(); });
    $('mNow').addEventListener('click',() => setTime(Date.now()));
    $('mOrb').addEventListener('change',e => { st.orb = Number(e.target.value); render(); });
    document.querySelectorAll('[data-mshift]').forEach(b => bindHold(b,() => shift(b.dataset.mshift,Number(b.dataset.n))));
    document.querySelectorAll('[data-season]').forEach(b => b.addEventListener('click',() => goSeason(Number(b.dataset.season))));
    document.querySelectorAll('[data-lun]').forEach(b => b.addEventListener('click',() => goLunation(b.dataset.lun,Number(b.dataset.dir))));
    F.forEach((el,i) => {
      el.addEventListener('focus',() => el.select());
      el.addEventListener('change',commit);
      el.addEventListener('keydown',e => {
        if(e.isComposing) return;
        if(e.key==='Enter') commit();
        else if(e.key==='ArrowUp'||e.key==='ArrowDown'){ e.preventDefault(); commit(); shift(UNITS[i],e.key==='ArrowUp'?1:-1); }
      });
    });
    $('mHousePick').addEventListener('click',e => { const b = e.target.closest('[data-house]'); if(b){ const n = b.dataset.house; selectHouse(Number(n)); $('mHousePick').querySelector(`[data-house="${n}"]`).focus(); } });
    $('mChart').addEventListener('click',e => {
      const b = e.currentTarget.getBoundingClientRect(), x = (e.clientX-b.left)/b.width-0.5, y = (e.clientY-b.top)/b.height-0.5;
      if(Math.hypot(x,y)*800>304) return;
      selectHouse(planetHouse(((cur.houses[0]+180-Math.atan2(y,x)*180/Math.PI)%360+360)%360,cur.houses));
    });
    $('mSave').addEventListener('click',() => { const a = document.createElement('a'); a.download = `mundane-${partsAt(st.t,'jst').slice(0,3).map(p2).join('-')}-${st.place.name}.png`; a.href = $('mChart').toDataURL('image/png'); a.click(); });
    $('mCopy').addEventListener('click',async () => {
      try{ await navigator.clipboard.writeText(copyText()); $('mCopyMsg').textContent = 'コピーしました'; }
      catch{ $('mCopyMsg').textContent = 'コピーできませんでした。ブラウザのクリップボード許可を確認してください。'; }
      setTimeout(() => $('mCopyMsg').textContent = '',4000);
    });
    window.addEventListener('resize',() => { if(!$('mundaneView').hidden&&cur) drawWheel(); });
    if(location.hash==='#mundane') setMode('mundane');
  })();

  return {setMode,setTime,setCustom,setPlace,copyText,PLACES:ALL,state:st,get chart(){return cur;}};
})();
