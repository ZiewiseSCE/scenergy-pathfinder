// Public studio regressions. No account data or network access.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const survey=require('../assets/pathfinder/roof-outlines.js');
const visual=require('../assets/pathfinder/panel-visuals.js');
const root='https://studio.test';
const polygon=(x,y)=>({type:'Polygon',coordinates:[[[x,y],[x+1,y],[x+1,y+2],[x,y+2],[x,y]]]});
const feature=(g,props={})=>({type:'Feature',geometry:g,properties:props});
const reply=data=>({ok:true,status:200,json:async()=>data});

async function outlines(){
  const old=[feature(polygon(4,6)),feature(polygon(7,6))];
  const extra=feature(polygon(1,2),{imageEstimate:true,source:'imagery_gable',atPoint:true});
  const official=feature(polygon(12,0),{source:'public_building'});
  const data={ok:true,features:[extra,official],remove:[0],onParcel:[0,1],pnu:'lot1'};
  const opts={lat:37,lng:127,base:root,pnu:'lot1',send:async()=>reply(data),visible:()=>true};
  const merged=await survey.update(old,{...opts,explicit:true});
  assert.equal(merged.length,3);
  assert.equal(merged[0].properties.source,'imagery_gable');
  assert.equal(merged[1].properties.onParcel,true);
  assert.equal(merged[2].properties.source,'public_building');
  assert.equal(old[1].properties.onParcel,undefined);
  assert.equal(await survey.update(old,{...opts,visible:()=>false}),old);
  assert.equal(await survey.update(old,{...opts,pnu:'lot2'}),old);
  assert.equal((await survey.update(old.slice().reverse(),opts))[1].geometry,old[1].geometry);
  assert.equal(survey.merge(old,{...data,remove:[10]}),old);
  assert.equal(survey.merge(old,{...data,features:[]}),old);
  assert.equal(survey.merge(old,{...data,features:[{}]}),old);
  let release;
  const first=survey.update(old,{...opts,explicit:true,send:()=>new Promise(resolve=>release=resolve)});
  survey.cancel();
  release(reply(data));
  assert.equal(await first,old,'cancelled request cannot replace the next parcel');
  const empty=[];
  await survey.update(empty,{...opts,explicit:true,send:async()=>reply({...data,remove:[],onParcel:[]})});
  assert.equal(await survey.update(empty,{...opts,pnu:'lot2'}),empty);
}
async function cadastralScope(){
  const turf=require('../assets/pathfinder/turf-7.1.0.min.js');
  const core=require('../assets/pathfinder/layout-core.js');
  const plan=require('../assets/pathfinder/roof-plan.js');
  const box=(x0,y0,x1,y1)=>turf.bboxPolygon([127+x0/90000,37+y0/111000,127+x1/90000,37+y1/111000]);
  const pnu='1'.repeat(19),lot=box(0,0,30,40),roof=box(4,5,47,32);
  const data={ok:true,pnu,parcelGeometry:lot.geometry,parcelAddress:'선택 필지',features:[],onParcel:[0],remove:[]};
  const view={turf,currentAnalysisData:{mode:'roof'},PFRoofOutlines:survey,PFScanMode:()=>'roof',addEventListener(){}};
  const scope={window:view,URL,document:{currentScript:{src:root+'/main-layout.js'},getElementById:()=>null},
     PFLayout:core,PFRoofPlan:plan,PFLayoutClient:class{},console,AbortController,structuredClone};
  vm.runInNewContext(fs.readFileSync('assets/pathfinder/main-layout.js','utf8'),scope);
  const target=survey.merge([roof],data)[0];
  view.currentAnalysisFeature=target;
  const proof=await survey.ensure(target,{pnu,turf,send:()=>assert.fail('do not repeat the address lookup')});
  assert(proof.limited&&proof.share>.59&&proof.share<.62);
  const input=view.PFMainLayout.input(structuredClone(target.geometry));
  assert.deepEqual(input.parcelBoundary,lot.geometry);
  const result=view.PFMainLayout.build(target.geometry);
  assert.equal(result.status,'ok',result.reason);
  assert.ok(core.withinParcel(lot.geometry,result.features,turf));
  const all=core.calculate({...input,parcelBoundary:undefined},turf);
  assert(all.features.length>result.features.length);
  await assert.rejects(()=>view.PFMainLayout.persist(target.geometry,all.features,input.panelSpec),/필지/);
  const other=box(40,15,65,50);
  assert(!view.PFMainLayout.input(other.geometry).parcelBoundary);
  const direct=structuredClone(roof);
  const click={turf,point:{lat:37.0001,lng:127.0001},base:root,send:async(url,init)=>{
    assert.equal(url,root+'/api/roof/outlines');
    assert.equal(JSON.parse(init.body).boundaryOnly,true);
    return reply(data);
  }};
  assert((await survey.ensure(direct,click)).limited);
  const first=box(1,2,20,14),second=box(2,15,18,29);
  const corrected=box(1.2,2,20.2,14).geometry;
  const fix={...data,corrections:[{index:0,geometry:corrected}]};
  const query={lat:37.0001,lng:127.0001,pnu,base:root,send:async()=>reply(fix),visible:()=>true};
  const found=await survey.update([first,second],{...query,explicit:true});
  assert.deepEqual(found[0].geometry,corrected);
  assert.notDeepEqual(first.geometry,corrected);
  const zoom=await survey.update([second,first],query);
  assert.deepEqual(zoom[1].geometry,corrected);
  assert.deepEqual(zoom[0].geometry,second.geometry);
  const clicked=await survey.ensure(first,{...click,send:async()=>reply(fix)});
  assert.deepEqual(clicked.outline,corrected);
  assert.equal(survey.boundaryOf(clicked.outline),clicked);
  assert.equal(survey.boundaryOf(first),undefined);
  await assert.rejects(()=>survey.ensure(structuredClone(roof),{...click,pnu:'2'.repeat(19)}),/지적 경계/);
  await assert.rejects(()=>survey.ensure(other,click),/겹치지/);
  await assert.rejects(()=>survey.ensure(structuredClone(roof),{...click,send:async()=>reply({ok:false})}),/지적 경계/);
  let attempts=0;
  scope.AbortSignal=AbortSignal;
  scope.fetch=async()=>reply({ok:true,roofs:[++attempts===1?
    {form:'flat',formBasis:'영상·구조 자료 없음 · 평지붕 기본값'}:
    {form:'gable',ridge:'ns',pitchDeg:10,formBasis:'항공영상 판독'}]});
  const app=view.PFMainLayout;
  await app.ensureForms(target.geometry);
  assert(app.provisional(target.geometry));
  assert.equal(app.roofFormsOf(target.geometry)[0].form,'flat');
  await app.ensureForms(target.geometry);
  assert(!app.provisional(target.geometry));
  assert.equal(app.roofFormsOf(target.geometry)[0].form,'gable');
  await app.ensureForms(target.geometry);
  assert.equal(attempts,2);
  view.PFScanMode=()=>'land';
  assert(!view.PFMainLayout.input(target.geometry).parcelBoundary);
}
async function access(){
  let token='fixture',restricted=true,hits=0,warning=[];
  const view={location:{origin:root},BACKEND_URL:root,PFHTTP:{credential:()=>token},
    alert:s=>warning.push(s),fetch:async(url,init)=>{
      ++hits;
      assert.equal(url,root+'/api/scan/access');
      assert.equal(init.cache,'no-store');
      return restricted?{status:403,json:async()=>({error:'scan_restricted'})}:reply({ok:true,fullScan:true});
    }};
  const scope={module:{exports:{}},window:view,AbortController,URL,setTimeout,clearTimeout};
  vm.runInNewContext(fs.readFileSync('assets/pathfinder/scan-access.js','utf8'),scope);
  const api=scope.module.exports;
  assert.equal(await api.check(true),false);
  assert.deepEqual(warning,[]);
  assert.equal(await api.check(),false);
  assert.deepEqual(warning,['사용이 제한되었습니다.']);
  token='regular';restricted=false;
  assert.equal(await api.check(),true);
  const switched=api.check();
  token='other';
  assert.equal(await switched,false,'never use a permission result after a change of license');
  assert.equal(hits,4);
  view.fetch=async()=>{throw Error('offline');};
  assert.equal(await api.check(),false);
  assert.match(warning.at(-1),/확인하지 못/);
}
function geometry(){
  const html=fs.readFileSync('solar_pathfinder.html','utf8');
  const area=vm.runInNewContext('('+html.slice(html.indexOf('function polygonAreaM2('),html.indexOf('function clamp(',html.indexOf('function polygonAreaM2('))).trim()+')');
  const ring=polygon(-.5,-1).coordinates[0].map(([x,y])=>[127+x*.001,37+y*.001]);
  const hole=polygon(-.5,-1).coordinates[0].map(([x,y])=>[127+x*.0005,37+y*.0005]);
  const value=area({type:'Polygon',coordinates:[ring,hole]});
  assert(Math.abs(value-.75*.002*.001*111319.49**2*Math.cos(37*Math.PI/180))<.001);
  assert.equal(value,area({type:'MultiPolygon',coordinates:[[ring,hole]]}));
  const panels=(face,levels)=>levels.flatMap(y=>[1,3].map(x=>feature(polygon(x,y),{face})));
  const layout={panelSpec:{rowGapM:.02,stackRows:2},roofFaces:[{faces:[
    {face:'north',panels:8,mount:'tables',tables:2,gapM:7.55,shadeDeg:23},
    {face:'south',panels:6,mount:'plane'}]}],
    features:[...panels('north',[8,10,19.55,21.55]),...panels('south',[0,2,4.02])]};
  assert.match(visual.roofSpacing(layout),/남쪽 3줄 .*2cm.*북쪽 4줄 .*7\.55m/);
  assert.equal(visual.roofSpacing({...layout,roofFaces:[]}), '');
}
(async()=>{geometry();await outlines();await cadastralScope();await access();console.log('parcel roof and license access passed');})()
  .catch(error=>{console.error(error);process.exitCode=1;});
