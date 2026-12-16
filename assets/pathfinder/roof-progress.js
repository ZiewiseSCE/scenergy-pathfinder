/* Progress for one map selection. Only completed stages are determinate.
   Closing the dialog leaves the analysis running, resetting the site retires it. */
(function () {
  'use strict';
  const stages = {
    scan: ['장애물', '지붕 장애물 확인 중', '영상에서 설비와 설치 제외 영역을 찾고 있습니다.'],
    form: ['지붕 판독', '지붕 형태 판독 중', '항공영상과 건물 정보로 지붕 모양과 경사를 확인하고 있습니다.'],
    layout: ['모듈 배치', '모듈 배치 계산 중', '지붕 경계와 설치 각도, 음영 간격을 반영하고 있습니다.'],
    saved: ['저장 설계', '저장 설계 확인 중', '이 건물에 저장한 설계가 있으면 지도에 반영합니다.']
  };
  let active;
  function start({scan, read, saved, retry}) {
    active?.close();
    const order = [...(scan ? ['scan'] : []), ...(read ? ['form'] : []), 'layout', ...(saved ? ['saved'] : [])];
    const dialog = document.createElement('dialog');
    dialog.id = 'pfRoofProgress';
    dialog.setAttribute('aria-labelledby', 'pfRoofTitle');
    dialog.setAttribute('aria-describedby', 'pfRoofDetail');
    dialog.innerHTML = '<div class="pf-rp-head"><span class="pf-rp-brand">' +
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m2 11 10-8 10 8M5 10v10h14V10M8 13h8v4H8zM12 13v4"/></svg>지붕 분석</span>' +
      '<button type="button" data-fold aria-label="지붕 분석 창 접기">접기</button></div>' +
      '<div role="status" aria-live="polite" aria-atomic="true"><h2 id="pfRoofTitle"></h2><p id="pfRoofDetail"></p></div>' +
      '<div class="pf-rp-meta"><strong data-count></strong><span data-time></span></div>' +
      '<div class="pf-rp-track" role="progressbar" aria-label="지붕 분석 진행 단계"></div><div class="pf-rp-labels" aria-hidden="true"></div>' +
      '<div class="pf-rp-actions" hidden><button type="button" data-dismiss>닫기</button><button type="button" data-retry>다시 분석</button></div>';
    const mini = document.createElement('button');
    mini.id = 'pfRoofMini';
    mini.type = 'button';
    mini.hidden = true;
    mini.setAttribute('aria-haspopup', 'dialog');
    const find = selector => dialog.querySelector(selector);
    const bar = find('.pf-rp-track'), labels = find('.pf-rp-labels');
    const segments = order.map(key => {
      const part = document.createElement('span'), label = document.createElement('span');
      label.textContent = stages[key][0];
      bar.append(part);
      labels.append(label);
      return {part, label};
    });
    const started = performance.now();
    let index = -1, timer, delay, failed = false;
    const owner = {step, close, fail, finish(){ if (!failed) close(); }};
    active = owner;
    document.body.append(dialog, mini);
    function clock() {
      const seconds = Math.floor((performance.now() - started) / 1000);
      const time = seconds < 60 ? seconds + '초' : Math.floor(seconds / 60) + '분 ' + String(seconds % 60).padStart(2, '0') + '초';
      find('[data-time]').textContent = time + ' 경과';
      if (!failed && seconds >= 15 && order[index] === 'form' && !find('p').dataset.waiting) {
        find('p').dataset.waiting = 'true';
        find('p').textContent = '영상 판독을 기다리고 있습니다. 창을 접어도 분석은 계속됩니다.';
      }
      mini.textContent = failed ? '지붕 분석 결과 확인' : stages[order[index]][1] + '  ·  ' + time + '  열기';
    }
    function step(key) {
      if (owner !== active || failed || order.indexOf(key) <= index) return;
      index = order.indexOf(key);
      const [, title, detail] = stages[key];
      find('h2').textContent = title;
      find('p').textContent = detail;
      const count = (index + 1) + ' / ' + order.length + '단계';
      find('[data-count]').textContent = count;
      bar.setAttribute('aria-valuetext', count + ' · ' + title);
      segments.forEach(({part, label}, i) => {
        part.dataset.state = label.dataset.state = i < index ? 'done' : i === index ? 'active' : 'next';
      });
      clock();
    }
    function expand() {
      if (owner !== active || dialog.open) return;
      mini.hidden = true;
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    function fold() {
      if (failed) return close();
      if (dialog.close) dialog.close();
      else dialog.removeAttribute('open');
      mini.hidden = false;
      mini.focus({preventScroll:true});
    }
    function stop() { clearInterval(timer); clearTimeout(delay); }
    function close() {
      if (active !== owner) return;
      stop();
      active = null;
      if (dialog.open) dialog.close?.();
      dialog.remove();
      mini.remove();
    }
    function fail(message, allowRetry = false) {
      if (active !== owner) return;
      failed = true;
      mini.dataset.failed = 'true';
      stop();
      clock();
      dialog.dataset.failed = 'true';
      find('h2').textContent = '지붕 분석을 완료하지 못했습니다';
      find('p').textContent = message;
      find('[data-fold]').hidden = true;
      bar.removeAttribute('role');
      bar.removeAttribute('aria-valuetext');
      find('.pf-rp-actions').hidden = false;
      find('[data-retry]').hidden = !allowRetry || !retry;
      if (mini.hidden) expand();
      if (dialog.open) find('[data-dismiss]').focus();
    }
    mini.onclick = expand;
    find('[data-fold]').onclick = fold;
    find('[data-dismiss]').onclick = close;
    find('[data-retry]').onclick = () => { close(); retry?.(); };
    dialog.addEventListener('cancel', event => { event.preventDefault(); fold(); });
    step(order[0]);
    timer = setInterval(clock, 1000);
    // A cached shape or manual setting usually finishes before the next paint.
    if (scan || read) expand();
    else delay = setTimeout(expand, 180);
    return owner;
  }
  const clear = () => active?.close();
  window.addEventListener('pf-site-cleared', clear);
  window.PFRoofProgress = {start, clear};
})();
