const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('solar_pathfinder.html','utf8');
const helper=html.slice(html.indexOf('window.PFSelectMapLocation=function'),html.indexOf('window.PFLoadStoredAnalysis=function'));
const field={value:'',textContent:''},markers=[];
const ctx={window:{},currentAnalysisData:{address:'이전 현장'},scanTarget:'building',el:()=>field,document:{createElement:()=>({})},analysisMarkerGroup:{clearLayers(){markers.length=0;}},L:{circleMarker:(point)=>({bindTooltip(){return this;},addTo(){markers.push(point);}})}};
vm.runInNewContext(helper,ctx);
ctx.window.PFSelectMapLocation({lat:37.566,lng:126.978,address:'서울 중구 정동 5-1'});
assert.equal(ctx.currentAnalysisData,ctx.window.currentAnalysisData);assert.equal(ctx.currentAnalysisData.address,'서울 중구 정동 5-1');assert.equal(ctx.currentAnalysisData.lat,37.566);assert.equal(markers.length,1);assert.equal(ctx.currentAnalysisData.ai_analysis,undefined);

let ready,tick,analyze,lookups=0,runs=0;const select={value:''},help={textContent:''},status={textContent:''};
const box={classList:{toggle(){}},style:{},querySelector:s=>s==='select'?select:s==='[data-mode-help]'?help:status,append(b){analyze=b;}};
const listeners={};
const w={map:{setView(){}},addEventListener:(event,cb)=>{listeners[event]=cb;if(event==='DOMContentLoaded')ready=cb;},PFSelectMapLocation:site=>{w.currentAnalysisData={...site};},fetchAIData:async(lat,lng,address)=>{runs++;assert.equal(lat,37.566);assert.equal(lng,126.978);assert.equal(address,'선택 주소');}};
vm.runInNewContext(fs.readFileSync('assets/pathfinder/data-mode.js','utf8'),{window:w,location:{search:'?siteLat=37.566&siteLng=126.978&siteAddress='+encodeURIComponent('선택 주소')+'&dataMode=live'},URLSearchParams,Number,document:{createElement:tag=>tag==='div'?box:{style:{},attributes:{},setAttribute(name,value){this.attributes[name]=String(value);}},body:{appendChild(){}},getElementById:id=>id==='settingsOverlay'?null:field},setInterval:cb=>{tick=cb;return 1;},clearInterval(){},setTimeout(){},fetch:async()=>{lookups++;throw Error('must not fetch on entry');}});
(async()=>{ready();
const job=(jobId,path,state)=>listeners['pf-job-progress']({detail:{jobId,path,status:state}});
job('roof','/api/roof/form','done');assert.equal(status.textContent,'','A roof reading is not a completed site review');
job('kepco','/api/kepco/capacity','running');job('checks','/api/checks/analyze','running');
job('checks','/api/checks/analyze','done');assert.match(status.textContent,/한전 여유용량/);
job('kepco','/api/kepco/capacity','done');assert.match(status.textContent,/조회 작업 완료/);
w.PFDataMode.set('live');
w.PFDataMode.showLayout({panelSpec:{stackRows:2},roofFaces:[{form:'flat',source:'inferred',faces:[{panels:54,tiltDeg:12,shadeGapM:2.415,shadeDeg:23}]}]});
assert.match(help.textContent,/평지붕 추정.*12°.*2단.*2\.42m.*23°/);
listeners['pf-site-cleared']();assert.doesNotMatch(help.textContent,/2\.42m/);
w.PFDataMode.set('stored');
// Liquid glass by class (family-glass.css); inline styles keep only layout. Runs without ResizeObserver/documentElement.
assert.match(box.className,/(^| )pf-glass( |$)/);assert.match(box.className,/pf-glass--bar/);assert.doesNotMatch(box.style.cssText,/background|color:#fff|box-shadow/);
assert.match(analyze.className,/pf-glass-btn--primary/);assert.equal(analyze.attributes['data-action-tone'],'primary');assert.doesNotMatch(analyze.style.cssText,/background|color/);
await tick();assert.equal(lookups,0);assert.equal(runs,0);assert.equal(w.currentAnalysisData.address,'선택 주소');assert.match(status.textContent,/선택 위치/);w.PFDataMode.set('stored');await analyze.onclick();assert.equal(w.PFDataMode.get(),'live');assert.equal(runs,1);console.log('PASS map handoff initializes coordinates/address without entry queries; explicit Analyze switches stored mode to live');})().catch(e=>{console.error(e);process.exitCode=1;});
