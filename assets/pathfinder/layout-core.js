(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PFLayout=api;})(typeof self!=='undefined'?self:this,function(){
  'use strict';
  const VERSION='layout-v1', ENGINE='strict-layout-1', EPS=1e-7;
  function number(value,name,min,max){
    if(value===''||value===null||typeof value==='boolean')throw new Error(name+' 값을 입력하세요.');
    const n=Number(value);if(!Number.isFinite(n)||n<min||n>max)throw new Error(name+' 범위: '+min+' ~ '+max);return n;
  }
  function spec(p){if(!Number.isInteger(Number(p.stackRows??1)))throw new Error('단수는 정수여야 합니다.');return {
    widthM:number(p.widthM,'모듈 가로',.05,20),heightM:number(p.heightM,'모듈 세로',.05,20),powerW:number(p.powerW,'출력',1,3000),
    tiltDeg:number(p.tiltDeg,'경사',0,80),rowGapM:number(p.rowGapM,'열간격',0,100),sideGapM:number(p.sideGapM,'옆간격',0,100),
    setbackM:number(p.setbackM,'이격',0,100),stackRows:number(p.stackRows??1,'단수',1,30),
    orientation:p.orientation==='landscape'?'landscape':'portrait',alignment:p.alignment==='roof'?'roof':'south',
    ...(p.marginPct===undefined||p.marginPct===null||p.marginPct===''?{}:{marginPct:number(p.marginPct,'이격 여유율',0,MARGIN_MAX)}),
    ...(p.edgePct===undefined||p.edgePct===null||p.edgePct===''?{}:{edgePct:number(p.edgePct,'이격 여유율',0,MARGIN_MAX)}),
    ...(p.marginSide==='north'||p.marginSide==='all'?{marginSide:p.marginSide}:{}),
    ...(ROOF_FORMS.includes(p.roofForm)?{roofForm:p.roofForm}:{}),
    ...(ROOF_MOUNTS.includes(p.roofMount)?{roofMount:p.roofMount}:{}),
    ...(p.roofPitchDeg===undefined||p.roofPitchDeg===null||p.roofPitchDeg===''?{}:{roofPitchDeg:number(p.roofPitchDeg,'지붕 경사',0,ROOF_PITCH_MAX)}),
    ...(p.northExtraPct===undefined||p.northExtraPct===null||p.northExtraPct===''?{}:{northExtraPct:number(p.northExtraPct,'북쪽면 추가 비움',0,MARGIN_MAX)}),
    ...(p.shadeGapM===undefined||p.shadeGapM===null||p.shadeGapM===''?{}:{shadeGapM:number(p.shadeGapM,'그림자 간격',0,100)})};}
  // Sales layout rule (owner, 2026-11-14): 이격 여유율 is measured from the boundary (the cadastral parcel, a roof
  // outline). 10% means the layout keeps 10% of the boundary's area free along its edge: the boundary is drawn in by
  // the distance that removes that share (edgePct, applied in calculate()), and inside it the modules are joined
  // (2 cm clamp gap). The margin is not a gap between modules. No layout keeps a winter shade pitch between rows: a
  // roof since 2026-11-20 (owner: a roof report is the largest installation, no layout by shade), land since 2026-11-22
  // (owner: "토지모드일때...패널간격없게해....지붕처럼....영역기준으로 10%20%주면 감안되니까"). Rows are joined and the edge
  // margin is the one allowance, as for a module flush on its roof (mode 'flush') or a flat (0°) layout. shadeGapM
  // stays in the spec (0), so a layout saved with a pitch keeps its own words. pf_sales_params.margin_gaps is the twin.
  // Defaults by mode (owner, 2026-11-30: "토지는 이격 0%로 하고.....지붕은 지붕모양대로 설치되니까.....북쪽으로만 20% 이격을
  // 기본값으로"): land 0 % (modules to the boundary), roof 20 % of its area kept free along its north side only (marginSide
  // 'north', northStrip). A typed rate comes with the side chosen for it ("숫자를 넣을때...사방 또는 북쪽을 선택"): 'all' draws
  // every boundary in (edgeInset), 'north' cuts the northern strip. A spec with a rate and no side is an older one: all around.
  // Corrected the same day (owner: "사방으로 기본 20% 이격은 default로 적용하고 (물론 수동으로 조작하면 적용도 되도록)", land: "토지는
  // 항상 통로 %가 확보되야하니....이격 여유율을 20%를 주면 실제 시공할때....MA할 수 있는 통로를 만들 수 있을거잖아"): roof and land 20 %
  // all round. The roof's north side is now the roof form's business (a ㅅ roof with its ridge east-west keeps NORTH_EXTRA_PCT of
  // its north face free, calculate()); a spec that still says marginSide 'north' (saved 2026-11-30 13:10 ~ the next release)
  // keeps its north strip.
  // Roof 10 % since 2026-12-01 (owner: "이격 여유율 기본값 10%로 바꿔줘...이래야 실전과 비슷하다는거지?" — 아산 신남리 731-8 at 10 %:
  // 1,782 modules, built 1,860); land keeps 20 % (room for O&M aisles).
  const MARGIN_DEFAULTS={roof:{pct:10,side:'all'},land:{pct:20,side:'all'}}, MARGIN_MAX=50, SUN_ALTITUDE_DEG=30, CLAMP_GAP_M=.02;
  // Roof forms (owner, 2026-11-30, with a sketch: a ㅅ roof, ridge east-west, each face 10°; the south face's modules follow the
  // roof on short posts, the north face's are raised to face south with the tallest post at its north edge — "북쪽에 포스트높이가
  // 나와줘야하고....(태풍때문에 안전하게 설계해야함)"; a ridge north-south: "지붕 전체를 다 깔아버리면 되는거야"). roofForm: 'auto'
  // (input.roofForms, the server's reading of the aerial image: pf_roof_form) or a person's 'flat' / 'gable-ew' / 'gable-ns'.
  // roofPitchDeg: a typed pitch, else the reading's, else ROOF_PITCH_DEFAULT. Post height of a raised north face = POST_BASE_M +
  // horizontal run × (tan pitch + tan module tilt): the module plane rises, the roof falls. POST_CHECK_M: above it the report asks
  // for a structural (wind / typhoon) check. pf_sales_params holds the twins (ROOF_*, post_height, roof wording).
  // After the owner's construction drawings of a built site (아산 신남리 731-8, 2026-12-01: a 6° steel roof, modules at 12°):
  // a ridge north-south carries rows facing south on tables kept level across the slope, each half of the roof on its own (the
  // post grows from POST_BASE_M at the ridge toward the eave); a ridge east-west keeps its south face as one plane at the
  // steeper of the roof and the module tilt, its posts rising toward the ridge when the roof is the flatter.
  // Mounting as the drawings measure it (2026-12-01, "정밀하게 … 수치들도"): a post every POST_STEP_M along a table, set in alike from
  // both ends (postSpan); the lowest post of a raised table POST_BASE_M (the drawings 974~1,133 mm); modules parallel to the roof
  // on FLUSH_POST_M rails; POST_CHECK_M: above it the report asks for the structural check (the drawings' posts reach 2~3 m).
  // SHADE_ANGLE_DEG: the winter sun line of the drawings' section (23°) that sets where each north-face table stands (calculate()).
  const ROOF_FORMS=['auto','flat','gable-ew','gable-ns'],ROOF_PITCH_DEFAULT=10,ROOF_PITCH_MAX=45,NORTH_EXTRA_PCT=20,POST_BASE_M=1,FLUSH_POST_M=.3,POST_STEP_M=3,POST_CHECK_M=2.5,SHADE_ANGLE_DEG=23,
    ROOF_MOUNTS=['tables','flush'],FLUSH_AISLE_M=.6,EDGE_FIT_M=.005;
  // Tables and the winter sun everywhere (owner, 2026-12-01 evening, with a plan of a ridge north-south and a photo of a built
  // roof: "실제 어레이(판당) 이격(23도 음영) 공간이 적용되야하고 … 동서지붕도 그림자 이격(거리)가 필요해....다만, 북향만큼 뒤로 기울어진게
  // 아니라 구조물 다리가 높이가 수평을 이루므로, 이격(거리)는 평지 개념으로"): tables on a level base (a ridge north-south's level
  // tables, a flat roof's) stand shadeGap apart — the top edge rises depth × sin tilt over the front edge and the 23° line from it
  // reaches the level base that far / tan 23° behind. roofMount (the same message: "꼭 세우지 않고 붙이는 형식도 분석에서
  // 옵션선택 가능하게하고 기본값은 이렇게 샘플사진처럼 … 경사면을 따라 붙이면 그림자 이격(거리)는 필요 없고, 유지보수 통로는 필요합니다"):
  // 'tables' (세움, the default) or 'flush' (붙임: every face of a ㅅ roof covered parallel to the roof, tables of stackRows rows
  // along the ridge with a FLUSH_AISLE_M maintenance aisle between them; a flat roof has no slope to follow and keeps its tables).
  function shadeGap(depthM,tiltDeg){return Math.round(Math.max(0,depthM)*Math.sin(tiltDeg*Math.PI/180)/Math.tan(SHADE_ANGLE_DEG*Math.PI/180)*1000)/1000;}
  function postSpan(runM){const r=Math.max(0,runM);if(r<=POST_STEP_M+1e-9)return {count:2,step:r,span:r,over:0};
    const n=Math.floor(r/POST_STEP_M+1e-9)+1;return {count:n,step:POST_STEP_M,span:(n-1)*POST_STEP_M,over:(r-(n-1)*POST_STEP_M)/2};}
  // the tallest post of a table facing south on a roof falling away under it: lowest post + post span × (tan pitch + tan tilt)
  function postHeight(runM,pitchDeg,tiltDeg){return Math.round((POST_BASE_M+postSpan(runM).span*(Math.tan(pitchDeg*Math.PI/180)+Math.tan(tiltDeg*Math.PI/180)))*100)/100;}
  // The north face's tables spread over the face: the free strip north of the last table divided evenly before each table (the
  // ridge gap and the gaps between tables; nothing left at the north end), kept only when every module stays inside the face.
  function spreadTables(fs,pr,field,stepY){
    if(fs.length<1||!(stepY>0))return null;
    const ys=f=>f.geometry.coordinates[0].slice(0,4).map(c=>pr.forward(c)[1]);
    const lows=fs.map(f=>Math.min(...ys(f))),first=Math.min(...lows),idx=lows.map(y=>Math.floor((y-first)/stepY+1e-6)),k=Math.max(...idx)+1;
    const top=Math.max(...fs.flatMap(ys)),limit=Math.max(...field.flatMap(rings=>rings[0].map(q=>q[1]))),free=limit-top;
    if(!(free>.05))return null;
    const out=[];
    for(let i=0;i<fs.length;i++){const dy=(idx[i]+1)*free/k,rect=fs[i].geometry.coordinates[0].slice(0,4).map(c=>{const q=pr.forward(c);return [q[0],q[1]+dy];});
      if(!field.some(rings=>inside(rings,inset(rect))))return null;
      const co=rect.map(pr.inverse);co.push(co[0]);out.push({...fs[i],geometry:{type:'Polygon',coordinates:[co]}});}
    return out;}
  // A face's tables across its slope (the side view draws each): how many, and the free gap between two (cm steps).
  function tablesOf(fs,pr,depth){const lows=[...new Set(fs.map(f=>Math.round(Math.min(...f.geometry.coordinates[0].slice(0,4).map(c=>pr.forward(c)[1]))*100)))].sort((a,b)=>a-b);
    const starts=[];for(const y of lows)if(!starts.length||y-starts[starts.length-1]>depth*100*.75)starts.push(y);const k=starts.length;
    return {tables:k,gapM:k>1?Math.round(Math.max(0,(starts[k-1]-starts[0])/100/(k-1)-depth)*100)/100:0};}
  // The form a roof is laid out as: {form 'flat' | 'gable', ridge 'ew' | 'ns' | null (the frame decides), pitchDeg, source}.
  function roofForm(p,inferred){
    const read=inferred&&typeof inferred==='object'?inferred:null,choice=p.roofForm&&p.roofForm!=='auto'?p.roofForm:null;
    let form='flat',ridge=null,source=choice?'choice':read?'inferred':'default';
    if(choice==='gable-ew'||choice==='gable-ns'){form='gable';ridge=choice==='gable-ew'?'ew':'ns';}
    else if(!choice&&read&&read.form==='gable'){form='gable';ridge=read.ridge==='ew'||read.ridge==='ns'?read.ridge:null;}
    if(form==='flat')return {form,ridge:null,pitchDeg:0,source};
    const typed=p.roofPitchDeg,given=Number(read?.pitchDeg);
    return {form,ridge,pitchDeg:typed!==undefined&&typed!==null?typed:Number.isFinite(given)&&given>0&&given<=ROOF_PITCH_MAX?given:ROOF_PITCH_DEFAULT,source};
  }
  function marginDefault(mode){return MARGIN_DEFAULTS[mode==='land'?'land':'roof'];}
  function marginGaps(p,mode){
    const given=!(p.marginPct===undefined||p.marginPct===null),d=marginDefault(mode);  // '' is an emptied field: refused, never the default unseen
    const pct=number(given?p.marginPct:d.pct,'이격 여유율',0,MARGIN_MAX),tilt=number(p.tiltDeg,'경사',0,80)*Math.PI/180;
    const side=p.marginSide==='north'||p.marginSide==='all'?p.marginSide:given?'all':d.side;
    if(!Number.isInteger(Number(p.stackRows??1)))throw new Error('단수는 정수여야 합니다.');
    const rows=number(p.stackRows??1,'단수',1,30),landscape=p.orientation==='landscape';
    const w=number(landscape?p.heightM:p.widthM,'모듈 크기',.05,20),slope=number(landscape?p.widthM:p.heightM,'모듈 크기',.05,20);
    const sun=number(p.sunAltitudeDeg??SUN_ALTITUDE_DEG,'태양고도',10,60)*Math.PI/180;
    // the inputs are still checked (rows, size, tilt, sun): a caller's bad value stays an error
    const shade=0*rows*slope*tilt*sun,mm=v=>Math.round(v*1000)/1000;
    return {marginPct:pct,rowGapM:mm(Math.max(shade,CLAMP_GAP_M)),sideGapM:CLAMP_GAP_M,setbackM:0,shadeGapM:mm(shade),edgePct:pct,marginSide:side};
  }
  function withMargin(p,mode){return spec({...p,...marginGaps(p,mode)});}
  // One boundary drawn in by the distance that removes `pct` % of its area: {insetM, parts (polygon coordinate lists)}.
  // The distance is found by bisection on the buffered area (18 steps: under a millimetre on any site).
  function edgeInset(rings,pct,turf){
    const outline=turf.polygon(rings),area=turf.area(outline),target=area*(1-pct/100);let lo=0,hi=Math.sqrt(area/Math.PI),best=null;
    for(let i=0;i<18;i++){const mid=(lo+hi)/2,inner=turf.buffer(outline,-mid,{units:'meters',steps:8}),left=inner&&inner.geometry?turf.area(inner):0;
      if(left>=target){lo=mid;best=inner;}else hi=mid;}
    const g=(best||outline).geometry;return {insetM:Math.round(lo*1000)/1000,parts:g.type==='Polygon'?[g.coordinates]:g.coordinates};
  }
  // One boundary with `pct` % of its area kept free along its north side (marginSide 'north'): the part south of the
  // latitude that leaves (100 - pct) % of the area, found by bisection (40 steps). {insetM: the strip's depth in metres,
  // parts}. pf_sales_params has no twin: the server places with this engine (scripts/batch_engine.cjs).
  function northStrip(rings,pct,turf){
    const outline=turf.polygon(rings),area=turf.area(outline),target=area*(1-pct/100),box=turf.bbox(outline);
    const below=y=>{const cut=turf.bboxClip(outline,[box[0]-1e-6,box[1]-1e-6,box[2]+1e-6,y]),g=cut&&cut.geometry;
      const polys=!g?[]:(g.type==='Polygon'?[g.coordinates]:g.coordinates).map(c=>c.filter(r=>r.length>=4)).filter(c=>c.length);
      return {polys,area:polys.length?turf.area(turf.multiPolygon(polys)):0};};
    let lo=box[1],hi=box[3],best=null;
    for(let i=0;i<40;i++){const mid=(lo+hi)/2,part=below(mid);if(part.area>=target){hi=mid;best=part;}else lo=mid;}
    const depth=turf.distance(turf.point([box[0],box[3]]),turf.point([box[0],hi]),{units:'meters'});
    return {insetM:Math.round(depth*1000)/1000,parts:best&&best.polys.length?best.polys:[rings]};
  }
  // Share of the boundary's area the modules cover: what an area estimate multiplies by before the shape loss
  // (the edge margin, the clamp gap and the row spacing). pf_sales_params.lattice_share is the server twin.
  // A roof spec that names its mount (2026-12-01 evening) keeps its tables' gap: the level-ground 23° gap of 세움, the aisle of 붙임.
  function latticeShare(p){p=spec(p);const landscape=p.orientation==='landscape',w=landscape?p.heightM:p.widthM,depth=Math.floor(p.stackRows)*(landscape?p.widthM:p.heightM),H=depth*Math.cos(p.tiltDeg*Math.PI/180);
    const gap=p.alignment==='roof'&&p.roofMount?Math.max(p.rowGapM,p.roofMount==='flush'?FLUSH_AISLE_M:shadeGap(depth,p.tiltDeg)):p.rowGapM;
    return (1-(p.edgePct||0)/100)*w/(w+p.sideGapM)*H/(H+gap);}
  // A layout's spacing in words (pf_sales_params.gap_text is the twin): '경계에서 안쪽으로 면적의 10% 비움(약 1.2m) · 모듈
  // 사이 2cm' (a layout saved with a shade pitch adds '앞뒤 줄 간격 68cm(겨울 그림자)'); short: '경계 안쪽 약 1.2m 비움'. `inset` is
  // calculate()'s edgeInsetM (a number, or one per roof). A layout saved under an earlier rule keeps its own words:
  // uniform gaps (no edgePct) and, for 2026-11-12~14, walk aisles (aisleEvery).
  const length=m=>m<.995?Math.round(m*100)+'cm':(Math.round(m*10)/10).toFixed(1)+'m';
  function insetText(inset){const v=(Array.isArray(inset)?inset:[inset]).filter(x=>typeof x==='number'&&x>0);if(!v.length)return '';
    const lo=length(Math.min(...v)),hi=length(Math.max(...v));return '약 '+(lo===hi?lo:lo+'~'+hi);}
  function gapText(p,short,inset,roofs){const parts=[],rule=p.edgePct!==undefined&&p.edgePct!==null,far=insetText(inset);
    if(p.edgePct>0)parts.push(p.marginSide==='north'
      ?(short?'북쪽 '+(far?far+' ':'')+'비움':'북쪽 끝에서 면적의 '+p.edgePct+'% 비움'+(far?'('+far+')':''))
      :(short?'경계 안쪽 '+(far?far+' ':'')+'비움':'경계에서 안쪽으로 면적의 '+p.edgePct+'% 비움'+(far?'('+far+')':'')));
    const shaded=(roofs||[]).flatMap(r=>(r.faces||[]).filter(f=>f.face==='north'&&f.shadeDeg>0&&f.panels));
    const north=(roofs||[]).flatMap(r=>(r.faces||[]).filter(f=>f.face==='north'&&f.extraPct>0));
    if(shaded.length)parts.push(short?'북쪽면 '+shaded[0].shadeDeg+'° 그림자선 간격':'ㅅ자 지붕 북쪽면 테이블은 앞 테이블 꼭대기에서 겨울 해 '+shaded[0].shadeDeg+'° 선이 닿는 곳부터 세움(시공 도면 방식)');
    else if(north.length)parts.push(short?'북쪽면 추가 '+north[0].extraPct+'% 비움':north[0].spread?'ㅅ자 지붕 북쪽면은 면적의 '+north[0].extraPct+'%를 테이블 사이에 추가로 비움'
      :'ㅅ자 지붕 북쪽면은 북쪽 끝 면적의 '+north[0].extraPct+'% 추가 비움');
    // tables on a level base 23° apart; a roof covered flush keeps a maintenance aisle between its tables (2026-12-01 evening)
    const level=(roofs||[]).flatMap(r=>(r.faces||[]).filter(f=>f.face!=='north'&&f.shadeDeg>0&&f.shadeGapM>0&&f.panels));
    if(level.length)parts.push(short?'테이블 앞뒤 '+length(level[0].shadeGapM)+'('+level[0].shadeDeg+'° 그림자)':'남향 테이블 앞뒤 '+length(level[0].shadeGapM)+'(겨울 해 '+level[0].shadeDeg+'° 그림자, 평지 기준)');
    const flushed=(roofs||[]).flatMap(r=>(r.faces||[]).filter(f=>f.mount==='flush'&&f.aisleM>0&&f.panels));
    if(flushed.length)parts.push(short?'붙임 · 점검 통로 '+length(flushed[0].aisleM):'경사면에 붙임(그림자 간격 없음) · 테이블마다 점검 통로 '+length(flushed[0].aisleM));
    if(p.aisleEvery)parts.push(short?'통로 '+length(p.aisleM)+'·'+p.aisleEvery+'장마다':'통로 '+length(p.aisleM)+'(모듈 '+p.aisleEvery+'장마다)');
    if(p.rowAisleEvery)parts.push(short?'앞뒤 통로 '+length(p.rowAisleM)+'·'+p.rowAisleEvery+'줄마다':'앞뒤 통로 '+length(p.rowAisleM)+'('+p.rowAisleEvery+'줄마다)');
    // A layout saved before 2026-11-12 has no shadeGapM: a row gap above the module gap was the shade pitch.
    const shade=p.shadeGapM??(!p.rowAisleEvery&&p.rowGapM-(p.sideGapM||0)>.001?p.rowGapM:0);
    if(shade>0)parts.push(short?'앞뒤 '+length(p.rowGapM):'앞뒤 줄 간격 '+length(p.rowGapM)+(p.rowGapM-shade>.005?'(겨울 그림자 '+length(shade)+' 포함)':'(겨울 그림자)'));
    const side=p.sideGapM||0;if(side>0&&!(short&&(p.aisleEvery||rule)))parts.push(p.aisleEvery||rule?'모듈 사이 '+length(side):'모듈 간격 약 '+length(side));
    return parts.join(' · ')||'간격 없음';}
  // One roof of calculate()'s roofFaces in words (pf_sales_params.roof_text is the twin): 'ㅅ자 · 용마루 동서 · 경사 10° · 남쪽면
  // 300장 · 북쪽면 200장(남향 거치, 최대 포스트 1.25m)' / '평지붕 · 400장'. 추정 marks a form read from the image (or defaulted).
  const FACE_NAMES={south:'남쪽면',north:'북쪽면',east:'동쪽면',west:'서쪽면',flat:''};
  function roofText(r){if(!r)return '';const est=r.source==='choice'?'':' (추정)';const count=n=>String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',')+'장';
    if(r.form!=='gable')return '평지붕'+est+' · '+count((r.faces||[]).reduce((n,f)=>n+f.panels,0));
    const faces=(r.faces||[]).map(f=>FACE_NAMES[f.face]+' '+count(f.panels)+(!f.panels?'':f.mount==='flush'&&f.aisleM?'(지붕 따라 붙임)':f.face==='north'?'(남향 '+(f.stackRows?f.stackRows+'단 ':'')+'거치, 최대 포스트 '+f.postMaxM.toFixed(2)+'m)'
      :f.mount==='slope'?'(지붕 경사 따라 남향 '+f.tiltDeg+'° 테이블, 최대 포스트 '+f.postMaxM.toFixed(2)+'m)'
      :f.mount==='level'?'(남향 수평 테이블, 최대 포스트 '+f.postMaxM.toFixed(2)+'m)':f.mount==='plane'?'(남향 '+f.tiltDeg+'° 한 면, 최대 포스트 '+f.postMaxM.toFixed(2)+'m)':''));
    return 'ㅅ자 · '+(r.ridge==='ew'?'용마루 동서':'용마루 남북')+est+' · 경사 '+r.pitchDeg+'°'+(r.source==='choice'?'':' 추정')+' · '+faces.join(' · ');}
  function cross(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
  function on(a,b,p){return Math.abs(cross(a,b,p))<EPS&&p[0]>=Math.min(a[0],b[0])-EPS&&p[0]<=Math.max(a[0],b[0])+EPS&&p[1]>=Math.min(a[1],b[1])-EPS&&p[1]<=Math.max(a[1],b[1])+EPS;}
  function ringContains(r,p){let inside=false;for(let i=0,j=r.length-1;i<r.length;j=i++){
    if(on(r[j],r[i],p))return 0;
    if((r[i][1]>p[1])!==(r[j][1]>p[1])&&p[0]<(r[j][0]-r[i][0])*(p[1]-r[i][1])/(r[j][1]-r[i][1])+r[i][0])inside=!inside;
  }return inside?1:-1;}
  function properCross(a,b,c,d){return cross(a,b,c)*cross(a,b,d)<-EPS&&cross(c,d,a)*cross(c,d,b)<-EPS;}
  function inside(rings,rect){
    if(!rect.every(p=>ringContains(rings[0],p)>=0&&rings.slice(1).every(r=>ringContains(r,p)<=0)))return false;
    for(const ring of rings){for(let j=0;j<ring.length-1;j++)for(let i=0;i<4;i++)if(properCross(rect[i],rect[(i+1)%4],ring[j],ring[j+1]))return false;}
    // A small hole completely enclosed by a module must also reject it.
    if(rings.slice(1).some(r=>r.some(p=>ringContains(rect,p)>0)))return false;
    // A notch may enter through an edge without a proper segment crossing
    // (both mouth vertices touch that edge). Corners/midpoints alone miss it.
    if(rings[0].some(p=>ringContains(rect,p)>0))return false;
    // Concave boundary vertices can touch rectangle edges; check edge midpoints too.
    return rect.every((p,i)=>{const q=rect[(i+1)%4],m=[(p[0]+q[0])/2,(p[1]+q[1])/2];return ringContains(rings[0],m)>=0&&rings.slice(1).every(r=>ringContains(r,m)<=0);});
  }
  function overlaps(a,b){
    for(const poly of [a,b])for(let i=0;i<4;i++){
      const q=poly[(i+1)%4],p=poly[i],axis=[q[1]-p[1],p[0]-q[0]],aa=a.map(v=>v[0]*axis[0]+v[1]*axis[1]),bb=b.map(v=>v[0]*axis[0]+v[1]*axis[1]);
      if(Math.max(...aa)<=Math.min(...bb)+EPS||Math.max(...bb)<=Math.min(...aa)+EPS)return false;
    }return true;
  }
  function geometry(input){const g=input?.type==='Feature'?input.geometry:input;if(!g||!['Polygon','MultiPolygon'].includes(g.type))throw new Error('Polygon 또는 MultiPolygon이 필요합니다.');
    let count=0;const parts=g.type==='Polygon'?[g.coordinates]:g.coordinates;
    if(!Array.isArray(parts)||!parts.length)throw new Error('영역이 없습니다.');
    for(const rings of parts){if(!Array.isArray(rings)||!rings.length)throw new Error('영역이 없습니다.');for(const ring of rings){
      if(!Array.isArray(ring)||ring.length<4||ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw new Error('닫힌 경계가 필요합니다.');
      for(const p of ring){number(p[0],'경도',-180,180);number(p[1],'위도',-85,85);count++;}
    }}if(count>10000)throw new Error('경계 꼭짓점은 최대 10,000개입니다.');return g;
  }
  // Coincident edges (an exclusion clipped to the very boundary it is then cut from) can make the clipping library
  // fail ('Unable to complete output ring', or exhaust its sweep tree): one retry on a sub-millimetre coordinate grid
  // (the rule of roof-plan.js); any other error is passed on.
  function clip(operation,features,turf){
    try{return turf[operation](turf.featureCollection(features));}catch(error){
      if(error.name!=='RangeError'&&!/^Unable to complete output ring/.test(error.message||''))throw error;
      return turf[operation](turf.featureCollection(features.map(f=>turf.truncate(f,{precision:9,coordinates:2}))));
    }
  }
  // Keep the actual roof as the frame for alignment, ridge, pitch and eave clearance.
  // Intersect only its packing field. A cadastral cut must never become a new ridge.
  function parcelField(field,limit,turf){
    const lot=turf.feature(geometry(limit));
    if(!turf.booleanValid(lot)||turf.kinks(lot).features.length)throw new Error('선택 필지의 지적 경계를 확인하세요.');
    const f=turf.feature(field);
    // Preserve existing coordinates and row ordering on a fully covered field.
    if(!clip('difference',[f,lot],turf))return field;
    // Leave a centimetre at a cut to avoid rounding across the line in a printed plan.
    // No parcel holes or islands may be lost by buffering, so intersect the original too.
    const clipped=clip('intersect',[f,lot],turf);
    if(!clipped)return null;
    const inner=turf.buffer(lot,-.01,{units:'meters',steps:8});
    if(!inner)return null;
    return clip('intersect',[clipped,inner],turf)?.geometry||null;
  }
  function prepare(g,p,turf,keepouts=[]){
    g=geometry(g);if(!turf||!turf.booleanValid)throw new Error('배치 계산 라이브러리 로딩 실패');
    let f=turf.feature(g);if(!turf.booleanValid(f)||turf.kinks(f).features.length)throw new Error('교차하거나 유효하지 않은 경계입니다.');
    if(!Array.isArray(keepouts)||keepouts.length>100)throw new Error('제외 영역은 최대 100개입니다.');
    for(const k of keepouts){const hole=turf.feature(geometry(k));if(!turf.booleanValid(hole)||turf.kinks(hole).features.length)throw new Error('제외 영역 경계를 확인하세요.');f=clip('difference',[f,hole],turf);if(!f)return [];}
    if(p.setbackM>0){f=turf.buffer(f,-p.setbackM,{units:'meters',steps:8});if(!f?.geometry)return [];}
    return f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
  }
  function projection(rings,alignment){
    const points=rings[0].slice(0,-1),lng=points.reduce((s,p)=>s+p[0],0)/points.length,lat=points.reduce((s,p)=>s+p[1],0)/points.length;
    const sx=111320*Math.cos(lat*Math.PI/180),sy=111000;
    let angle=0,longest=0;
    if(alignment==='roof')for(let i=0;i<points.length;i++){const next=points[(i+1)%points.length],dx=(next[0]-points[i][0])*sx,dy=(next[1]-points[i][1])*sy,d=dx*dx+dy*dy;
      // Polygon winding/start vertex must not reverse a module's tilt direction.
      const a=((Math.atan2(dy,dx)+Math.PI/2)%Math.PI+Math.PI)%Math.PI-Math.PI/2;
      if(d>longest+EPS||(Math.abs(d-longest)<=EPS&&a<angle)){longest=d;angle=a;}}
    return frameAt(rings,angle);
  }
  // The layout frame of a boundary turned to `angle` (radians from east): x' along it, y' across (north-ish for |angle| < 90°).
  function frameAt(rings,angle){
    const points=rings[0].slice(0,-1),lng=points.reduce((s,p)=>s+p[0],0)/points.length,lat=points.reduce((s,p)=>s+p[1],0)/points.length;
    const sx=111320*Math.cos(lat*Math.PI/180),sy=111000,c=Math.cos(angle),s=Math.sin(angle);
    const forward=p=>{const x=(p[0]-lng)*sx,y=(p[1]-lat)*sy;return [x*c+y*s,-x*s+y*c];};
    const inverse=p=>[(p[0]*c-p[1]*s)/sx+lng,(p[0]*s+p[1]*c)/sy+lat];
    return {rings:rings.map(r=>r.map(forward)),forward,inverse,angle};
  }
  // Polygons in a layout frame cut by the line y' = at, keeping the part above (sign 1) or below (-1): Sutherland-Hodgman on
  // every ring (a half-plane is convex, so concave rings are cut right; a ring split in two keeps a zero-width seam on the
  // line, which no module strip crosses). Rings left without area are dropped.
  function shoelace(r){let a=0;for(let i=0;i<r.length-1;i++)a+=r[i][0]*r[i+1][1]-r[i+1][0]*r[i][1];return a/2;}
  function clipRing(ring,at,sign){const pts=ring.slice(0,-1),out=[];
    for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length],ia=(a[1]-at)*sign>=0,ib=(b[1]-at)*sign>=0;
      if(ia)out.push(a);if(ia!==ib){const t=(at-a[1])/(b[1]-a[1]);out.push([a[0]+t*(b[0]-a[0]),at]);}}
    if(out.length<3)return null;out.push(out[0]);return Math.abs(shoelace(out))>1e-6?out:null;}
  function clipHalf(polys,at,sign){const out=[];for(const rings of polys){const shell=clipRing(rings[0],at,sign);if(shell)out.push([shell,...rings.slice(1).map(r=>clipRing(r,at,sign)).filter(Boolean)]);}return out;}
  function areaOf(polys){return polys.reduce((n,rings)=>n+Math.abs(shoelace(rings[0]))-rings.slice(1).reduce((m,r)=>m+Math.abs(shoelace(r)),0),0);}
  // The line y' above which `pct` % of the polygons' area lies (40 bisection steps).
  function farCut(polys,pct){const total=areaOf(polys),ys=polys.flatMap(rings=>rings[0].map(q=>q[1]));let lo=Math.min(...ys),hi=Math.max(...ys);
    if(!(pct>0)||!(total>0))return hi;
    for(let i=0;i<40;i++){const mid=(lo+hi)/2;if(areaOf(clipHalf(polys,mid,1))>total*pct/100)lo=mid;else hi=mid;}
    return (lo+hi)/2;}
  function packRectangles(cells){
    const remaining=new Map(cells.map(c=>[c.x+','+c.y,c])),features=[];let groups=0;
    // Work on connected components so distant small islands do not inflate the
    // histogram. Every emitted array is a complete rectangle, at least 2 x 2.
    while(remaining.size){const seed=remaining.values().next().value,component=[seed];remaining.delete(seed.x+','+seed.y);
      for(let i=0;i<component.length;i++){const c=component[i];for(const [x,y] of [[c.x-1,c.y],[c.x+1,c.y],[c.x,c.y-1],[c.x,c.y+1]]){const key=x+','+y,next=remaining.get(key);if(next){component.push(next);remaining.delete(key);}}}
      if(component.length<4)continue;
      const minX=Math.min(...component.map(c=>c.x)),maxX=Math.max(...component.map(c=>c.x)),minY=Math.min(...component.map(c=>c.y)),maxY=Math.max(...component.map(c=>c.y)),width=maxX-minX+1,height=maxY-minY+1;
      if(width<2||height<2)continue;
      const grid=Array.from({length:height},()=>Array(width).fill(null));for(const c of component)grid[c.y-minY][c.x-minX]=c;
      for(;;){const heights=Array(width).fill(0);let best=null;
        for(let y=0;y<height;y++){const stack=[];for(let x=0;x<=width;x++){
          const h=x===width?0:(heights[x]=grid[y][x]?heights[x]+1:0);let start=x;
          while(stack.length&&stack.at(-1).h>h){const top=stack.pop(),w=x-top.x;start=top.x;if(top.h>=2&&w>=2&&(!best||w*top.h>best.area))best={x:top.x,y:y-top.h+1,w,h:top.h,area:w*top.h};}
          if(h&&(!stack.length||stack.at(-1).h<h))stack.push({x:start,h});
        }}
        if(!best)break;
        const id='array-'+(++groups);
        for(let row=0;row<best.h;row++)for(let col=0;col<best.w;col++){const y=best.y+row,x=best.x+col,f=grid[y][x].feature;Object.assign(f.properties,{arrayId:id,arrayRow:row,arrayColumn:col,arrayRows:best.h,arrayColumns:best.w});features.push(f);grid[y][x]=null;}
      }
    }
    return {features,groups};
  }
  // ---- Centred rows --------------------------------------------------------------------------------------------
  // x-intervals where a module strip between y0 and y1 lies inside the usable area (polygons in the layout frame, holes
  // included): the scan line through the middle of the strip, minus every stretch of boundary that runs inside it.
  // An edge on the strip's own top or bottom line (a row flush with the limit line) does not block it.
  const SPAN_TOL=1e-6;
  function spans(usable,y0,y1){
    const ym=(y0+y1)/2,out=[];
    for(const rings of usable){const cuts=[],blocked=[];
      for(const ring of rings)for(let i=0;i<ring.length-1;i++){const a=ring[i],b=ring[i+1],flat=a[1]===b[1],at=y=>a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]);
        if((a[1]>ym)!==(b[1]>ym))cuts.push(at(ym));
        const lo=Math.max(Math.min(a[1],b[1]),y0+SPAN_TOL),hi=Math.min(Math.max(a[1],b[1]),y1-SPAN_TOL);
        if(lo<=hi)blocked.push(flat?[Math.min(a[0],b[0]),Math.max(a[0],b[0])]:[Math.min(at(lo),at(hi)),Math.max(at(lo),at(hi))]);}
      cuts.sort((m,n)=>m-n);
      for(let i=0;i+1<cuts.length;i+=2){let pieces=[[cuts[i],cuts[i+1]]];
        for(const [from,to] of blocked){const next=[];for(const [pa,pb] of pieces){if(to<=pa||from>=pb){next.push([pa,pb]);continue;}if(from>pa)next.push([pa,from]);if(to<pb)next.push([to,pb]);}pieces=next;}
        for(const [pa,pb] of pieces)if(pb-pa>2*SPAN_TOL)out.push([pa+SPAN_TOL,pb-SPAN_TOL]);}
    }
    return out.sort((m,n)=>m[0]-n[0]);
  }
  // The whole tables (all `rows` of the stack) of one row band whose lowest row starts at y0, one per free interval:
  // [{a, b (the interval), n (modules in a row), len, x (first module: centred in the interval), end}].
  function bandTables(usable,y0,w,h,rows,side){
    const stepX=w+side,out=[];
    for(const [a,b] of spans(usable,y0,y0+rows*h)){const n=Math.floor((b-a+side)/stepX+1e-9);if(n<=0)continue;const len=n*w+(n-1)*side,x=a+((b-a)-len)/2;out.push({a,b,n,len,x,end:x+len});}
    return out;
  }
  // Straight columns: tables of consecutive bands that hold the same number of modules stand on the same columns — in
  // the middle of the stretch all of them can use — instead of each band being centred on its own (a slightly slanted
  // limit moved every band a little, which left the block's edges ragged). A band joins only while no band of the
  // group is moved more than `tolerance` from its own centred place: a notch that shifts a band further keeps that band
  // centred by itself. bands: bandTables() of each band, in order.
  function alignTables(bands,tolerance){
    const groups=[];let open=[];
    for(const tables of bands){const next=[];
      for(const t of tables){
        const g=open.find(g=>{if(next.includes(g)||g.n!==t.n)return false;
          const lo=Math.max(g.lo,t.a),hi=Math.min(g.hi,t.b-t.len),x=(lo+hi)/2;
          return lo<=hi+1e-9&&x>=Math.max(g.most,t.x)-tolerance&&x<=Math.min(g.least,t.x)+tolerance;});
        if(g){g.lo=Math.max(g.lo,t.a);g.hi=Math.min(g.hi,t.b-t.len);g.least=Math.min(g.least,t.x);g.most=Math.max(g.most,t.x);g.tables.push(t);next.push(g);}
        else{const made={n:t.n,lo:t.a,hi:t.b-t.len,least:t.x,most:t.x,tables:[t]};groups.push(made);next.push(made);}}
      open=next;}
    for(const g of groups){if(g.tables.length<2)continue;const x=(g.lo+g.hi)/2;for(const t of g.tables){t.x=x;t.end=x+t.len;}}
    return bands;
  }
  // The modules of one row band: [{x, row}]. The whole tables stand where `tables` says (bandTables: centred in every
  // free interval; alignTables puts them on common columns). Where only some rows of the stack fit (a slanted limit, a
  // narrow strip) those rows continue on the column positions of the whole tables next to them, or stand centred on
  // their own. `lone`: for a band without any whole table, the runs of each of its rows (bandTables of one row).
  function bandFill(usable,y0,w,h,rows,side,tables,lone){
    const stepX=w+side,out=[],run=(a,b)=>{const n=Math.floor((b-a+side)/stepX+1e-9);return n>0?{x:a+((b-a)-(n*w+(n-1)*side))/2,n}:null;};
    // a band no whole table fits in: its single rows, where calculate() put them (on the columns of the band next to it)
    if(lone){lone.forEach((runs,row)=>{for(const r of runs)for(let i=0;i<r.n;i++)out.push({x:r.x+i*stepX,row});});return out;}
    tables=tables||bandTables(usable,y0,w,h,rows,side);
    for(const t of tables)for(let i=0;i<t.n;i++)for(let row=0;row<rows;row++)out.push({x:t.x+i*stepX,row});
    if(rows===1)return out;
    for(let row=0;row<rows;row++)for(const [a,b] of spans(usable,y0+row*h,y0+(row+1)*h)){
      const near=tables.filter(t=>t.x>=a-1e-5&&t.end<=b+1e-5);
      if(!near.length){const r=run(a,b);if(r)for(let i=0;i<r.n;i++)out.push({x:r.x+i*stepX,row});continue;}
      for(let x=near[0].x-stepX;x>=a-1e-9;x-=stepX)out.push({x,row});
      near.forEach((t,i)=>{const limit=i+1<near.length?near[i+1].x-side:b;for(let x=t.end+side;x+w<=limit+1e-9;x+=stepX)out.push({x,row});});
    }
    return out;
  }
  // A stub is a short run of modules at an end of the layout (nothing beyond it on that side) that covers less than
  // STUB_SHARE of the row it stands on: the corner a slanted limit leaves. It is left out, so the free strip along that
  // limit stays even (owner, 2026-11-21: "가장자리가 even하게 비도록 … 리포트에서 봤을 때 보기 좋지"). A row that is as long
  // as its neighbour, the rows of a narrow wing and a lone row are no stubs. cells: [{y: row line, rect}].
  const STUB_SHARE=1/3;
  function trimStubs(cells,stepX){
    for(let turn=0;turn<4;turn++){
      const lines=new Map();for(const c of cells){if(!lines.has(c.y))lines.set(c.y,[]);lines.get(c.y).push(c);}
      const runs=new Map();
      for(const [y,list] of lines){list.sort((a,b)=>a.rect[0][0]-b.rect[0][0]);const out=[];
        for(const c of list){const last=out.at(-1);if(last&&c.rect[0][0]-last.at(-1).rect[0][0]<stepX+1e-6)last.push(c);else out.push([c]);}
        runs.set(y,out.map(run=>({run,from:run[0].rect[0][0],to:run.at(-1).rect[1][0]})));}
      const over=(a,b)=>Math.min(a.to,b.to)-Math.max(a.from,b.from)>1e-6,drop=new Set();
      for(const [y,list] of runs)for(const r of list)for(const side of [1,-1]){
        if((runs.get(y+side)||[]).some(o=>over(o,r)))continue;
        const base=(runs.get(y-side)||[]).filter(o=>over(o,r));if(!base.length)continue;
        if(r.run.length<Math.max(...base.map(o=>o.run.length))*STUB_SHARE){r.run.forEach(c=>drop.add(c));break;}
      }
      if(!drop.size)break;cells=cells.filter(c=>!drop.has(c));
    }
    return cells;
  }
  // ---- User exclusion zones (설치 제외 영역) ----------------------------------------------------------------
  // A free-hand stroke becomes a small valid polygon. Few vertices keep the fill fast (a 300-vertex zone cost
  // about five times a 40-vertex one). A zone the engine or the server contract would reject is never returned.
  const ZONE_MAX=100,ZONE_VERTEX_MAX=64,PATH_VERTEX_MAX=24,ZONE_MIN_AREA_M2=.2,ZONE_TOLERANCE_M=.15,PATH_WIDTH_MIN=.3,PATH_WIDTH_MAX=5,PATH_WIDTH_DEFAULT=1;
  const ZONE_TEXT={small:'제외 영역이 너무 작습니다. 0.2㎡ 이상으로 다시 그려 주세요.',short:'선이 너무 짧습니다. 지도 위를 누른 채 끌어서 경로를 그려 주세요.',
    shape:'제외 영역 모양을 인식하지 못했습니다. 선이 겹치지 않게 다시 그려 주세요.',width:'경로 폭은 '+PATH_WIDTH_MIN+' ~ '+PATH_WIDTH_MAX+' m 범위로 입력하세요.',kind:'제외 영역 종류를 확인하세요.'};
  // Douglas-Peucker on local metres (entries are [x, y, ...]); end points are kept.
  function simplifyOpen(points,tolerance){
    if(points.length<3)return points.slice();
    const keep=new Uint8Array(points.length),stack=[[0,points.length-1]];keep[0]=keep[points.length-1]=1;
    while(stack.length){const [a,b]=stack.pop(),ax=points[a][0],ay=points[a][1],dx=points[b][0]-ax,dy=points[b][1]-ay,len=dx*dx+dy*dy;let worst=0,index=-1;
      for(let i=a+1;i<b;i++){const px=points[i][0]-ax,py=points[i][1]-ay,t=len?Math.max(0,Math.min(1,(px*dx+py*dy)/len)):0,d=Math.hypot(px-t*dx,py-t*dy);if(d>worst){worst=d;index=i;}}
      if(worst>tolerance){keep[index]=1;stack.push([a,index],[index,b]);}}
    return points.filter((_,i)=>keep[i]);
  }
  // A ring (open vertex list) is simplified as two halves between its first vertex and the vertex farthest from it.
  function simplifyRing(points,tolerance){
    if(points.length<4)return points.slice();
    let far=1,best=-1;for(let i=1;i<points.length;i++){const d=Math.hypot(points[i][0]-points[0][0],points[i][1]-points[0][1]);if(d>best){best=d;far=i;}}
    return simplifyOpen(points.slice(0,far+1),tolerance).concat(simplifyOpen(points.slice(far).concat([points[0]]),tolerance).slice(1,-1));
  }
  // Simplify to the tolerance; a very long or jittery stroke gets a coarser tolerance in small steps until it fits the bound.
  function bounded(points,tolerance,max,closed){const run=closed?simplifyRing:simplifyOpen;let out=run(points,tolerance);for(let i=0;out.length>max&&i<60;i++){tolerance*=1.25;out=run(points,tolerance);}return out.length>max?out.filter((_,i)=>i%Math.ceil(out.length/max)===0):out;}
  function zoneParts(g){return g.type==='Polygon'?[g.coordinates]:g.coordinates;}
  function zoneVertices(g){return zoneParts(g).reduce((n,rings)=>n+rings.reduce((m,r)=>m+r.length-1,0),0);}
  // The test prepare() applies to every keepout, plus the ring nesting rules the server checks and turf does not:
  // a hole lies inside its shell, holes do not contain each other and no part lies inside another part.
  function validZone(g,turf){try{
    const f=turf.feature(geometry(g));if(!turf.booleanValid(f)||turf.kinks(f).features.length)return false;
    const parts=zoneParts(g),origin=parts[0][0][0],sx=111320*Math.cos(origin[1]*Math.PI/180),polygons=parts.map(rings=>rings.map(r=>r.slice(0,-1).map(c=>[(c[0]-origin[0])*sx,(c[1]-origin[1])*111000])));
    const interior=(rings,q)=>ringContains(rings[0],q)>0&&rings.slice(1).every(h=>ringContains(h,q)<0);
    for(const rings of polygons)for(let i=1;i<rings.length;i++){
      if(!rings[i].some(q=>ringContains(rings[0],q)>0)||rings[i].some(q=>ringContains(rings[0],q)<0))return false;
      for(let j=1;j<rings.length;j++)if(j!==i&&rings[i].some(q=>ringContains(rings[j],q)>0))return false;}
    for(let a=0;a<polygons.length;a++)for(let b=0;b<polygons.length;b++)if(a!==b&&polygons[b][0].some(q=>interior(polygons[a],q)))return false;
    return true;
  }catch(_){return false;}}
  function zoneFromStroke(points,options,turf){
    const kind=options?.kind;
    if(!turf||!turf.booleanValid)throw new Error('배치 계산 라이브러리 로딩 실패');
    if(kind!=='area'&&kind!=='path'&&kind!=='polygon')throw new Error(ZONE_TEXT.kind);
    let widthM=PATH_WIDTH_DEFAULT;
    if(kind==='path'){const w=options.widthM;if(w!==undefined&&w!==null&&w!=='')widthM=typeof w==='boolean'?NaN:Number(w);if(!Number.isFinite(widthM)||widthM<PATH_WIDTH_MIN||widthM>PATH_WIDTH_MAX)throw new Error(ZONE_TEXT.width);}
    const tiny=kind==='path'?ZONE_TEXT.short:ZONE_TEXT.small;
    if(!Array.isArray(points)||points.length<2)throw new Error(tiny);
    const input=points.map(p=>[Number(Array.isArray(p)?p[0]:p?.lng),Number(Array.isArray(p)?p[1]:p?.lat)]);
    if(input.some(p=>!Number.isFinite(p[0])||!Number.isFinite(p[1])||Math.abs(p[0])>180||Math.abs(p[1])>85))throw new Error(ZONE_TEXT.shape);
    const lng0=input[0][0],lat0=input[0][1],sx=111320*Math.cos(lat0*Math.PI/180),sy=111000;
    // Local metres; the third entry keeps the exact input coordinate so untouched vertices are returned as given.
    const metric=p=>[(p[0]-lng0)*sx,(p[1]-lat0)*sy,p],m=[];
    for(const p of input.map(metric)){const q=m.at(-1);if(!q||Math.hypot(p[0]-q[0],p[1]-q[1])>.01)m.push(p);}
    let feature;
    if(kind==='path'){
      let length=0;for(let i=1;i<m.length;i++)length+=Math.hypot(m[i][0]-m[i-1][0],m[i][1]-m[i-1][1]);
      if(m.length<2||length<PATH_WIDTH_MIN)throw new Error(tiny);
      feature=turf.buffer(turf.lineString(bounded(m,ZONE_TOLERANCE_M,PATH_VERTEX_MAX,false).map(p=>p[2])),widthM/2,{units:'meters',steps:4});
    }else{
      if(m.length>1&&Math.hypot(m[0][0]-m.at(-1)[0],m[0][1]-m.at(-1)[1])<=.01)m.pop();
      // Clicked vertices are kept as drawn; a free-hand outline is simplified to about 15 cm.
      const ring=kind==='polygon'&&m.length<=ZONE_VERTEX_MAX?m:bounded(m,ZONE_TOLERANCE_M,ZONE_VERTEX_MAX,true);
      if(ring.length<3)throw new Error(tiny);
      const co=ring.map(p=>p[2]);co.push(co[0]);feature=turf.polygon([co]);
    }
    if(!feature?.geometry)throw new Error(ZONE_TEXT.shape);
    // Self-crossing outline: split at the crossings, merge the pieces, then weld lobes that only touch at a point.
    const repair=g=>{
      if(validZone(g,turf))return g;
      let merged=null;
      try{const pieces=turf.unkinkPolygon(turf.feature(g)).features;merged=pieces.length>1?turf.union(turf.featureCollection(pieces)):pieces[0]||null;}catch(_){merged=null;}
      try{const welded=turf.buffer(merged||turf.feature(g),.02,{units:'meters',steps:2});if(welded?.geometry)return welded.geometry;}catch(_){/* validated by the caller */}
      return merged?.geometry||g;
    };
    // Coarser copy of the repaired outline. Holes are optional detail: one that no longer lies inside its shell, meets
    // another hole or is under 1 m2 is dropped (the zone then excludes that spot as well), and after a few passes all
    // holes are dropped so that the outline alone has to fit the vertex bound.
    const ringArea=r=>{let a=0;for(let i=0;i<r.length;i++){const u=r[i],v=r[(i+1)%r.length];a+=u[0]*v[1]-v[0]*u[1];}return Math.abs(a)/2;};
    const simplified=(g,tolerance,holes)=>{
      const polygons=[];
      for(const rings of zoneParts(g)){
        const shell=simplifyRing(rings[0].slice(0,-1).map(metric),tolerance);if(shell.length<3)continue;
        const kept=[shell];
        if(holes)for(const source of rings.slice(1)){const hole=simplifyRing(source.slice(0,-1).map(metric),tolerance);
          if(hole.length<3||ringArea(hole)<1||!hole.every(q=>ringContains(shell,q)>0)||kept.slice(1).some(other=>hole.some(q=>ringContains(other,q)>=0)||other.some(q=>ringContains(hole,q)>=0)))continue;
          kept.push(hole);}
        polygons.push(kept.map(r=>{const co=r.map(q=>q[2]);co.push(co[0]);return co;}));}
      return !polygons.length?null:polygons.length===1?{type:'Polygon',coordinates:polygons[0]}:{type:'MultiPolygon',coordinates:polygons};
    };
    const base=repair(feature.geometry);let zone=base;
    for(let tolerance=.03,pass=0;zoneVertices(zone)>ZONE_VERTEX_MAX||!validZone(zone,turf);pass++,tolerance*=1.6){
      if(pass>=14)throw new Error(ZONE_TEXT.shape);
      const small=simplified(base,tolerance,pass<4);if(!small)throw new Error(tiny);
      zone=validZone(small,turf)?small:repair(small);
    }
    // Millimetre precision keeps saved documents small; fall back to the exact outline if rounding breaks validity.
    const round=v=>Math.round(v*1e8)/1e8,rounded={type:zone.type,coordinates:zone.type==='Polygon'?zone.coordinates.map(r=>r.map(p=>[round(p[0]),round(p[1])])):zone.coordinates.map(rings=>rings.map(r=>r.map(p=>[round(p[0]),round(p[1])])))};
    if(validZone(rounded,turf))zone=rounded;
    if(!validZone(zone,turf))throw new Error(ZONE_TEXT.shape);
    if(turf.area(turf.feature(zone))<ZONE_MIN_AREA_M2)throw new Error(tiny);
    return zone;
  }
  // One manual module centred on a point, aligned like the automatic fill of the area that holds the point.
  function panelAt(g,p,point,turf){
    p=spec(p);g=geometry(g);const sources=g.type==='Polygon'?[g.coordinates]:g.coordinates,source=sources.find(c=>{const frame=projection(c,'south');return ringContains(frame.rings[0],frame.forward(point))>=0;})||sources[0];
    const pr=projection(source,p.alignment),c=pr.forward(point),w=p.orientation==='landscape'?p.heightM:p.widthM,h=(p.orientation==='landscape'?p.widthM:p.heightM)*Math.cos(p.tiltDeg*Math.PI/180);
    const co=[[c[0]-w/2,c[1]-h/2],[c[0]+w/2,c[1]-h/2],[c[0]+w/2,c[1]+h/2],[c[0]-w/2,c[1]+h/2]].map(pr.inverse);co.push(co[0]);
    return {type:'Feature',properties:{tiltDeg:p.tiltDeg,azimuthDeg:((180-pr.angle*180/Math.PI)%360+360)%360},geometry:{type:'Polygon',coordinates:[co]}};
  }
  const thousands=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,',');
  function calculate(input,turf,progress){
    const started=typeof performance!=='undefined'?performance.now():Date.now();let panels=[],tested=0,limited='';
    const empty=(status,reason)=>({type:'FeatureCollection',features:[],status,reason,contractVersion:VERSION,engineVersion:ENGINE,inputVersion:input.inputVersion});
    try{
      const p=spec(input.panelSpec),g=geometry(input.geometry),budget=Math.min(1000000,input.candidateBudget||350000),maxPanels=Math.min(20000,input.maxPanels||20000),rectangular=input.arrayPacking==='rectangular';
      // Land (rows facing south): every row stands on ONE column lattice placed about the middle of the field, so the
      // columns run straight through the whole layout and it sits centred like a roof's (owner, 2026-11-22: "토지 …
      // 이것도 지붕형처럼 같은 방식으로 센터를 기준으로 찼으면"). A slanted or notched parcel gave each row its own centre,
      // which shifted rows against each other by part of a module. Roofs keep their own per-row centring.
      const common=!rectangular&&p.alignment==='south';
      const sources=g.type==='Polygon'?[g.coordinates]:g.coordinates;
      // 이격 여유율: every boundary (each roof on its own) keeps edgePct % of its area free — drawn in all around by the
      // distance that removes it (or, for a spec saved with marginSide 'north', as a strip along its north side); exclusion
      // zones are cut from that inner field and the modules are placed inside it.
      let field=g;const edgeInsetM=[];
      if(p.edgePct>0){
        if(!turf||!turf.booleanValid)throw new Error('배치 계산 라이브러리 로딩 실패');
        const outline=turf.feature(g);if(!turf.booleanValid(outline)||turf.kinks(outline).features.length)throw new Error('교차하거나 유효하지 않은 경계입니다.');
        const kept=[];for(const rings of sources){const drawn=p.marginSide==='north'?northStrip(rings,p.edgePct,turf):edgeInset(rings,p.edgePct,turf);edgeInsetM.push(drawn.insetM);kept.push(...drawn.parts);}
        field={type:'MultiPolygon',coordinates:kept};
      }
      if(input.parcelBoundary!=null){
        field=parcelField(field,input.parcelBoundary,turf);
        if(!field)return empty('empty','선택 필지 안에 모듈을 온전히 놓을 지붕 면적이 없습니다.');
      }
      const parts=prepare(field,p,turf,input.keepouts);
      if(!parts.length)return empty('empty','경계·설치 제외 영역을 빼면 패널을 놓을 수 있는 영역이 없습니다.');
      // Validate components before assigning usable fragments to their original roof.
      if(sources.length>1){const fs=sources.map(c=>turf.polygon(c)),area=fs.reduce((s,f)=>s+turf.area(f),0),u=clip('union',fs,turf);if(u&&Math.abs(area-turf.area(u))>Math.max(.001,area*1e-8))return empty('invalid','영역끼리 겹칩니다. 경계를 수정하세요.');}
      const w=p.orientation==='landscape'?p.heightM:p.widthM,slopeM=p.orientation==='landscape'?p.widthM:p.heightM,rows=Math.floor(p.stackRows),rowsAll=rows,stepX=w+p.sideGapM;
      const feature=(rect,pr,tilt,azimuth,extra)=>{const co=rect.map(pr.inverse);co.push(co[0]);return {type:'Feature',properties:{panelIndex:0,tiltDeg:tilt,azimuthDeg:azimuth,...extra},geometry:{type:'Polygon',coordinates:[co]}};};
      const azimuthOf=deg=>((deg%360)+360)%360;
      // One area in one frame filled with modules of one tilt (plan depth slope × cos tilt) and direction: the modules (the
      // best pass), partial when a limit was reached (`limited` then says which).
      // Even all the way round: every row band is centred between its own limits (the edge line, an exclusion zone),
      // bands of the same length share their columns (alignTables: straight block edges), corner stubs are left out
      // (trimStubs) and the rows as a block are balanced between the two ends of the field, so the free strip neither
      // collects on one side nor is broken by a few modules.
      // Arrays that must be whole rectangles (arrayPacking 'rectangular') keep one lattice, which is centred as a block.
      // rowGap: the free depth between two tables (a roof's 23° gap, a flush roof's aisle); else the spec's row gap
      // stack: the module rows of a table here (a north face's shorter tables); else the spec's stackRows
      function fill(usable,pr,tilt,azimuth,extra,roofIndex,rowGap,stack){
        if(!usable.length)return [];
        const rows=stack||rowsAll,h=slopeM*Math.cos(tilt*Math.PI/180),blockH=rows*h,stepY=blockH+(rowGap??p.rowGapM);
        const ring=usable.flatMap(part=>part[0]),xs=ring.map(q=>q[0]),ys=ring.map(q=>q[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),room=maxPanels-panels.length;
        let best=[],bestGroups=Infinity,bestLean=Infinity,bestBox=null,bestAt=null;
        // One pass: the modules of the layout whose first row band starts at y0 (and, for one lattice, first column at x0).
        // null when a limit was reached.
        const pass=(x0,y0)=>{const cells=[];while(y0>minY-stepY+EPS)y0-=stepY;while(x0>minX-stepX+EPS)x0-=stepX;
          const add=(x,yy,col,line)=>{const rect=[[x,yy],[x+w,yy],[x+w,yy+h],[x,yy+h]];if(usable.some(rings=>inside(rings,rect)))cells.push({x:col,y:line,rect});};
          if(common){
            // each row of each band: the lattice columns (x0 + k·stepX) that lie wholly in one of its free intervals
            for(let band=0,y=y0;y+h<=maxY+EPS;y=y0+(++band)*stepY){
              for(let row=0;row<rows;row++){const yy=y+row*h;
                for(const [a,b] of spans(usable,yy,yy+h))for(let k=Math.ceil((a-x0)/stepX-1e-9),x=x0+k*stepX;x+w<=b+1e-9;k++,x=x0+k*stepX){
                  if(++tested>budget){limited='candidates';return null;}add(x,yy,k,band*rows+row);}}
              if(cells.length>room){limited='panels';return null;}
            }
            return trimStubs(cells,stepX);
          }
          // Every band's whole tables; a band without one gives its single rows instead. In row order they are put on
          // common columns where they hold the same number of modules (alignTables).
          const plan=[];if(!rectangular){const order=[];
            for(let band=0,y=y0;y+h<=maxY+EPS;y=y0+(++band)*stepY){const tables=bandTables(usable,y,w,h,rows,p.sideGapM),entry={tables,lone:null};
              if(tables.length||rows===1)order.push(tables);else{entry.lone=[];for(let row=0;row<rows;row++){const runs=bandTables(usable,y+row*h,w,h,1,p.sideGapM);entry.lone.push(runs);order.push(runs);}}
              plan.push(entry);}
            alignTables(order,w/4);}
          for(let band=0,y=y0;y+h<=maxY+EPS;y=y0+(++band)*stepY){
            if(rectangular)for(let col=0,x=x0;x+w<=maxX+EPS;x=x0+(++col)*stepX){if(++tested>budget){limited='candidates';return null;}for(let row=0;row<rows;row++)add(x,y+row*h,col,band*rows+row);}
            else for(const m of bandFill(usable,y,w,h,rows,p.sideGapM,plan[band].tables,plan[band].lone)){if(++tested>budget){limited='candidates';return null;}add(m.x,y+m.row*h,0,band*rows+m.row);}
            if(cells.length>room){limited='panels';return null;}
          }
          return rectangular?cells:trimStubs(cells,stepX);};
        // Keeps a pass when it places more modules, or as many in fewer arrays, or as many with more even free strips.
        const consider=(cells,at)=>{
          const packed=rectangular?packRectangles(cells.map(c=>({x:c.x,y:c.y,feature:feature(c.rect,pr,tilt,azimuth,extra)}))):{features:cells.map(c=>feature(c.rect,pr,tilt,azimuth,extra)),groups:0};
          let box=null;for(const f of packed.features)for(const c of f.geometry.coordinates[0].slice(0,4)){const q=pr.forward(c);box=box?[Math.min(box[0],q[0]),Math.max(box[1],q[0]),Math.min(box[2],q[1]),Math.max(box[3],q[1])]:[q[0],q[0],q[1],q[1]];}
          const lean=box?Math.abs((box[2]-minY)-(maxY-box[3]))+(rectangular||common?Math.abs((box[0]-minX)-(maxX-box[1])):0):Infinity;
          const better=packed.features.length>best.length||(packed.features.length===best.length&&(packed.groups<bestGroups||(packed.groups===bestGroups&&lean<bestLean-1e-6)));
          if(better){best=packed.features;bestGroups=packed.groups;bestLean=lean;bestBox=box;bestAt=at;}
          if(progress)progress({tested,panels:panels.length+best.length,budget});return better;};
        search:{
          // land: the lattice about the field's middle line — a column on it, or the gap between two columns on it
          const mid=(minX+maxX)/2,anchors=[mid-w/2,mid+p.sideGapM/2];
          const starts=rectangular?[0,.25,.5,.75].flatMap(ox=>[0,.25,.5,.75].map(oy=>[minX-stepX+ox*stepX,minY-stepY+oy*stepY]))
            :common?anchors.flatMap(ax=>Array.from({length:8},(_,k)=>[ax,minY-stepY+(k+1)/8*stepY]))
            :Array.from({length:8},(_,k)=>[minX-stepX,minY-stepY+(k+1)/8*stepY]);
          for(const at of starts){const cells=pass(at[0],at[1]);if(!cells)break search;consider(cells,at);}
          // A roof's band that only just fits (a table two modules deep in a face a few cm deeper): the eighth steps above miss
          // it but at the field's own edge, where a roof turned off east-west (its outline rounded to the millimetre) is a hair
          // off — 음성 용계리 301-6 (2026-12-06), 25° off, kept one row of its 5.0 m south face instead of two. A band laid
          // EDGE_FIT_M inside the bottom or the top edge counts when it places more modules.
          if(!rectangular&&!common)for(const y of [minY+EDGE_FIT_M,maxY-EDGE_FIT_M-blockH]){const at=[minX-stepX,y],cells=pass(at[0],at[1]);
            if(!cells)break search;if(cells.length>best.length)consider(cells,at);}
          // Balance: move the layout by half the difference of the free strips at its two ends (both ways for one
          // lattice). The move is kept only when it loses no module; a limit reached here leaves the layout as it is.
          for(let turn=0;turn<2&&bestBox;turn++){const dx=rectangular||common?((minX-bestBox[0])+(maxX-bestBox[1]))/2:0,dy=((minY-bestBox[2])+(maxY-bestBox[3]))/2;
            if(Math.abs(dx)<.001&&Math.abs(dy)<.001)break;const at=[bestAt[0]+dx,bestAt[1]+dy],cells=pass(at[0],at[1]);if(!cells){limited='';break;}if(!consider(cells,at))break;}
        }
        for(const f of best)if(f.properties.arrayId!==undefined)f.properties.arrayId='roof-'+roofIndex+'-'+f.properties.arrayId;
        return best;
      }
      // Roof forms (roof layouts along the roof line; not land, not the roof planner's rectangular arrays): one entry per roof
      // in `roofFaces` — its form, ridge, pitch, faces with their module counts and post heights, and the ridge / north limit
      // lines for the drawings.
      const forms=Array.isArray(input.roofForms)?input.roofForms:[],roofFaces=[],withForms=p.alignment==='roof'&&!rectangular;
      const r2=v=>Math.round(v*100)/100;
      for(let si=0;si<sources.length;si++){const source=sources[si];
        // Keep the roof's original direction across all obstacle fragments. An obstacle's edge must never become a
        // new roof direction.
        const roof=turf.polygon(source),mine=parts.filter(part=>turf.booleanPointInPolygon(turf.point(part[0][0]),roof));
        if(!mine.length)continue;
        const form=withForms?roofForm(p,forms[si]):null;
        if(form&&form.form==='gable'){
          // The ridge runs along the axis of the frame that is closer to the direction asked (east-west or north-south);
          // it lies in the middle of the roof across that axis. The face on the +y' side slopes down toward +y'.
          const base=projection(source,'roof'),ew=Math.abs(base.angle)<=Math.PI/4+1e-12,ridge=form.ridge||(ew?'ew':'ns');
          const angle=(ridge==='ew')===ew?base.angle:base.angle<0?base.angle+Math.PI/2:base.angle-Math.PI/2;
          const pr=frameAt(source,angle),xs=pr.rings[0].map(q=>q[0]),ys=pr.rings[0].map(q=>q[1]),ridgeY=(Math.min(...ys)+Math.max(...ys))/2;
          const usable=mine.map(part=>part.map(r=>r.map(pr.forward))),deg=angle*180/Math.PI,azUp=azimuthOf(-deg),azDown=azimuthOf(180-deg);
          let up=clipHalf(usable,ridgeY,1);const down=clipHalf(usable,ridgeY,-1),line=y=>[[Math.min(...xs),y],[Math.max(...xs),y]].map(pr.inverse);
          const info={roof:si,form:'gable',ridge,ridgeDeg:Math.round(deg*10)/10,pitchDeg:form.pitchDeg,source:form.source,faces:[],lines:{ridge:line(ridgeY)},
            // across the ridge (the side view of the report): the roof's depth, the edge margin, each face's modules from the ridge
            depthM:r2(Math.max(...ys)-Math.min(...ys)),insetM:edgeInsetM[si]??0};
          const across=(fs,side)=>{const v=fs.flatMap(f=>f.geometry.coordinates[0].slice(0,4).map(c=>pr.forward(c)[1]));if(!v.length)return {nearM:0,spanM:0};
            const lo=Math.min(...v),hi=Math.max(...v);return {nearM:r2(side>0?lo-ridgeY:ridgeY-hi),spanM:r2(hi-lo)};};
          if(p.roofMount==='flush'){
            // 붙임: both faces parallel to the roof (tilt = pitch, each facing down its own face), tables of `rows` module rows
            // along the ridge with a FLUSH_AISLE_M maintenance aisle between them; no shade gap; rails FLUSH_POST_M.
            const tp=Math.tan(form.pitchDeg*Math.PI/180),run=rows*slopeM*Math.cos(form.pitchDeg*Math.PI/180);
            const nameOf=(az,side)=>ridge==='ew'?(side>0?'north':'south'):az<180?'east':'west';
            const a=fill(up,pr,form.pitchDeg,azUp,{face:nameOf(azUp,1)},si,FLUSH_AISLE_M);panels.push(...a);
            const b=limited?[]:fill(down,pr,form.pitchDeg,azDown,{face:nameOf(azDown,-1)},si,FLUSH_AISLE_M);panels.push(...b);
            const face=(fs,az,side)=>{const at=across(fs,side);return {face:nameOf(az,side),mount:'flush',azimuthDeg:az,tiltDeg:form.pitchDeg,panels:fs.length,
              postMinM:fs.length?FLUSH_POST_M:0,postMaxM:fs.length?FLUSH_POST_M:0,runM:r2(run),...at,...tablesOf(fs,pr,run),aisleM:FLUSH_AISLE_M,
              topAboveRidgeM:fs.length?r2(FLUSH_POST_M-at.nearM*tp):null};};
            const fa=face(a,azUp,1),fb=face(b,azDown,-1);
            info.faces.push(...(ridge==='ew'?[fb,fa]:[fa,fb]));
          }else if(ridge==='ew'){
            // South face: one plane at the steeper of the roof and the module tilt (parallel to a roof as steep as the tilt). Its
            // length is chosen with the north face (the drawings: the south table stops about 3 m short of the ridge so that the
            // sun line over its top lets two north tables stand): filled to the ridge, or with one module row after another (up to
            // three tables' depth) left free at its ridge end — the try with the most modules on both faces wins, the longer south
            // face on a tie. The south face never holds fewer modules than the north face (owner, 2026-12-06, on 음성 용계리 301-6,
            // south 18 · north 36: "왜 북쪽이 더 많이 설치되지? 남쪽이 많이 설치되고 북쪽은 덜 설치되야맞는거 아닌가?"): a narrow roof
            // whose most modules would put the north tables ahead keeps its south face full instead.
            const sTilt=Math.max(form.pitchDeg,p.tiltDeg),tp=Math.tan(form.pitchDeg*Math.PI/180),tt=Math.tan(p.tiltDeg*Math.PI/180),raised=sTilt>form.pitchDeg;
            const ts=Math.tan(SHADE_ANGLE_DEG*Math.PI/180);
            const sRow=slopeM*Math.cos(sTilt*Math.PI/180)+p.rowGapM,rise=Math.tan(sTilt*Math.PI/180)-tp,sLow=raised?POST_BASE_M:FLUSH_POST_M;
            // A north table of k module rows: its depth (run), the height of its top edge (back) when its front edge lies d metres
            // north of the ridge, and the nearest front edge, at least `from`, that the sun line down from (d1, z1) leaves in the
            // sun (clear): front(d) = −(d + over)·tan pitch + POST_BASE_M − over·tan tilt ≥ z1 − (d − d1)·tan 23°
            const tableOf=k=>{const run=k*slopeM*Math.cos(p.tiltDeg*Math.PI/180),ns=postSpan(run);
              return {rows:k,run,back:d=>-(d+ns.over)*tp+POST_BASE_M+(run-ns.over)*tt,
                clear:(from,d1,z1)=>ts>tp+1e-6?Math.max(from,(z1+d1*ts+ns.over*(tp+tt)-POST_BASE_M)/(ts-tp)):from};};
            const ds=up.flatMap(rings=>rings[0].map(q=>q[1]-ridgeY)),dMin=ds.length?Math.max(0,Math.min(...ds)):0,dMax=ds.length?Math.max(...ds):0;
            const tryFaces=cut=>{const s=fill(cut>0?clipHalf(down,ridgeY-cut,-1):down,pr,sTilt,azDown,{face:'south'},si),at=across(s,-1),sp=postSpan(at.spanM);
              const top=s.length?sLow+(raised?(at.spanM-sp.over)*rise:0)-at.nearM*tp:0;
              // North tables of stackRows rows. Where none fits in the sun behind the south face (a narrow roof: the winter shadow
              // of a full south face leaves less than a table's depth), tables of fewer rows stand there, down to one (owner,
              // 2026-12-07, on 음성 용계리 301-6, south 32 · north 0: "북쪽에는 모듈이 갑자기 설치가 아예안되어있는데 이거 정상 맞아?").
              let bands=[],nt=tableOf(rows);
              for(let k=rows;k>=1&&!limited;k--){const tb=tableOf(k),want=[],got=[];
                for(let d=tb.clear(dMin,s.length?-at.nearM:0,top);d+tb.run<=dMax+1e-6&&want.length<200;d=tb.clear(d+tb.run+p.rowGapM,d+tb.run,tb.back(d)))want.push(d);
                for(const d of want){if(limited)break;got.push(fill(clipHalf(clipHalf(up,ridgeY+d-.001,1),ridgeY+d+tb.run+.011,-1),pr,p.tiltDeg,azDown,{face:'north'},si,undefined,k));}
                if(got.flat().length){bands=got;nt=tb;break;}}
              return {south:s,north:bands.flat(),bands,sAt:at,sp,sTop:top,nt};};
            let best=null;
            const southLeads=t=>t.south.length>=t.north.length,total=t=>t.south.length+t.north.length;
            for(let k=0;k<=3*rows&&!limited;k++){const t=tryFaces(k*sRow);
              if(!best||(southLeads(t)&&!southLeads(best))||(southLeads(t)===southLeads(best)&&total(t)>total(best)))best=t;if(!t.south.length)break;}
            // No try keeps the south ahead (a south face cut down by exclusion zones): the north keeps its tables from the ridge
            // as far as the south's count allows, the first that does not fit whole shortened to its middle columns (every row
            // of a column kept). A south face without modules leaves the north as it is.
            if(best&&best.south.length&&!southLeads(best)){const room=best.south.length,kept=[];
              for(const band of best.bands){if(kept.length+band.length<=room){kept.push(...band);continue;}
                const cols=new Map();for(const f of band){const x=Math.round(Math.min(...f.geometry.coordinates[0].slice(0,4).map(c=>pr.forward(c)[0]))*100);
                  if(!cols.has(x))cols.set(x,[]);cols.get(x).push(f);}
                const order=[...cols.keys()].sort((a,b)=>a-b);
                for(let take=order.length;take>0;take--){const lo=Math.floor((order.length-take)/2),pick=order.slice(lo,lo+take).flatMap(k=>cols.get(k));
                  if(kept.length+pick.length<=room){kept.push(...pick);break;}}
                break;}
              best={...best,north:kept};}
            const {south,north,sAt,sp,sTop,nt}=best||{south:[],north:[],sAt:{nearM:0,spanM:0},sp:postSpan(0),sTop:0,nt:tableOf(rows)};
            const run=nt.run,back=nt.back;
            panels.push(...south,...north);
            // North face (owner, 2026-12-01, with the drawings' section: "북쪽으로 단순 20%를 북쪽으로만 비우는게 아니라 … 저렇게"): tables
            // facing south, each on its own frame, stand where the winter sun line (SHADE_ANGLE_DEG, the drawings' 23°) over the edge
            // in front of them — the south face's top, then the table before — reaches their front edge; as many as the face holds.
            // Heights against the ridge (z), d metres north of it: the roof −d·tan pitch; a table whose front edge lies at d has its
            // lowest post (front, set in `over`) at POST_BASE_M, its front edge and its top edge on the module plane (front/back).
            // The south plane: lowest post at its eave end, rising toward the ridge by (tan tilt − tan pitch) per metre.
            const sPost=south.length?r2(sLow+(raised?sp.span*rise:0)):0;
            // where the tables really stand (a strip without room for a module has no table), for the side view
            const lows=[...new Set(north.map(f=>Math.round((Math.min(...f.geometry.coordinates[0].slice(0,4).map(c=>pr.forward(c)[1]))-ridgeY)*100)))].sort((a,b)=>a-b),startsM=[];
            for(const y of lows)if(!startsM.length||y-startsM[startsM.length-1]*100>run*100*.75)startsM.push(y/100);
            const near=startsM.length?startsM[0]:0,span=startsM.length?startsM[startsM.length-1]+run-near:0;
            const gaps=startsM.slice(1).map((s,i)=>s-startsM[i]-run);
            info.faces.push({face:'south',mount:raised?'plane':'flush',azimuthDeg:azDown,tiltDeg:sTilt,panels:south.length,postMinM:south.length?sLow:0,postMaxM:sPost,
               runM:sAt.spanM,...sAt,topAboveRidgeM:south.length?r2(sTop):null},
              {face:'north',mount:'tables',azimuthDeg:azDown,tiltDeg:p.tiltDeg,panels:north.length,shadeDeg:SHADE_ANGLE_DEG,runM:r2(run),...(nt.rows<rows?{stackRows:nt.rows}:{}),spanM:r2(span),nearM:r2(near),
               tables:startsM.length,startsM,gapM:gaps.length?r2(Math.min(...gaps)):0,
               postMinM:north.length?POST_BASE_M:0,postMaxM:north.length?postHeight(run,form.pitchDeg,p.tiltDeg):0,
               // the highest module edge against the ridge: the top edge of the table nearest to it
               topAboveRidgeM:north.length?r2(back(near)):null});
          }else{
            // Each half filled with rows running across the ridge (frame turned a right angle), the modules tilted toward the
            // end of the ridge that looks south. Owner, 2026-12-02, with a photo of a built roof ("이케이스일때...남쪽으로 면이 더
            // 서서 설치예상도가 나와야하고 이게 기본.....다른 옵션은 지붕에 그냥 붙여서"): a table follows the roof's slope across
            // the ridge on posts alike (POST_BASE_M in front, + post span × tan tilt behind) and stands at the tilt toward the
            // south — mount 'slope' (the evening before it was kept level across the slope, mount 'level', its eave posts ~2.9 m).
            // Rows stand the level-ground 23° gap apart along the ridge (owner: "이격(거리)는 평지 개념으로").
            const k=Math.sin(angle)<0?1:-1,azS=azimuthOf(Math.atan2(k*Math.cos(angle),k*Math.sin(angle))*180/Math.PI),pr2=frameAt(source,angle+Math.PI/2);
            const gapNS=Math.max(p.rowGapM,shadeGap(rows*slopeM,p.tiltDeg));
            const level=(half,name)=>fill(half.map(rings=>rings.map(r=>r.map(q=>pr2.forward(pr.inverse(q))))),pr2,p.tiltDeg,azS,{face:name},si,gapNS);
            const nameUp=azUp<180?'east':'west',nameDown=azDown<180?'east':'west';
            const a=level(up,nameUp);panels.push(...a);
            const b=limited?[]:level(down,nameDown);panels.push(...b);
            const run=rows*slopeM*Math.cos(p.tiltDeg*Math.PI/180),tp=Math.tan(form.pitchDeg*Math.PI/180),tt=Math.tan(p.tiltDeg*Math.PI/180);
            const half=(fs,name,side)=>{const at=across(fs,side),pn=postSpan(run),post=fs.length?r2(POST_BASE_M+pn.span*tt):0;
              return {face:name,mount:'slope',azimuthDeg:azS,tiltDeg:p.tiltDeg,panels:fs.length,runM:r2(run),postMinM:fs.length?POST_BASE_M:0,postMaxM:post,...at,
                shadeDeg:SHADE_ANGLE_DEG,shadeGapM:gapNS,...tablesOf(fs,pr2,run),
                // the highest module edge: a table's top edge at its ridge end
                topAboveRidgeM:fs.length?r2(POST_BASE_M+(run-pn.over)*tt-at.nearM*tp):null};};
            info.faces.push(half(a,nameUp,1),half(b,nameDown,-1));
          }
          info.postMaxM=Math.max(0,...info.faces.map(f=>f.postMaxM));info.postCheck=info.postMaxM>POST_CHECK_M;roofFaces.push(info);
        }else{
          // a flat roof's tables face the side of the roof line nearest to south (rows within 45° of east-west), as a ㅅ roof's
          const line=projection(source,p.alignment),pr=form&&p.alignment==='roof'&&Math.abs(line.angle)>Math.PI/4+1e-12?frameAt(source,line.angle<0?line.angle+Math.PI/2:line.angle-Math.PI/2):line;
          const usable=mine.map(part=>part.map(r=>r.map(pr.forward))),az=azimuthOf(180-pr.angle*180/Math.PI);
          // a flat roof's tables stand the level-ground 23° gap apart (owner, 2026-12-01 evening)
          const gapFlat=form?Math.max(p.rowGapM,shadeGap(rows*slopeM,p.tiltDeg)):undefined;
          const best=fill(usable,pr,p.tiltDeg,az,form?{face:'flat'}:{},si,gapFlat);panels.push(...best);
          if(form){
            // a flat roof's tables stand on their own frames: the back post lifts the stack's slope by the tilt
            const post=best.length?postHeight(rows*slopeM*Math.cos(p.tiltDeg*Math.PI/180),0,p.tiltDeg):0;
            const fy=best.flatMap(f=>f.geometry.coordinates[0].slice(0,4).map(c=>pr.forward(c)[1])),oy=pr.rings[0].map(q=>q[1]);
            roofFaces.push({roof:si,form:'flat',source:form.source,pitchDeg:0,depthM:r2(Math.max(...oy)-Math.min(...oy)),insetM:edgeInsetM[si]??0,
              faces:[{face:'flat',mount:'tables',azimuthDeg:az,tiltDeg:p.tiltDeg,panels:best.length,postMinM:best.length?POST_BASE_M:0,postMaxM:post,shadeDeg:SHADE_ANGLE_DEG,shadeGapM:gapFlat,...tablesOf(best,pr,rows*slopeM*Math.cos(p.tiltDeg*Math.PI/180)),runM:r2(rows*slopeM*Math.cos(p.tiltDeg*Math.PI/180)),spanM:fy.length?r2(Math.max(...fy)-Math.min(...fy)):0}],postMaxM:post,postCheck:post>POST_CHECK_M});
          }
        }
        if(limited)break;
      }
      // Overlapping component polygons are invalid for a MultiPolygon (booleanValid
      // is not a full union validator). Reject a union that changes total area.
      if(parts.length>1){const fs=parts.map(c=>turf.polygon(c)),area=fs.reduce((s,f)=>s+turf.area(f),0),u=clip('union',fs,turf);if(u&&Math.abs(area-turf.area(u))>Math.max(.001,area*1e-8))return empty('invalid','영역끼리 겹칩니다. 경계를 수정하세요.');}
      if(input.parcelBoundary!=null&&panels.length&&!withinParcel(input.parcelBoundary,panels,turf))
        return empty('invalid','선택 필지의 경계를 벗어난 모듈이 있어 배치를 확정하지 않았습니다.');
      // A limit is not "nothing fits": zero panels are returned so callers stay correct, with a reason the user can act on.
      if(limited)return {...empty('budget_exceeded',(limited==='panels'?'패널 '+thousands(maxPanels)+'장 한도를 넘는 넓은 부지입니다.':'계산 한도(위치 '+thousands(budget)+'곳 확인)에 도달해 배치를 끝내지 못했습니다.')+' 패널을 놓을 자리가 없는 것은 아닙니다. 부지를 나누어 배치하거나 이격 여유율을 높여 주세요.'),limit:limited,tested};
      panels.forEach((p,i)=>p.properties.panelIndex=i);
      return {type:'FeatureCollection',features:panels,status:panels.length?'ok':'empty',reason:panels.length?'':rectangular?'장애물·설치 제외 영역을 빼면 2행 × 2열 이상의 연속 배치 공간이 없습니다. 감지 후보와 설치 제외 영역을 확인하세요.':'경계·설치 제외 영역 안에 모듈 한 장을 놓을 자리가 없습니다. 모듈 크기와 설치 제외 영역을 확인하세요.',panelSpec:p,...(p.edgePct>0?{edgeInsetM,edgeField:field}:{}),...(roofFaces.length?{roofFaces}:{}),capacityKw:panels.length*p.powerW/1000,contractVersion:VERSION,engineVersion:ENGINE,inputVersion:input.inputVersion,tested,computeMs:(typeof performance!=='undefined'?performance.now():Date.now())-started};
    }catch(error){return empty('invalid',error.message);}
  }
  // Placed modules are checked in a north-up frame, the fill runs along the roof line. With no setback a module abuts
  // the boundary, and the change of frame moves it by float noise (about a nanometre), enough to fail the exact test.
  // Check the module drawn in by 1 mm instead; the server allows 1 cm.
  function inset(rect){const cx=(rect[0][0]+rect[2][0])/2,cy=(rect[0][1]+rect[2][1])/2;return rect.map(q=>{const dx=q[0]-cx,dy=q[1]-cy,d=Math.hypot(dx,dy);return d>.01?[q[0]-dx/d*.001,q[1]-dy/d*.001]:q;});}
  function canPlace(g,p,panel,existing,turf,keepouts=[]){try{p=spec(p);const parts=prepare(g,p,turf,keepouts),co=panel.geometry.coordinates[0].slice(0,4);
    return parts.some(r=>{const pr=projection(r,'south'),rect=co.map(pr.forward);return inside(pr.rings,inset(rect))&&!(existing||[]).some(e=>overlaps(rect,e.geometry.coordinates[0].slice(0,4).map(pr.forward)));});
  }catch(_){return false;}}
  function parcelPanels(g,panels,turf){
    const lots=prepare(g,{setbackM:0},turf).map(r=>projection(r,'south'));
    return panels.filter(panel=>{
      const ring=panel?.geometry?.coordinates?.[0];
      return panel?.geometry?.type==='Polygon'&&ring?.length===5&&lots.some(pr=>inside(pr.rings,ring.slice(0,4).map(pr.forward)));
    });
  }
  function withinParcel(g,panels,turf){return parcelPanels(g,panels,turf).length===panels.length;}
  function filterContained(g,p,panels,turf,keepouts=[]){const parts=prepare(g,spec(p),turf,keepouts).map(r=>projection(r,'south'));return panels.filter(panel=>parts.some(pr=>inside(pr.rings,inset(panel.geometry.coordinates[0].slice(0,4).map(pr.forward)))));}
  // MARGIN_DEFAULT: the roof default rate, for a page published before 2026-11-30 (it read one default for both modes)
  return {VERSION,ENGINE,MARGIN_DEFAULTS,marginDefault,MARGIN_DEFAULT:MARGIN_DEFAULTS.roof.pct,MARGIN_MAX,SUN_ALTITUDE_DEG,CLAMP_GAP_M,ZONE_MAX,ZONE_VERTEX_MAX,ZONE_MIN_AREA_M2,PATH_WIDTH_MIN,PATH_WIDTH_MAX,PATH_WIDTH_DEFAULT,
    ROOF_FORMS,ROOF_PITCH_DEFAULT,ROOF_PITCH_MAX,NORTH_EXTRA_PCT,POST_BASE_M,FLUSH_POST_M,POST_STEP_M,POST_CHECK_M,SHADE_ANGLE_DEG,ROOF_MOUNTS,FLUSH_AISLE_M,shadeGap,postSpan,postHeight,roofForm,frameAt,clipHalf,areaOf,farCut,roofText,
    number,spec,marginGaps,withMargin,edgeInset,northStrip,latticeShare,gapText,spans,bandTables,alignTables,bandFill,trimStubs,STUB_SHARE,geometry,zoneFromStroke,validZone,panelAt,calculate,canPlace,filterContained,parcelPanels,withinParcel,inside,overlaps};
});
