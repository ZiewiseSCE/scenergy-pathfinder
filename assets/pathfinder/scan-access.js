/* Client feedback only. The server checks its authenticated owner again before
   each scan operation. No key, owner list or entitlement is stored in the page. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.PFScanAccess = api;
    document.addEventListener('DOMContentLoaded', api.install, {once:true});
  }
})(typeof window === 'undefined' ? globalThis : window, function (root) {
  'use strict';
  const restricted = '사용이 제한되었습니다.';
  const unavailable = '전수스캔 권한을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  let ticket = 0, pending = null;
  function identity() {
    return root.PFHTTP?.credential?.() || '';
  }
  async function query() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url = new URL('/api/scan/access', root.BACKEND_URL || root.location.origin);
      const response = await root.fetch(url.href, {credentials:'include', cache:'no-store',
        redirect:'error', signal:controller.signal});
      const data = await response.json();
      if (response.status === 403 && data.error === 'scan_restricted') return restricted;
      return response.ok && data.ok === true && data.fullScan === true ? '' : unavailable;
    } catch (_) {
      return unavailable;
    } finally { clearTimeout(timer); }
  }
  async function check(quiet=false) {
    const key = identity();
    const request = pending?.key === key ? pending : (pending = {key, result:query()});
    const warning = await request.result;
    if (pending === request) pending = null;
    if (key !== identity()) return false;
    if (warning && !quiet) root.alert(warning);
    return !warning;
  }
  function install() {
    const doc=root.document, scan=doc.getElementById('panel-scan');
    if (scan) {
      const show=root.switchTab;
      if (typeof show !== 'function') return;
      root.switchTab = function(tab) {
        const seq=++ticket;
        if (tab !== 'scan') return show.apply(this,arguments);
        return check().then(allowed => {
          if (ticket !== seq) return;
          if (allowed) {
            scan.hidden=false;
            return show.call(root,'scan');
          }
          if (doc.getElementById('tab-scan')?.classList.contains('active')) show.call(root,'analysis');
        });
      };
      // Keep the startup page usable for single-site work. Do not display a
      // denial just because a default tab or a previous job was remembered.
      const seq=ticket;
      scan.hidden=true;
      check(true).then(allowed => {
        if (ticket !== seq) return;
        scan.hidden=!allowed;
        if (!allowed && doc.getElementById('tab-scan')?.classList.contains('active')) {
          show.call(root,'analysis');
        }
      });
      for (const method of ['startMission','_bsStartScan','_bsStartReportZip']) {
        const start=root[method];
        if (typeof start === 'function') {
          root[method]=async function(...args) {
            if (await check()) return start.apply(this,args);
          };
        }
      }
    }
    // On the exploration landing page, keep the design link available to
    // a restricted user without entering the scan panel.
    const combined=doc.querySelector('.workspace-switch[href*="tool=scan"]');
    if (combined) {
      const key=identity();
      query().then(warning => {
        if (key!==identity() || warning!==restricted || !combined.isConnected) return;
        const design=combined.cloneNode(true);
        const url=new URL(design.href);
        url.searchParams.set('tool','analysis');
        design.href=url.href;
        design.setAttribute('aria-label','정밀 분석·설계로 이동');
        const title=design.querySelector('strong'), note=design.querySelector('small');
        if (title) title.textContent='정밀 분석·설계로 이동 →';
        if (note) note.textContent='현장 분석 · 패널 배치';
        combined.textContent='전수스캔';
        combined.setAttribute('aria-label','전수스캔');
        combined.classList.remove('workspace-switch','pf-glass-btn--primary');
        combined.after(design);
      });
    }
    doc.addEventListener('click', async e => {
      const link=e.target.closest?.('a[href]');
      if (!link || e.defaultPrevented || e.button!==0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const url=new URL(link.href,root.location.href);
      if (url.origin!==root.location.origin || !url.pathname.endsWith('/solar_pathfinder.html') ||
          url.searchParams.get('tool')!=='scan') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (await check()) root.location.assign(url.href);
    },true);
  }
  return {check,install};
});
