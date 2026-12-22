/* Additional, image-supported roofs of the clicked parcel. All geometry
   decisions are made by the server. Never apply a late answer to a new scan. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFRoofOutlines = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  let last = null, pending;
  // Bind evidence to the actual outline object. A nearby roof, or an old selection
  // with the same map centre, must never inherit another parcel's boundary.
  const lots = new WeakMap();
  const validPnu = value => /^\d{19}$/.test(String(value || ''));
  const polygon = g => g && ['Polygon','MultiPolygon'].includes(g.type) && Array.isArray(g.coordinates);
  function bind(feature,data) {
    if (!validPnu(data?.pnu) || !polygon(data.parcelGeometry) || !polygon(feature?.geometry)) return;
    lots.set(feature.geometry,{pnu:data.pnu,geometry:data.parcelGeometry,address:data.parcelAddress||''});
  }
  function boundaryOf(g) {
    return lots.get(g?.type==='Feature'?g.geometry:g);
  }
  function measure(g,turf) {
    const lot=boundaryOf(g);
    if (!lot || lot.measured) return lot;
    const roof=turf.feature(g), parcel=turf.feature(lot.geometry);
    const pair=turf.featureCollection([roof,parcel]);
    if(!turf.booleanValid(parcel) || !turf.booleanValid(roof)) throw Error('지적 경계 또는 건물선을 확인하세요.');
    const diff=turf.difference(pair);
    const part=diff?turf.intersect(pair):roof;
    const areaM2=part?turf.area(part):0,fullM2=turf.area(roof);
    if(!(areaM2>0&&fullM2>0))throw Error('선택 필지와 지붕이 겹치지 않습니다. 지번을 확인하세요.');
    Object.assign(lot,{measured:true,limited:!!diff,areaM2,fullM2,share:Math.min(1,areaM2/fullM2)});
    if(diff)lot.anchor=turf.pointOnFeature(part).geometry.coordinates;
    return lot;
  }
  async function ensure(feature,{point,pnu,base,send,turf}) {
    let g=feature?.geometry;
    if (!polygon(g)) return;
    if (!boundaryOf(g) && point && base && Number.isFinite(point.lat) && Number.isFinite(point.lng)) {
      const req=new AbortController(),timer=setTimeout(()=>req.abort(),18000);
      let data;
      try {
        const response=await send(base.replace(/\/+$/,'')+'/api/roof/outlines',{
          method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',signal:req.signal,
          body:JSON.stringify({lat:point.lat,lng:point.lng,pnu:validPnu(pnu)?pnu:'',boundaryOnly:true,
            footprints:JSON.stringify(g).length<300000?[g]:[]})
        });
        if(response.ok&&response.status!==202)data=await response.json();
      } catch(_){ /* No proof: do not assume that the whole building is available. */ }
      finally {clearTimeout(timer);}
      if(data?.ok&&(!validPnu(pnu)||data.pnu===pnu)){
        const fix=data.corrections?.length===1&&data.corrections[0];
        if(fix?.index===0&&polygon(fix.geometry))g=fix.geometry;
        bind({geometry:g},data);
      }
    }
    const lot=measure(g,turf);
    if(point&&base&&!lot)throw Error('지적 경계를 확인하지 못했습니다. 주소로 검색하거나 다시 시도하세요.');
    if(validPnu(pnu)&&lot&&pnu!==lot.pnu)throw Error('선택한 필지와 지붕의 지번이 다릅니다. 다시 검색하세요.');
    if(lot&&g!==feature.geometry)lot.outline=g;
    return lot;
  }
  function merge(features, data) {
    if (!data?.ok || !Array.isArray(data.features) ||
        (!data.features.length && (!Array.isArray(data.onParcel) || data.remove?.length)) ||
        !Array.isArray(data.remove) || data.remove.some(i => !Number.isInteger(i) || i < 0 || i >= features.length)) return features;
    if (data.features.some(f => {
      if (f?.type !== 'Feature' || !['imagery_gable','public_building'].includes(f.properties?.source)) return true;
      const g=f.geometry;
      const ring=g?.type==='Polygon'?g.coordinates?.[0]:g?.type==='MultiPolygon'?g.coordinates?.[0]?.[0]:null;
      return !Array.isArray(ring) || ring.length<4;
    })) return features;
    const remove = new Set(data.remove);
    const inside = Array.isArray(data.onParcel) ? new Set(data.onParcel) : null;
    const fixes=new Map((Array.isArray(data.corrections)?data.corrections:[])
      .filter(row=>Number.isInteger(row?.index)&&inside?.has(row.index)&&polygon(row.geometry))
      .map(row=>[row.index,row.geometry]));
    const prior = features.map((f,i) => inside ? {...f,
      geometry:fixes.get(i)||f.geometry,properties:{...f.properties,onParcel:inside.has(i)}} : f)
      .filter((_, i) => !remove.has(i));
    const found = data.features.map(f => ({...f, properties:{...f.properties}}));
    for(const f of [...prior,...found])if(f.properties?.onParcel===true)bind(f,data);
    return [...found.filter(f => f.properties.atPoint), ...prior, ...found.filter(f => !f.properties.atPoint)];
  }
  function cancel() {
    pending?.abort();
    pending = null;
  }
  async function update(features, opts) {
    const {lat, lng, pnu, base, send, onStatus, explicit} = opts;
    if (!base || !Array.isArray(features) || features.length > 180 ||
        !Number.isFinite(lat) || !Number.isFinite(lng)) return features;
    const footprints = features.map(f => f.geometry);
    const key = JSON.stringify(footprints);
    if (key.length > 320000 || footprints.some(g => !['Polygon','MultiPolygon'].includes(g?.type))) return features;
    if (!explicit) {
      // A zoom change must not turn a recovered roof into a set of fragments.
      // Never reuse a previous lot's result purely by proximity.
      if (!last || last.until < Date.now() || (pnu && pnu !== last.data.pnu) ||
          !last.add.some(f => opts.visible?.(f))) return features;
      if (key === last.key) return merge(features,last.data);
      // Zooming can change the order or restrict the fetched features.
      // Only remap known IDs. Never remove a roof by a previous array index.
      const positions = footprints.map(g => last.ids.get(JSON.stringify(g)));
      if (positions.some(i=>i===undefined) || !positions.length) return features;
      const remap = indices => positions.flatMap((i,j)=>indices?.includes(i)?[j]:[]);
      const corrections=(last.data.corrections||[]).flatMap(row=>remap([row.index]).map(index=>({...row,index})));
      return merge(features,{...last.data,corrections,remove:remap(last.data.remove),onParcel:remap(last.data.onParcel)});
    }
    cancel();
    last = null;
    const request = pending = new AbortController();
    const timer = setTimeout(() => request.abort(), 20000);
    const url = base.replace(/\/+$/, '') + '/api/roof/outlines';
    try {
      onStatus?.('지적 경계와 건물 정보, 항공사진을 대조하고 있습니다…');
      const res = await send(url, {method:'POST', headers:{'Content-Type':'application/json'},
        credentials:'include', signal:request.signal, body:JSON.stringify({lat,lng,pnu:pnu||'',footprints})});
      if (!res.ok || res.status === 202) throw new Error('unavailable');
      const data = await res.json();
      if (request.signal.aborted || pending !== request) return features;
      if (!data?.ok || (pnu && data.pnu && pnu!==data.pnu)) throw new Error('unavailable');
      const result = merge(features,data);
      if (result !== features && (data.features.length || data.corrections?.length)) {
        const add=[...data.features,...(data.corrections||[]).filter(r=>polygon(r?.geometry))
          .map(r=>({type:'Feature',properties:{},geometry:r.geometry}))];
        last = {key,data,add,ids:new Map(footprints.map((g,i)=>[JSON.stringify(g),i])),until:Date.now()+15*60000};
        const aerial=data.features.filter(f=>f.properties.imageEstimate).length;
        const official=data.features.length-aerial;
        onStatus?.([official?'공공 건물 '+official+'개':'',aerial?'항공사진 추정 지붕 '+aerial+'개':'',
          data.corrections?.length?'건물선 '+data.corrections.length+'개':'']
          .filter(Boolean).join(' · ')+'를 보완했습니다. 경계를 확인하세요.');
      }
      if (data.unavailable) onStatus?.('일부 자료를 대조하지 못했습니다. 지적 경계와 지붕을 확인하세요.');
      return result;
    } catch (_) {
      if (pending === request) onStatus?.('항공영상을 확인하지 못했습니다. 표시된 건물 윤곽을 위성사진과 대조하세요.');
      return features;
    } finally {
      clearTimeout(timer);
      if (pending === request) pending = null;
    }
  }
  return {merge,update,cancel,boundaryOf,measure,ensure};
});
