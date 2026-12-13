(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PFRoofPlan=api;})(typeof self!=='undefined'?self:this,function(){'use strict';
  const VERSION='roof-plan-1';
  function geometryKey(value){if(typeof value==='string'){try{value=JSON.parse(value);}catch(_){return null;}}return value?.type&&Array.isArray(value.coordinates)?JSON.stringify({type:value.type,coordinates:value.coordinates}):null;}
  function matchesGeometry(state,geometry){const key=geometryKey(geometry);return key!==null&&geometryKey(state?.geometryKey)===key;}
  // Sales rule: the fill reaches the roof edge and no walkway blocks are cut (edgeM 0, walkwayM 0). Older documents
  // keep the edge margin and walkways they were saved with.
  function settings(value={}){value=value||{};const out={};for(const [key,min,max,fallback] of [['edgeM',0,10,0],['obstacleM',0,10,.5],['walkwayM',0,5,0],['blockM',6,30,30],['sunAltitudeDeg',10,60,30],['verifiedSlopeDeg',0,60,0]]){const n=Number(value[key]??fallback);if(!Number.isFinite(n)||n<min||n>max)throw new Error('지붕 검토 설정을 확인하세요: '+key);out[key]=n;}return out;}
  function projection(g){const ring=(g.type==='MultiPolygon'?g.coordinates[0]:g.coordinates)[0],lng=ring[0][0],lat=ring[0][1],sx=111320*Math.cos(lat*Math.PI/180),sy=111000;let angle=0,longest=0;for(let i=1;i<ring.length;i++){const dx=(ring[i][0]-ring[i-1][0])*sx,dy=(ring[i][1]-ring[i-1][1])*sy,l=dx*dx+dy*dy;if(l>longest){longest=l;angle=Math.atan2(dy,dx);}}const c=Math.cos(angle),s=Math.sin(angle);return {forward:p=>{const x=(p[0]-lng)*sx,y=(p[1]-lat)*sy;return [x*c+y*s,-x*s+y*c];},inverse:p=>[(p[0]*c-p[1]*s)/sx+lng,(p[0]*s+p[1]*c)/sy+lat]};}
  function clip(operation,features,turf){
    try{return turf[operation](turf.featureCollection(features));}catch(error){
      // Coincident buffered edges can exhaust the clipping library's sweep tree.
      // Retry on a sub-millimetre coordinate grid, retaining every exclusion.
      if(error.name!=='RangeError'&&!/^Unable to complete output ring/.test(error.message||''))throw error;
      return turf[operation](turf.featureCollection(features.map(f=>turf.truncate(f,{precision:9,coordinates:2}))));
    }
  }
  function union(features,turf){return !features.length?null:features.length===1?features[0]:clip('union',features,turf);}
  function prepare(geometry,assessment,options,turf){
    const p=settings(options),roof=turf.feature(geometry),gross=turf.area(roof);
    if(!assessment||assessment.status!=='review_required')return {version:VERSION,status:'assessment_required',reason:assessment?.message||'지붕 영상을 먼저 검토하세요.',keepouts:[],zones:[],settings:p,grossAreaM2:gross,usableAreaM2:null};
    // No edge margin: skip the inward buffer instead of asking the clipper for a zero-width band.
    const inner=p.edgeM>0?turf.buffer(roof,-p.edgeM,{units:'meters',steps:4}):roof;
    if(!inner)return {version:VERSION,status:'empty',keepouts:[geometry],zones:[],settings:p,grossAreaM2:gross,usableAreaM2:0};
    const edge=p.edgeM>0?turf.difference(turf.featureCollection([roof,inner])):null,objects=[],walkways=[];
    for(const item of assessment.obstacles||[]){if(item.enabled===false)continue;let height=item.heightM===null||item.heightM===''||item.heightM===undefined?0:Number(item.heightM);if(!Number.isFinite(height)||height<0||height>30)throw new Error('장애물 높이는 0~30m 범위로 입력하세요.');const margin=p.obstacleM+height/Math.tan(p.sunAltitudeDeg*Math.PI/180);let f=turf.feature(item.geometry);if(margin)f=turf.buffer(f,margin,{units:'meters',steps:4});if(f)objects.push(f);}
    const parts=geometry.type==='MultiPolygon'?geometry.coordinates:[geometry.coordinates];
    if(p.walkwayM>0)for(const part of parts){const pr=projection({type:'Polygon',coordinates:part}),xy=part[0].map(pr.forward),xs=xy.map(p=>p[0]),ys=xy.map(p=>p[1]),a=Math.min(...xs),b=Math.max(...xs),c=Math.min(...ys),d=Math.max(...ys);
      const add=(x0,y0,x1,y1)=>{const ring=[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]].map(pr.inverse);walkways.push(turf.polygon([ring]));};
      // Continuous access bands, aligned to each component rather than a north-up bbox.
      if(b-a>p.blockM)for(let x=(a+b)/2; x<b; x+=p.blockM)add(x-p.walkwayM/2,c-1,x+p.walkwayM/2,d+1);
      if(b-a>p.blockM)for(let x=(a+b)/2-p.blockM; x>a; x-=p.blockM)add(x-p.walkwayM/2,c-1,x+p.walkwayM/2,d+1);
      if(d-c>p.blockM)for(let y=(c+d)/2; y<d; y+=p.blockM)add(a-1,y-p.walkwayM/2,b+1,y+p.walkwayM/2);
      if(d-c>p.blockM)for(let y=(c+d)/2-p.blockM; y>c; y-=p.blockM)add(a-1,y-p.walkwayM/2,b+1,y+p.walkwayM/2);
    }
    const obstacles=union(objects,turf),access=union(walkways,turf),all=union([edge,obstacles,access].filter(Boolean),turf);
    const clipped=all?clip('intersect',[all,roof],turf):null;
    let usable=clipped?turf.difference(turf.featureCollection([roof,clipped])):roof;
    const pieces=usable?(usable.geometry.type==='MultiPolygon'?usable.geometry.coordinates:[usable.geometry.coordinates]):[];
    const zones=pieces.map((coordinates,i)=>({id:'roof-zone-'+(i+1),geometry:{type:'Polygon',coordinates},areaM2:turf.area(turf.polygon(coordinates)),heightM:null,slopeDeg:p.verifiedSlopeDeg||null}));
    return {version:VERSION,status:usable?'review_required':'empty',settings:p,keepouts:clipped?[clipped.geometry]:[],zones,
      grossAreaM2:gross,usableAreaM2:usable?turf.area(usable):0,obstacleCount:(assessment.obstacles||[]).filter(o=>o.enabled!==false).length,
      obstacleGeometry:obstacles?.geometry,walkwayGeometry:access?.geometry,edgeGeometry:edge?.geometry,
      panelOverrides:{setbackM:0,tiltDeg:p.verifiedSlopeDeg},geometryKey:geometryKey(geometry)};
  }
  function serializable(state){if(!state)return null;const {preview,...assessment}=state.assessment||{};return {version:VERSION,geometryKey:state.geometryKey,assessment,settings:state.settings,customKeepouts:state.customKeepouts||[],reviewedAt:state.reviewedAt||null};}
  // Keep the same wait budget as our 202 job transport. A transport failure
  // must never become a cached "flat" reading for every roof on the site.
  const formWaitMs=20*60*1000;
  const formError='지붕 형태를 확인하지 못했습니다. 다시 시도하거나 지붕 형태와 경사를 직접 지정해 주세요.';
  function needsReading(spec){
    return !spec.roofForm||spec.roofForm==='auto'||(spec.roofForm!=='flat'&&spec.roofPitchDeg==null);
  }
  function createFormReader(){
    const saved=new Map(),inFlight=new Map();
    const key=g=>geometryKey(g?.type==='Feature'?g.geometry:g);
    function read(g,load){
      const id=key(g);
      if(!id)throw new Error(formError);
      if(saved.has(id))return saved.get(id);
      if(inFlight.has(id))return inFlight.get(id);
      const task=(async()=>{
        const values=await load(g?.type==='Feature'?g.geometry:g);
        if(!Array.isArray(values)||values.some(v=>!['flat','gable'].includes(v?.form)))throw new Error(formError);
        const forms=values.map(({form,ridge,pitchDeg})=>({form,ridge,pitchDeg}));
        if(forms.length)saved.set(id,forms);
        return forms;
      })().catch(()=>{throw new Error(formError);}).finally(()=>inFlight.delete(id));
      inFlight.set(id,task);
      return task;
    }
    return {read,peek:g=>saved.get(key(g))};
  }
  function pause(ms,signal){
    return new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      const abort=()=>{clearTimeout(timer);reject(signal.reason);};
      const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
      signal.addEventListener('abort',abort,{once:true});
    });
  }
  async function requestForms(geometry,base,send,credentials='same-origin'){
    const signal=AbortSignal.timeout(formWaitMs);
    const url=base+'/api/roof/form';
    const response=await send(url,{method:'POST',headers:{'Content-Type':'application/json'},credentials,
      body:JSON.stringify({geometry}),signal});
    if(!response.ok)throw new Error(formError);
    let data=await response.json();
    // The standalone editor has no global job transport. Poll only the
    // issuing origin, with the same deadline, without resubmitting the job.
    if(response.status===202){
      if(!data?.job_id||!data.pollUrl)throw new Error(formError);
      const origin=new URL(url,location.href).origin;
      const poll=new URL(data.pollUrl,origin);
      if(poll.origin!==origin||poll.username||poll.password)throw new Error(formError);
      let delay=1000,misses=0;
      for(;;){
        await pause(delay,signal);
        delay=Math.min(4000,delay*1.4);
        let res;
        try{res=await send(poll.href,{signal,credentials,redirect:'error'});}
        catch(err){if(!signal.aborted&&++misses<=4)continue;throw err;}
        if(!res.ok){
          if([429,502,503,504].includes(res.status)&&++misses<=4)continue;
          throw new Error(formError);
        }
        misses=0;
        const job=await res.json();
        if(job.status==='cancelled'||job.status==='error')throw new Error(formError);
        if(job.status!=='done')continue;
        if(job.result?.httpStatus>=400)throw new Error(formError);
        data=job.result?.data;
        break;
      }
    }
    if(!data?.ok||!Array.isArray(data.roofs)||!data.roofs.length)throw new Error(formError);
    return data.roofs;
  }
  return {VERSION,geometryKey,matchesGeometry,settings,prepare,serializable,formWaitMs,formError,needsReading,createFormReader,requestForms};
});
