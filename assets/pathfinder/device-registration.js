/* Stable browser registration: never derive the secret from OS/browser versions. */
(function(){'use strict';
  const storageKey='pf_device_secret_v1',api='https://pathfinder-api.ziewise.com';
  /* The secret is kept in two places of this site, page storage and a first-party cookie, and each restores the other
     (owner, 2026-11-30: a registered PC must keep working): losing one of them no longer makes the browser a new one. */
  const valid=value=>/^[a-f0-9]{64}$/.test(value||'');
  function cookieValue(){
    try{const found=(typeof document!=='undefined'?document.cookie:'').split('; ').find(part=>part.startsWith(storageKey+'='));return found?found.slice(storageKey.length+1):'';}catch(_){return '';}
  }
  function keepCookie(value){
    try{if(typeof document!=='undefined'&&cookieValue()!==value)document.cookie=storageKey+'='+value+'; Max-Age=34560000; Path=/; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');}catch(_){/* page storage alone */}
  }
  function secret(){
    try{
      let value=localStorage.getItem(storageKey);
      if(!valid(value))value=cookieValue();
      if(!valid(value)){
        const bytes=crypto.getRandomValues(new Uint8Array(32));
        value=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
      }
      if(localStorage.getItem(storageKey)!==value)localStorage.setItem(storageKey,value);
      if(localStorage.getItem(storageKey)!==value)throw new Error('storage_unavailable');
      keepCookie(value);
      return value;
    }catch(_){throw new Error('기기 등록정보를 저장할 수 없습니다. 일반 브라우저에서 사이트 데이터 저장을 허용한 뒤 로그인하세요.');}
  }
  /* The PC's hardware profile, sent with a login (deviceHint): GPU model, CPU cores, memory, platform — the same in
     Edge and Chrome of one PC, unchanged by updates and by the network (owner, 2026-11-30: a laptop used outside). The
     server keeps a hash and only uses it to let the same PC in again after its browser data was cleared; '' without a
     GPU model (too many PCs alike). Never the screen, language or time zone: they change with a monitor or a trip. */
  let profile=null;
  function hint(){
    if(profile!==null)return profile;
    profile='';
    try{
      const nav=navigator;let gpu='';
      try{
        const gl=document.createElement('canvas').getContext('webgl');
        if(gl){const info=gl.getExtension('WEBGL_debug_renderer_info');gpu=String((info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER))||'');}
      }catch(_){/* no WebGL: no hint */}
      gpu=gpu.toLowerCase().replace(/\(0x[0-9a-f]+\)/g,'').replace(/\s+/g,' ').trim();
      if(gpu)profile=[(nav.userAgentData&&nav.userAgentData.platform)||nav.platform||'',nav.hardwareConcurrency||'',nav.deviceMemory||'',nav.maxTouchPoints||0,gpu].join('|');
    }catch(_){profile='';}
    return profile;
  }
  function label(){
    const ua=navigator.userAgent||'';
    const system=/iPad/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1)?'iPad':/Android/.test(ua)?'Android':/iPhone/.test(ua)?'iPhone':/Windows/.test(ua)?'Windows':/Mac/.test(ua)?'Mac':'기기';
    const browser=/Edg\//.test(ua)?'Edge':/CriOS|Chrome/.test(ua)?'Chrome':/Firefox|FxiOS/.test(ua)?'Firefox':/Safari/.test(ua)?'Safari':'브라우저';
    return system+' · '+browser;
  }
  function errorMessage(data,status){
    const code=data?.error||data?.msg;
    if(code==='device_pc_locked')return '처음 등록한 PC에서만 사용할 수 있습니다. PC를 변경하려면 관리자에게 기기 리셋을 요청하세요.';
    if(code==='device_already_registered'){
      /* Only while the LIC is in use on another PC: the server says when it may move here. */
      const wait=Number(data?.retryAfter)||0,when=wait>=3600?'약 '+Math.ceil(wait/3600)+'시간 뒤':wait>0?'약 '+Math.max(1,Math.ceil(wait/60))+'분 뒤':'사용이 끝나면';
      return '다른 PC에서 사용 중인 등록된 LIC입니다. 그 PC에서 더 쓰지 않으면 '+when+' 이 브라우저에서 자동으로 등록됩니다. 등록한 PC에서는 다른 브라우저(Edge·Chrome)도 바로 등록됩니다. 급하면 관리자에게 기기 리셋을 요청하세요.';
    }
    if(code==='device_registration_required'||code==='device_not_registered')return '이 브라우저의 등록을 확인하지 못했습니다. 키를 다시 입력해 로그인하면 자동으로 등록됩니다.';
    return status===429?'시도가 많습니다. 15분 후 다시 시도하세요.':'키가 올바르지 않거나 만료·해지되었습니다. 발급 관리자에게 확인하세요.';
  }
  const native=window.fetch.bind(window);
  window.fetch=function(input,init={}){
    const target=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);
    if((target.origin!==api&&target.origin!==location.origin)||!target.pathname.startsWith('/api/'))return native(input,init);
    const headers=new Headers(init.headers||(input instanceof Request?input.headers:undefined));
    if(!headers.has('X-PF-Device'))headers.set('X-PF-Device',secret());
    return native(input,{...init,headers});
  };
  window.PFDevice={secret,label,hint,errorMessage};
})();
