/* Explicit mode in the design studio; map exploration is the fast landing page. */
(function(){'use strict';
  let value=new URLSearchParams(location.search).get('dataMode')==='stored'?'stored':'live';
  window.PFDataMode={get:()=>value,set:v=>{value=v==='live'?'live':'stored';render();},showLayout};
  let box, spacing='';
  // Only the engine's actual rack data describes the gap. A saved manual
  // design, obstacle layout or another roof must not inherit this caption.
  function showLayout(fc){
    spacing='';
    const roofs=fc?.roofFaces, rows=fc?.panelSpec?.stackRows;
    const face=roofs?.length===1&&roofs[0].form==='flat'&&roofs[0].faces?.[0];
    if(face?.panels&&rows&&Number.isFinite(face.shadeGapM)&&Number.isFinite(face.tiltDeg)){
      const name=roofs[0].source==='inferred'?'평지붕 추정':'평지붕';
      const basis=face.tiltDeg>0&&face.shadeDeg?' (겨울 해 '+face.shadeDeg+'° 기준)':'';
      spacing=name+' · 모듈 '+face.tiltDeg+'° '+rows+'단 · 앞뒤 간격 '+face.shadeGapM.toFixed(2)+'m'+basis;
    }
    render();
  }
  function dock(){if(!box)return;const modal=document.getElementById('settingsOverlay'),body=modal?.querySelector('.glass-scroll');const open=modal&&!modal.classList.contains('hidden')&&body;const target=open?body:document.body;if(box.parentElement!==target)target.appendChild(box);box.classList.toggle('pf-data-docked',!!open);clear();}
  // The studio's 상태/로그 drawer (#bottomStatusInner) shares the bottom edge. The bar stays 8px above the drawer's
  // visible top (its toggle when closed, the whole drawer when open) and follows the slide, so neither covers the other.
  // It also publishes its top edge, measured from the viewport bottom, as --pf-databar-top (family-glass.css keeps the
  // studio toast above it). Docked in the settings dialog it publishes the drawer's visible top instead. The property is
  // written once a move settles, not on every frame of the slide; a timer settles it too where frames are paused
  // (background tab) and the slide's transitionend never comes.
  let follow=0,settle=0,published='';
  function publish(px){const value=Math.max(0,Math.round(px||0))+'px',root=document.documentElement;if(value===published||!root?.style?.setProperty)return;published=value;root.style.setProperty('--pf-databar-top',value);}
  function clear(sliding){if(!box)return;const drawer=document.getElementById('bottomStatusInner'),docked=!!box.classList.contains?.('pf-data-docked');let bottom=8,lift=0;
    if(drawer?.getBoundingClientRect){const r=drawer.getBoundingClientRect(),edge=document.documentElement.clientHeight;
      if(r.height>0&&r.top<edge){lift=Math.ceil(edge-r.top);if(!docked)bottom=Math.max(8,Math.min(lift+8,edge-box.offsetHeight-8));}}
    box.style.bottom=bottom+'px';if(!sliding)publish(docked?lift:bottom+(box.offsetHeight||0));}
  function track(){cancelAnimationFrame(follow);clearTimeout(settle);settle=setTimeout(()=>clear(),650);const until=performance.now()+600,step=()=>{const more=performance.now()<until;clear(more);if(more)follow=requestAnimationFrame(step);};step();}
  function render(){if(!box)return;box.querySelector('select').value=value;box.querySelector('[data-mode-help]').textContent=value==='stored'?'저장 결과를 불러옵니다. 자료가 없거나 오래됐으면 실시간 조회를 선택한 뒤 현장 분석을 누르세요.':spacing||'지도에서 현장을 선택하면 한전 여유용량과 체크사항을 조회합니다.';}
  window.addEventListener('DOMContentLoaded',()=>{
    box=document.createElement('div');box.id='pfDataModeBar';box.className='pf-glass pf-glass--bar';box.style.cssText='position:fixed;bottom:8px;left:50%;transform:translateX(-50%);z-index:2999;padding:11px 14px;font:12px sans-serif;width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center';
    box.innerHTML='<label style="white-space:nowrap">자료 <select aria-label="상세 설계 조회 방식" class="pf-glass-field"><option value="stored">저장 결과</option><option value="live">실시간 조회</option></select></label><small data-mode-help style="font:inherit;order:1;flex:1 1 210px;max-width:430px;line-height:1.5"></small><small data-job-status role="status" aria-live="polite" style="font:inherit;flex-basis:100%;order:2"></small>';
    box.querySelector('select').onchange=e=>{window.PFDataMode.set(e.target.value);if(value==='live'&&typeof window.showToast==='function')window.showToast('실시간 모드입니다. 현장 분석 버튼으로 조회하세요.');};
    const analyze=document.createElement('button');analyze.type='button';analyze.setAttribute('data-action-tone','primary');analyze.textContent='현장 분석';analyze.className='pf-glass-btn pf-glass-btn--primary';analyze.style.cssText='white-space:nowrap';
    analyze.onclick=async()=>{const c=window.currentAnalysisData||{};if(!c.address||!Number.isFinite(Number(c.lat))||!Number.isFinite(Number(c.lng))){window.showToast?.('주소 또는 지도에서 현장을 먼저 선택하세요.');return;}window.PFDataMode.set('live');analyze.disabled=true;try{await window.fetchAIData?.(Number(c.lat),Number(c.lng),c.address);}finally{analyze.disabled=false;}};box.append(analyze);
    // A job belongs to the site on screen when its first progress event arrives. A site switch (PFRoofPlanner.clear
    // emits pf-site-cleared; a replaced currentAnalysisData object) retires every known job, so an earlier site's
    // long KEPCO/check job can no longer overwrite the new site's status. Solbi chat jobs have their own UI.
    const jobs=new Map(),pending=new Map(),status=box.querySelector('[data-job-status]');
    let view=0,viewData=window.currentAnalysisData;
    const siteChanged=()=>{
      view++;viewData=window.currentAnalysisData;pending.clear();
      status.textContent='';status.removeAttribute?.('data-busy');showLayout(null);
    };
    window.addEventListener('pf-site-cleared',siteChanged);
    window.addEventListener('pf-job-progress',e=>{
      const d=e.detail||{},path=String(d.path||'');
      if(!d.jobId||path.startsWith('/api/llm/')||path==='/api/roof/form'||path==='/api/roof/assess'||path==='/api/roof/outlines')return;
      if(window.currentAnalysisData!==viewData)siteChanged();
      if(!jobs.has(d.jobId)){jobs.set(d.jobId,view);while(jobs.size>100)jobs.delete(jobs.keys().next().value);}
      if(jobs.get(d.jobId)!==view)return;
      const states={queued:'대기 중',running:'원천 자료 확인 중',done:'조회 작업 완료 · 항목별 결과와 미확인 사유를 확인하세요.',error:'조회 실패',cancelled:'조회 취소'};
      if(d.status==='queued'||d.status==='running')pending.set(d.jobId,{path,status:d.status});
      else pending.delete(d.jobId);
      const running=Array.from(pending.values()).filter(job=>job.status==='running');
      const names=new Set(running.map(job=>job.path.includes('/kepco/')?'한전 여유용량':job.path.includes('/checks/')?'체크사항':'현장 분석'));
      status.setAttribute?.('data-busy',String(pending.size>0));
      status.textContent=running.length?[...names].join(' · ')+' — '+states.running:
        pending.size?states.queued:states[d.status]||'작업 상태 확인 중';
    });
    document.body.appendChild(box);render();dock();const modal=document.getElementById('settingsOverlay');if(modal)new MutationObserver(dock).observe(modal,{attributes:true,attributeFilter:['class']});
    const drawer=document.getElementById('bottomStatusInner');
    if(drawer?.getBoundingClientRect&&typeof MutationObserver==='function'){new MutationObserver(track).observe(drawer,{attributes:true,attributeFilter:['class']});drawer.addEventListener('transitionend',e=>{if(e.target===drawer)clear();});if(typeof ResizeObserver==='function'){const onResize=()=>clear();new ResizeObserver(onResize).observe(drawer);new ResizeObserver(onResize).observe(box);}window.addEventListener('resize',()=>clear());}
    const q=new URLSearchParams(location.search),lat=Number(q.get('siteLat')),lng=Number(q.get('siteLng'));
    if(q.has('siteLat')&&Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=32&&lat<=39&&lng>=124&&lng<=132){
      let tries=0;const timer=setInterval(async()=>{if(++tries>60){clearInterval(timer);return;}if(!window.map?.setView)return;clearInterval(timer);window.map.setView([lat,lng],17);const input=document.getElementById('addrInput');if(input)input.value=q.get('siteAddress')||'';if(q.get('tool')==='scan'&&window.switchTab)window.switchTab('scan');
        window.PFSelectMapLocation?.({lat,lng,address:q.get('siteAddress')||''});
        box.querySelector('[data-job-status]').textContent='선택 위치를 가져왔습니다. 지도에서 부지·건물을 선택하고 현장 분석을 눌러 주세요.';
        const pnu=q.get('sitePnu');if(/^\d{19}$/.test(pnu||'')){
          box.querySelector('[data-job-status]').textContent='저장 필지 경계를 불러오는 중…';
          try{const r=await fetch((window.BACKEND_URL||location.origin)+'/api/explore/parcel/'+encodeURIComponent(pnu));if(!r.ok)throw new Error('토지 자료 조회 '+r.status);const saved=await r.json();if(!window.PFLoadParcel)throw new Error('설계 화면을 새로고침해 주세요.');await window.PFLoadParcel(saved.item);box.querySelector('[data-job-status]').textContent='실제 필지 경계 적용 · 한전·AI는 현장 분석을 선택하세요.';if(q.get('tool')==='scan')window.switchTab?.('scan');return;}catch(error){box.querySelector('[data-job-status]').textContent='저장 필지 연결 실패: '+error.message;window.showToast?.('저장 필지를 불러오지 못했습니다: '+error.message);return;}
        }
        const id=q.get('siteId');if(!id)return;
        try{const r=await fetch(window.BACKEND_URL+'/api/explore/site/'+encodeURIComponent(id));if(!r.ok)return;const saved=await r.json(),data=saved.data?.data;if(data&&window.PFLoadStoredAnalysis)window.PFLoadStoredAnalysis(data,{lat,lng,address:saved.data.address||q.get('siteAddress'),mode:saved.data.mode||'roof',observedAt:saved.observedAt});}catch(_){}
      },250);
    }else if(q.get('tool')==='scan')setTimeout(()=>window.switchTab?.('scan'),800);
  });
})();
