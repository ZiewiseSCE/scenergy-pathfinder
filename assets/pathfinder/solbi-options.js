/* Solbi's analysis conditions card (owner request 2026-11-10): when a chat asks to analyse an address, the reply carries
   action.kind === 'analysis_options' (pf_solbi_analysis_options.card) and this renders it on both surfaces — the phone page
   (templates/solbi_mobile.html, renderCards) and the PC panel (static/ai_assistant.js, lazy-loaded).

     PFSolbiOptions.render(action, {send, disabled})  ->  the card's element
       action   {id, expiresAt, addresses, count, groups:[{key,label,value,options:[{value,label,detail,featured}],
                 showWhen:{key,value}?, multiple?, image?}],   (a group with showWhen is rendered hidden unless the named group
                 has that value; `multiple`: chips that toggle, the value a list — 뺄 지붕, none chosen = every roof; `image`:
                 a data:image/jpeg URL with labels; optional roofView gives a clean image with positions for crowded roofs)
                 email:{label,value,required,mailReady,multiple}, submitLabel, cancelLabel}
       send     (message, extraContext) => Promise<boolean> | boolean : hands a chat message to the page's own send path.
                Submit sends '이 조건으로 분석해줘' with {analysisOptions:{id,mode,moduleId,inverterId,marginPct,roofForm,roofPitchDeg and
                roofScope (only while visible),email}}. A group with `defaults` ({roof: …, land: …}: 이격 여유율 20 / 0, 이격 방향
                북쪽만 / 사방) takes the new mode's value when 지붕/토지 changes, until the user picks or types its own;
                cancel sends '취소'. false (or a rejection) means "not sent now": the card stays usable.
       disabled true | () => boolean : the chat cannot send right now (locked, busy); a card drawn read-only when true at render.
     PFSolbiOptions.settle(id, state)  the server ended the draft ('submitted' | 'cancelled' | 'expired' | 'closed'):
                                       every card of that draft becomes read-only.

   Chips are buttons with aria-pressed; choosing 지붕/토지 or a chip only changes the selection (no request). 모듈 and
   인버터 (groups with input: 'select') are dropdowns of every registered item, the main ones first; a payload without
   that flag keeps chips with "전체 보기". 사업성 설정 (groups with input: 'amount': 시공비, 모듈 단가, SMP, REC, PF 대출
   비율, 금리, 상환 기간, 토지 매입가) are number fields in one block: an empty field means the default, which shows as
   its placeholder and follows the 설치 유형 or the module where the server says so (`follows`); only filled fields are
   sent, with financeShown: true. 이격 여유율 (a group with min/max and no options) is a number the
   user types, min ~ max; out of range or empty, the submit says so and sends nothing. Every text is set with textContent. The card brings its own scoped
   styles (prefix pf-solbi-options-): a light liquid-glass panel with its own inks, readable on the dark phone bubble and
   inside the PC glass drawer (where it adds no second blur). */
(function (root) {
  'use strict';
  var STYLE_ID = 'pf-solbi-options-style';
  var SUBMIT_MESSAGE = '이 조건으로 분석해줘';
  var CANCEL_MESSAGE = '취소';
  var EMAIL = /^[A-Za-z0-9.!#$%&'*+/^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/;
  var LOCKED = {
    submitted: '이 조건으로 접수했습니다. 결과는 아래 대화에 표시합니다.',
    cancelled: '분석 조건 선택을 취소했습니다. 분석은 실행하지 않았습니다.',
    expired: '선택 시간이 지났습니다(30분). 분석할 주소를 다시 보내 주세요.',
    closed: '이 선택은 끝났습니다. 다시 분석하려면 주소를 보내 주세요.',
    replaced: '아래 카드에서 조건을 다시 확인해 주세요.'
  };
  var CSS = [
    '.pf-solbi-options{display:block;width:100%;max-width:100%;box-sizing:border-box;margin:6px 0 0;padding:12px;border-radius:14px;',
    'border:1px solid rgba(255,255,255,.72);color:#1f2a2e;font-size:14px;line-height:1.5;white-space:normal;word-break:keep-all;overflow-wrap:anywhere;',
    'background:linear-gradient(180deg,rgba(255,255,255,.55),rgba(255,255,255,0) 60%),rgba(244,249,249,.82);',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 0 0 1px rgba(16,40,44,.10),0 8px 24px -14px rgba(16,34,38,.45);',
    '-webkit-backdrop-filter:blur(14px) saturate(160%);backdrop-filter:blur(14px) saturate(160%)}',
    '.pf-solbi-options *{box-sizing:border-box}',
    // inside a glass surface (the PC drawer) the card is a nested layer: one blur per stack
    '.pf-glass .pf-solbi-options{-webkit-backdrop-filter:none;backdrop-filter:none;background:linear-gradient(180deg,rgba(255,255,255,.45),rgba(255,255,255,0) 60%),rgba(255,255,255,.46)}',
    '.pf-solbi-options-title{margin:0 0 2px;font-size:1.04em;font-weight:700;color:#0a5054}',
    '.pf-solbi-options-sub{margin:0 0 8px;color:#3d4b50;font-size:.93em}',
    '.pf-solbi-options-list{margin:0 0 8px;color:#3d4b50;font-size:.9em}',
    '.pf-solbi-options-list summary{cursor:pointer;min-height:32px;display:flex;align-items:center;color:#0a5054;font-weight:600}',
    '.pf-solbi-options-list ol{margin:4px 0 0;padding-left:22px;max-height:180px;overflow:auto}',
    '.pf-solbi-options-group{margin:10px 0 0;padding:0;border:0;min-width:0}',
    '.pf-solbi-options-label{display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline;margin:0 0 5px;font-weight:700;color:#24353a}',
    '.pf-solbi-options-picked{font-weight:500;color:#4a5a5f;font-size:.92em}',
    '.pf-solbi-options-image{display:block;width:100%;max-width:520px;height:auto;border-radius:10px;margin:4px 0 8px;border:1px solid rgba(29,53,87,.18)}.pf-solbi-options-chips{display:flex;flex-wrap:wrap;gap:6px}',
    '.pf-solbi-options-chip,.pf-solbi-options-more{appearance:none;-webkit-appearance:none;margin:0;font:inherit;cursor:pointer;min-height:36px;max-width:100%;',
    'padding:6px 12px;border-radius:9999px;border:1px solid rgba(14,107,112,.32);background:rgba(255,255,255,.78);color:#17383b;text-align:left;',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,.9);line-height:1.3;transition:background .15s,border-color .15s,color .15s}',
    '.pf-solbi-options-chip:hover{border-color:rgba(14,107,112,.6);background:#fff}',
    '.pf-solbi-options-chip[aria-pressed="true"]{background:#0e6b70;border-color:#0b5a5e;color:#fff;font-weight:700;box-shadow:inset 0 1px 0 rgba(255,255,255,.22)}',
    '.pf-solbi-options-detail{display:block;font-size:.82em;font-weight:400;opacity:.82}',
    '.pf-solbi-options-more{border-style:dashed;background:transparent;color:#0a5054;font-weight:600}',
    '.pf-solbi-options-chip:focus-visible,.pf-solbi-options-more:focus-visible,.pf-solbi-options-submit:focus-visible,.pf-solbi-options-cancel:focus-visible,',
    '.pf-solbi-options-input:focus-visible,.pf-solbi-options-list summary:focus-visible{outline:3px solid #f2a900;outline-offset:2px}',
    '.pf-solbi-options-help{margin:5px 0 0;color:#4a5a5f;font-size:.88em}',
    '.pf-solbi-options-custom{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0 0;color:#3d4b50;font-size:.92em}',
    '.pf-solbi-options-input{font:inherit;font-size:16px;line-height:1.3;min-height:36px;padding:6px 10px;border:1px solid #b9c8ca;border-radius:10px;background:rgba(255,255,255,.94);color:#1f2a2e;min-width:0}',
    '.pf-solbi-options-custom .pf-solbi-options-input{width:6em}',
    '.pf-solbi-options-select{display:block;width:100%;max-width:100%;cursor:pointer;text-overflow:ellipsis}',
    '.pf-solbi-options-finance{margin:12px 0 0;padding:10px;border-radius:12px;border:1px solid rgba(14,107,112,.22);background:rgba(255,255,255,.45)}',
    '.pf-solbi-options-finance .pf-solbi-options-label{margin:0 0 2px}',
    '.pf-solbi-options-amounts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 10px;margin:6px 0 0}',
    '.pf-solbi-options-amount{display:flex;flex-direction:column;gap:3px;min-width:0;color:#3d4b50;font-size:.9em}',
    '.pf-solbi-options-amount .pf-solbi-options-input{display:block;width:100%}',
    '.pf-solbi-options-amount[data-key="landPriceManWon"]{grid-column:1/-1}',
    '.pf-solbi-options-amount-help{font-size:.92em;color:#4a5a5f}',
    '.pf-solbi-options-email{display:block;width:100%;margin:0}',
    '.pf-solbi-options-email .pf-solbi-options-input{display:block;width:100%}',
    '.pf-solbi-options-actions{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}',
    '.pf-solbi-options-submit,.pf-solbi-options-cancel{appearance:none;-webkit-appearance:none;font:inherit;cursor:pointer;min-height:40px;padding:8px 16px;border-radius:12px;font-weight:700}',
    '.pf-solbi-options-submit{flex:1 1 180px;border:1px solid #0b5a5e;background:linear-gradient(180deg,#14848a,#0e6b70);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 4px 12px -6px rgba(11,95,99,.7)}',
    '.pf-solbi-options-cancel{flex:0 0 auto;border:1px solid rgba(16,40,44,.22);background:rgba(255,255,255,.7);color:#24353a}',
    '.pf-solbi-options-status{margin:8px 0 0;font-size:.93em;color:#24353a}',
    '.pf-solbi-options-status:empty{display:none}',
    '.pf-solbi-options-status[data-tone="fail"]{color:#a3262a}',
    '.pf-solbi-options-status[data-tone="ok"]{color:#136c48}',
    '.pf-solbi-options .pf-solbi-options-roof-picker{container-type:inline-size;margin-top:12px;min-width:0}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-label{align-items:center;justify-content:space-between;margin-bottom:8px}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-picked{color:#09565b;font-size:.83em;font-weight:650;background:#def1ee;border-radius:7px;padding:3px 7px}',
    '.pf-solbi-options-roof-map{width:100%;position:relative;overflow:hidden;border:1px solid #b0c7ca;background:#dce8e9;border-radius:10px;isolation:isolate}',
    '.pf-solbi-options-roof-map>img{display:block;position:absolute;max-width:none!important;max-height:none!important;height:auto;margin:0;border:0;border-radius:0}',
    '.pf-solbi-options-roof-pin{position:absolute;transform:translate(-50%,-50%);pointer-events:none;display:grid;place-items:center;',
    'width:24px;height:24px;border:2px solid #fff;border-radius:50%;background:#122e49;color:#fff;font:700 12px/1 system-ui;box-shadow:0 1px 4px #0007}',
    '.pf-solbi-options-roof-pin[data-focus="true"]{background:#00686c;box-shadow:0 2px 6px #0009}',
    '.pf-solbi-options-roof-pin[data-excluded="true"]{background:#5b6066;border-style:dashed}',
    '.pf-solbi-options-roof-target{position:absolute;transform:translate(-50%,-50%);width:14px;height:14px;border:2px solid #ffcd42;',
    'border-radius:50%;pointer-events:none;box-shadow:0 0 0 1px #153943,inset 0 0 0 1px #153943}',
    '.pf-solbi-options-roof-target:after{content:"";position:absolute;left:4px;top:12px;width:2px;height:10px;background:white;box-shadow:0 0 1px 1px #153943}',
    '.pf-solbi-options-roof-target[data-up="true"]:after{top:auto;bottom:12px}',
    '.pf-solbi-options-roof-picker button{appearance:none;cursor:pointer;min-height:44px;border-radius:9px;border:1px solid #b9cdce;background:#fff;',
    'color:#143f47;padding:5px 8px;margin:0;font:inherit;font-size:.86em;font-weight:650;line-height:1.25;white-space:normal;text-align:center}',
    '.pf-solbi-options-roof-picker button:focus-visible,.pf-solbi-options-roof-picker select:focus-visible{outline:3px solid #ab5b08;outline-offset:1px}',
    '.pf-solbi-options-roof-picker button[aria-pressed="true"]{color:#fff;background:#0c6869;border-color:#075455}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-meta{display:flex;align-items:center;gap:4px;justify-content:space-between;color:#355361;font-size:.84em;min-height:38px}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-meta button{color:#075b61;background:transparent;border:none;font-size:1em;padding:4px;flex-shrink:0;text-decoration:underline;text-underline-offset:3px}',
    '.pf-solbi-options-roof-items{display:grid;gap:5px;padding:1px;min-width:0}',
    '.pf-solbi-options-roof-items[data-expanded="true"]{max-height:238px;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}',
    '.pf-solbi-options-roof-row{display:flex;align-items:center;justify-content:space-between;gap:5px;min-width:0;padding:6px;border-radius:10px;background:#fff;border:1px solid #d0dfdf}',
    '.pf-solbi-options-roof-row[data-current="true"]{background:#e5f5f1;border-color:#0c6869}',
    '.pf-solbi-options-roof-caption{flex:1;display:flex;align-items:baseline;flex-wrap:wrap;column-gap:8px;min-width:0;line-height:1.35;font-weight:700;color:#173b42}',
    '.pf-solbi-options-roof-caption small{font-size:.82em;font-weight:500;color:#426168;font-variant-numeric:tabular-nums}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-locate{min-width:44px;padding-inline:5px}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-include{min-width:58px;padding-inline:5px}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-include[aria-pressed="false"]{color:#863818;border-color:#d5b19c;background:#fff9f3}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-expand,.pf-solbi-options-roof-picker .pf-solbi-options-roof-reset{width:100%;margin-top:6px;color:#09585d}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-reset{border:0;background:transparent;text-decoration:underline;text-underline-offset:3px}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-jump{display:block;max-width:100%;width:100%;font:inherit;font-size:16px;line-height:1.4;color:#193b42;border:1px solid #b9cdce;border-radius:8px;min-height:44px;background:#fff;padding:6px;margin:0 0 6px}',
    '.pf-solbi-options-roof-picker .pf-solbi-options-roof-tip{font-size:.83em;line-height:1.5;color:#385760;margin:7px 0 0}',
    '@container (max-width:202px){.pf-solbi-options-roof-row{flex-wrap:wrap}.pf-solbi-options-roof-caption{flex-basis:100%}.pf-solbi-options-roof-row button{flex:1}}',
    '.pf-solbi-options [disabled]{cursor:default;opacity:.55}',
    '.pf-solbi-options[data-state]:not([data-state="open"]) .pf-solbi-options-chip[aria-pressed="true"]{opacity:1}',
    '.pf-solbi-options [hidden]{display:none!important}',
    // touch: 44px targets and a 16px base (no zoom on focus)
    '@media (pointer:coarse),(max-width:560px){',
    '.pf-solbi-options{font-size:16px;padding:12px 10px}',
    '.pf-solbi-options-chip,.pf-solbi-options-more,.pf-solbi-options-submit,.pf-solbi-options-cancel,.pf-solbi-options-input{min-height:44px}',
    '.pf-solbi-options-list summary{min-height:44px}',
    '.pf-solbi-options-cancel{flex:1 1 96px}',
    '}',
    '@media (prefers-reduced-motion:reduce){.pf-solbi-options-chip,.pf-solbi-options-more{transition:none}}'
  ].join('\n');
  var cards = {};   // draft id -> the cards drawn for it (a redraw from history, a card shown again)
  var counter = 0;

  function injectStyle(doc) {
    if (!doc || doc.getElementById(STYLE_ID)) return;
    var style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }

  function make(doc, tag, cls, text) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null && text !== '') node.textContent = String(text);
    return node;
  }

  function same(a, b) { return String(a) === String(b); }

  // Display-only grouping. Every roof keeps the original area rank. Only an explicit
  // inclusion toggle edits roofExclude, never browsing, zooming or opening the list.
  function roofPicker(doc, field, group, picks, controls, state, selected, setExcluded) {
    var opts = group.options;
    var view = group.roofView || {};
    var points = Array.isArray(view.points) ? view.points : [];
    var overview = Array.isArray(view.shown) ? view.shown : [];
    var count = opts.length, focus = null, enlarged = false, expanded = false;
    var compact = count > 5 ? 2 : count;
    var lastMain = null, lastExclude = null;
    function add(target, tag, cls, text) {
      var el = make(doc, tag, cls, text);
      target.appendChild(el);
      return el;
    }
    function button(parent, cls, text, run) {
      var el = add(parent, 'button', cls, text);
      el.type = 'button';
      el.setAttribute('type','button');
      el.addEventListener('click', function () { if (state() === 'open') run(); });
      controls.push(el);
      return el;
    }
    function point(n) {
      var p = points[n - 1];
      return Array.isArray(p) && p.length === 2 && p.every(function (v) {
        return typeof v === 'number' && v >= 0 && v <= 1;
      }) ? p : null;
    }
    function jumpTo(n) {
      focus = n; enlarged = false;
      draw();
    }
    field.className += ' pf-solbi-options-roof-picker';
    picks.setAttribute('aria-live','polite');
    var map, photo, pins;
    if (points.length === count && typeof view.plain === 'string' && view.plain &&
        typeof view.aspect === 'number' && view.aspect > 0 && isFinite(view.aspect)) {
      map = add(field, 'div', 'pf-solbi-options-roof-map');
      map.style.aspectRatio = '1 / ' + view.aspect;
      photo = add(map, 'img', '');
      photo.alt = '분석 대상 건물 외곽과 지붕 위치';
      photo.src = 'data:image/jpeg;base64,' + view.plain;
      pins = add(map, 'div', '');
      pins.setAttribute('aria-hidden','true');
    } else if (typeof group.image === 'string' && group.image.indexOf('data:image/jpeg;base64,') === 0) {
      // A restored draft can still contain a single, already labelled bitmap.
      var old = add(field, 'details', 'pf-solbi-options-list');
      add(old, 'summary', '', '이전 번호 지도 보기');
      add(old, 'img', 'pf-solbi-options-image').src = group.image;
    }
    var meta = add(field, 'div', 'pf-solbi-options-roof-meta');
    var caption = add(meta, 'span', '');
    caption.setAttribute('aria-live', 'polite');
    var zoom = button(meta, 'pf-solbi-options-roof-zoom', '확대', function () { enlarged = !enlarged; draw(); });
    var resetView = button(meta, 'pf-solbi-options-roof-overview', '전체 지도', function () { jumpTo(null); });
    var jump = add(field,'select','pf-solbi-options-roof-jump');
    jump.setAttribute('aria-label','지붕 번호로 바로 찾기');
    controls.push(jump);
    add(jump,'option','','번호로 바로 찾기').value = '';
    var items = add(field,'div','pf-solbi-options-roof-items');
    items.id = field.getAttribute('aria-labelledby') + '-roofs';
    var rows = opts.map(function (opt) {
      var n = opt.value;
      var choice = add(jump,'option','',opt.label+' · '+opt.detail);
      choice.value = String(n);
      var row = add(items,'div','pf-solbi-options-roof-row');
      var label = add(row,'div','pf-solbi-options-roof-caption',opt.label);
      add(label,'small','',opt.detail);
      var locate = button(row,'pf-solbi-options-roof-locate','위치',function () { jumpTo(same(focus,n) ? null : n); });
      locate.setAttribute('aria-label',opt.label+' 위치 보기');
      locate.hidden = !map || !point(n);
      var toggle = button(row,'pf-solbi-options-roof-include','',function () {
        var list = selected().exclude;
        var next = list.filter(function (v) { return !same(v,n); });
        if (list.length === next.length) next.push(n);
        if (next.length >= count) {
          tip.textContent = '분석할 지붕을 하나 이상 남겨 주세요.';
          return;
        }
        setExcluded(next.sort(function (a,b) { return a-b; }));
        draw();
      });
      toggle.setAttribute('aria-label',opt.label+' 분석에 포함');
      return {n:n, row:row, locate:locate, toggle:toggle, choice:choice};
    });
    var more = button(field,'pf-solbi-options-roof-expand','',function () {
      expanded = !expanded;
      if (!expanded) { focus = null; enlarged = false; items.scrollTop = 0; }
      draw();
    });
    more.setAttribute('aria-controls',items.id);
    var reset = button(field,'pf-solbi-options-roof-reset','모두 포함하기',function () { setExcluded([]); draw(); });
    var tip = add(field,'p','pf-solbi-options-roof-tip');
    tip.setAttribute('role','status');
    jump.addEventListener('change',function () {
      if (state() !== 'open') return;
      var found = rows.filter(function (r) { return same(r.n,jump.value); })[0];
      jumpTo(found ? found.n : null);
      if (found) items.scrollTop += found.row.getBoundingClientRect().top - items.getBoundingClientRect().top;
    });
    function drawMap(n,main,excluded) {
      function isOut(number) {
        return !main && excluded.some(function (v) { return same(v,number); });
      }
      if (!map) {
        zoom.hidden = resetView.hidden = true;
        caption.textContent = main ? '주소 지점 기준' : group.image ? '번호는 면적이 큰 순서입니다.' : '지도 없음 · 면적이 큰 순서입니다.';
        return;
      }
      var p = point(n);
      var factor = enlarged && p ? 2.5 : 1;
      function shift(value) { return Math.min(0, Math.max(1-factor, .5-value*factor)); }
      var x = p ? shift(p[0]) : 0, y = p ? shift(p[1]) : 0;
      photo.style.width = factor * 100 + '%';
      photo.style.left = 100*x+'%'; photo.style.top = 100*y+'%';
      pins.textContent = '';
      var placed = [], shown = [];
      // Use a conservative phone width even before the reply enters the document.
      var w = Math.min(160, map.clientWidth || 160), h = w * view.aspect;
      (p ? [n] : main ? [] : overview).forEach(function (number) {
        var pt = point(number);
        if (!pt) return;
        var cx = (factor*pt[0]+x)*w, cy = (factor*pt[1]+y)*h;
        if (placed.some(function (b) { return Math.hypot(b.x-cx,b.y-cy) < 36; })) return;
        if (!p && (cx < 12 || cy < 12 || cx > w-12 || cy > h-12)) return;
        placed.push({x:cx,y:cy}); shown.push(number);
        var pinX = 100*cx/w+'%', pinY = 100*cy/h+'%', offset = 0;
        if (p) {
          // Keep the roof itself visible, particularly on very small outlines.
          var ring = add(pins,'span','pf-solbi-options-roof-target');
          ring.style.left = pinX;
          ring.style.top = pinY;
          offset = cy > h/2 ? -29 : 29;
          ring.setAttribute('data-up',String(offset < 0));
        }
        var pin = add(pins,'span','pf-solbi-options-roof-pin',String(number));
        pin.setAttribute('data-focus',p?'true':'false');
        pin.setAttribute('data-excluded',String(isOut(number)));
        pin.style.left = 'clamp(13px,'+pinX+',100% - 13px)';
        pin.style.top = 'clamp(13px,'+pinY+' + '+offset+'px,100% - 13px)';
      });
      caption.textContent = p ? n+'번 위치'+(isOut(n)?' · 제외':'') : main ? '대표 위치 미확인' :
        shown.length ? '지도에 '+shown.join('·')+'번 표시' : '목록에서 위치를 확인하세요.';
      resetView.hidden = !p || main;
      zoom.hidden = !p;
      zoom.textContent = enlarged ? '축소' : '확대';
      zoom.setAttribute('aria-pressed',String(!!enlarged));
    }
    function draw() {
      var selection = selected(), main = selection.main;
      var kept = count - selection.exclude.length;
      if (lastMain !== main) { enlarged = false; lastMain = main; }
      lastExclude = selection.exclude;
      var n = main ? view.main : focus;
      picks.textContent = main ? '대표 1동' : kept === count ? count+'개 모두 포함' : kept+'개 포함 · '+(count-kept)+'개 제외';
      rows.forEach(function (entry, i) {
        var included = main ? same(entry.n,n) : !selection.exclude.some(function (v) { return same(v,entry.n); });
        entry.row.hidden = main ? !included : i >= compact && !expanded;
        entry.row.setAttribute('data-current',String(same(entry.n,n)));
        entry.locate.setAttribute('aria-pressed',String(same(entry.n,n)));
        entry.locate.hidden = main || !map || !point(entry.n);
        entry.toggle.hidden = main;
        entry.toggle.textContent = included ? '✓ 포함' : '제외';
        entry.toggle.setAttribute('aria-pressed',String(included));
        entry.choice.textContent = opts[i].label+' · '+opts[i].detail+(included?'':' · 제외');
      });
      items.setAttribute('data-expanded',String(expanded && !main));
      jump.hidden = main || !expanded;
      jump.value = n ? String(n) : '';
      more.hidden = main || count <= compact;
      more.setAttribute('aria-expanded',String(expanded));
      more.textContent = expanded ? '목록 접기' : '나머지 '+(count-compact)+'개 보기';
      reset.hidden = main || !selection.exclude.length;
      tip.textContent = main ? (n ? '주소 지점을 기준으로 고른 대표 지붕입니다.' : '분석할 때 주소 기준으로 대표 1동을 정합니다.') :
        (map?'‘위치’로 지붕을 확인하세요. ':'')+'‘포함’을 누르면 해당 지붕을 분석에서 뺍니다.';
      drawMap(n,main,selection.exclude);
    }
    return function () {
      // Editing unrelated conditions must not rebuild a long list or its map.
      var selection = selected();
      if (lastMain !== selection.main || lastExclude !== selection.exclude) draw();
    };
  }

  function validEmail(value, multiple) {
    var parts = String(value || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!parts.length) return '';
    if (parts.length > (multiple ? 2 : 1)) return null;
    for (var i = 0; i < parts.length; i++) if (parts[i].length > 254 || !EMAIL.test(parts[i])) return null;
    return parts.join(', ');
  }

  function render(action, opts) {
    opts = opts || {};
    action = action && typeof action === 'object' ? action : {};
    var doc = opts.document || root.document;
    injectStyle(doc);
    var id = String(action.id || '');
    var groups = Array.isArray(action.groups) ? action.groups.filter(function (g) { return g && g.key && Array.isArray(g.options); }) : [];
    var email = action.email && typeof action.email === 'object' ? action.email : {};
    var multiple = !!email.multiple || Number(action.count) > 1;
    var values = {};
    var uid = 'pf-solbi-options-' + (++counter);
    var state = 'open';
    var controls = [];      // everything that goes read-only
    var redraw = [];        // per group: refresh pressed states and the picked text
    var fields = [];        // {group, field}: showWhen groups are hidden (not removed) while their condition is not met
    var inputs = {};        // group key -> its number field (이격 여유율, a 사업성 설정)
    var hints = [];         // per amount field: refresh the default shown as its placeholder
    var amounts = [];       // the 사업성 설정 groups
    var edited = {};        // group key -> the user (or the request) chose it: a mode change leaves it alone
    var drawers = {};       // group key -> its draw()
    var startMode = (groups.filter(function (g) { return g.key === 'mode'; })[0] || {}).value;
    var finance = null;     // their block, made with the first one
    var grid = null;
    function visible(group) {
      var w = group.showWhen;
      return !w || !w.key || same(values[w.key], w.value);
    }
    function showAll() {
      fields.forEach(function (f) {
        var on = visible(f.group);
        f.field.hidden = !on;
        if (on) { if (f.field.removeAttribute) f.field.removeAttribute('hidden'); }
        else if (f.field.setAttribute) f.field.setAttribute('hidden', '');
      });
      hints.forEach(function (hint) { hint(); });
    }
    // 지붕/토지 changed: every group with `defaults` that the user has not chosen takes the new mode's default
    function follow(mode) {
      groups.forEach(function (g) {
        var d = g.defaults;
        if (!d || typeof d !== 'object' || edited[g.key] || !Object.prototype.hasOwnProperty.call(d, String(mode))) return;
        values[g.key] = d[String(mode)];
        if (inputs[g.key] && g.input !== 'amount') inputs[g.key].value = String(d[String(mode)]);
        if (drawers[g.key]) drawers[g.key]();
      });
    }
    var isDisabled = function () { return typeof opts.disabled === 'function' ? !!opts.disabled() : !!opts.disabled; };

    var box = make(doc, 'section', 'pf-solbi-options');
    box.setAttribute('aria-label', '분석 조건 선택');
    box.setAttribute('data-draft', id);
    box.setAttribute('data-state', state);
    box.appendChild(make(doc, 'h3', 'pf-solbi-options-title', action.title || '분석 조건 선택'));
    var addresses = Array.isArray(action.addresses) ? action.addresses.map(String) : [];
    var count = Number(action.count) || addresses.length;
    if (count > 1) {
      box.appendChild(make(doc, 'p', 'pf-solbi-options-sub', '주소 ' + count + '곳에 같은 조건을 적용합니다.'));
      var listing = make(doc, 'details', 'pf-solbi-options-list');
      listing.appendChild(make(doc, 'summary', '', '주소 목록 보기'));
      var ol = doc.createElement('ol');
      addresses.forEach(function (a) { ol.appendChild(make(doc, 'li', '', a)); });
      listing.appendChild(ol);
      box.appendChild(listing);
    } else if (addresses[0]) {
      box.appendChild(make(doc, 'p', 'pf-solbi-options-sub', addresses[0]));
    }
    if (action.note) box.appendChild(make(doc, 'p', 'pf-solbi-options-sub', action.note));

    var status = make(doc, 'p', 'pf-solbi-options-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    function say(text, tone) {
      status.textContent = String(text || '');
      if (tone) status.setAttribute('data-tone', tone); else if (status.removeAttribute) status.removeAttribute('data-tone');
    }

    groups.forEach(function (group) {
      var options = group.options.filter(function (o) { return o && o.value !== undefined && o.value !== null; });
      var multiple = group.multiple === true;
      values[group.key] = multiple ? (Array.isArray(group.value) ? group.value.slice() : []) : group.value;
      var isOn = function (value) { return multiple ? values[group.key].some(function (v) { return same(v, value); }) : same(value, values[group.key]); };
      // a value the request chose (not the mode's default) counts as chosen: a mode change keeps it
      if (group.defaults && typeof group.defaults === 'object' && Object.prototype.hasOwnProperty.call(group.defaults, String(startMode))
          && !same(group.defaults[String(startMode)], group.value)) edited[group.key] = true;
      var field = make(doc, 'div', 'pf-solbi-options-group');
      field.setAttribute('role', 'group');
      field.setAttribute('data-key', String(group.key));
      var roofList = group.key === 'roofExclude' && multiple && options.length > 1 && (group.roofView || options.length > 5);
      var label = make(doc, 'div', 'pf-solbi-options-label', roofList ? '지붕 선택' : group.label || group.key);
      label.id = uid + '-' + group.key;
      var picked = make(doc, 'span', 'pf-solbi-options-picked');
      label.appendChild(picked);
      field.setAttribute('aria-labelledby', label.id);
      field.appendChild(label);
      if (roofList) {
        var refreshRoofs = roofPicker(doc, field, group, picked, controls, function () { return state; },
          function () { return {main:values.roofScope === 'main', exclude:values[group.key]}; },
          function (next) { values[group.key] = next; edited[group.key] = true; say(''); });
        hints.push(refreshRoofs);
        drawers[group.key] = refreshRoofs;
        fields.push({group:group, field:field});
        box.appendChild(field);
        return;
      }
      // 사업성 설정 (input: 'amount'; owner, 2026-11-21: "설치비던 REC 등 중요한 세팅은 모두 물어봐야지"): one number field
      // with its unit. Empty means the default, shown as the placeholder; it follows the 설치 유형 or the module.
      if (group.input === 'amount') {
        values[group.key] = typeof group.value === 'number' && isFinite(group.value) ? group.value : null;
        if (!finance) {
          finance = make(doc, 'div', 'pf-solbi-options-finance');
          finance.setAttribute('role', 'group');
          finance.setAttribute('aria-label', '사업성 설정');
          finance.appendChild(make(doc, 'div', 'pf-solbi-options-label', '사업성 설정'));
          finance.appendChild(make(doc, 'p', 'pf-solbi-options-help', '비워 두면 회색으로 보이는 기본값으로 계산합니다. 바꿀 값만 적어 주세요.'));
          grid = make(doc, 'div', 'pf-solbi-options-amounts');
          finance.appendChild(grid);
          box.appendChild(finance);
        }
        var cell = make(doc, 'label', 'pf-solbi-options-amount');
        cell.setAttribute('data-key', String(group.key));
        var title = String(group.label || group.key) + (group.unit ? ' (' + group.unit + ')' : '');
        cell.appendChild(make(doc, 'span', 'pf-solbi-options-amount-name', title));
        var amount = make(doc, 'input', 'pf-solbi-options-input');
        var limits = Array.isArray(group.range) ? group.range : [0, Infinity];
        var set = { type: 'number', inputmode: 'decimal', step: String(group.step || 1), min: String(limits[0]), 'aria-label': title };
        if (isFinite(limits[1])) set.max = String(limits[1]);
        Object.keys(set).forEach(function (k) { amount.setAttribute(k, set[k]); });
        if (values[group.key] !== null) amount.value = String(values[group.key]);
        hints.push(function () {
          var follows = group.follows, shown = group['default'];
          if (follows && follows.values && Object.prototype.hasOwnProperty.call(follows.values, String(values[follows.key]))) shown = follows.values[String(values[follows.key])];
          var text = shown === undefined || shown === null ? '미입력' : String(shown);
          amount.placeholder = text;
          amount.setAttribute('placeholder', text);
        });
        amount.addEventListener('input', function () {
          if (state !== 'open') return;
          var raw = String(amount.value || '').trim();
          values[group.key] = raw ? Number(raw) : null;
          say('');
        });
        cell.appendChild(amount);
        if (group.help) cell.appendChild(make(doc, 'span', 'pf-solbi-options-amount-help', group.help));
        grid.appendChild(cell);
        controls.push(amount);
        inputs[group.key] = amount;
        amounts.push(group);
        fields.push({ group: group, field: cell });
        return;
      }
      // 모듈·인버터 (input: 'select'): every registered item in one dropdown, the main ones first (owner, 2026-11-21)
      if (group.input === 'select') {
        var select = make(doc, 'select', 'pf-solbi-options-input pf-solbi-options-select');
        select.setAttribute('aria-labelledby', label.id);
        var entries = [];
        var add = function (parent, option) {
          var item = make(doc, 'option', '', String(option.label != null ? option.label : option.value) + (option.detail ? ' · ' + option.detail : ''));
          item.value = String(option.value);
          item.setAttribute('value', String(option.value));
          parent.appendChild(item);
          entries.push({ option: option, item: item });
        };
        var main = options.filter(function (o) { return o.featured; });
        var rest = options.filter(function (o) { return !o.featured; });
        if (main.length && rest.length) {
          [['주요 장비', main], ['전체 장비', rest]].forEach(function (part) {
            var section = make(doc, 'optgroup');
            section.label = part[0];
            section.setAttribute('label', part[0]);
            part[1].forEach(function (o) { add(section, o); });
            select.appendChild(section);
          });
        } else options.forEach(function (o) { add(select, o); });
        entries.forEach(function (e) {
          var on = same(e.option.value, values[group.key]);
          e.item.selected = on;
          if (on) select.value = String(e.option.value);
        });
        select.addEventListener('change', function () {
          if (state !== 'open') return;
          entries.forEach(function (e) { if (same(e.option.value, select.value)) values[group.key] = e.option.value; });
          say('');
          showAll();
        });
        field.appendChild(select);
        controls.push(select);
        if (group.help) field.appendChild(make(doc, 'p', 'pf-solbi-options-help', group.help));
        fields.push({ group: group, field: field });
        box.appendChild(field);
        return;
      }
      if (typeof group.image === 'string' && group.image.indexOf('data:image/jpeg;base64,') === 0) {
        var picture = make(doc, 'img', 'pf-solbi-options-image');
        picture.setAttribute('alt', (group.label || '') + ' 번호 지도');
        picture.src = group.image;
        field.appendChild(picture);
      }
      var chips = make(doc, 'div', 'pf-solbi-options-chips');
      var hasRest = options.some(function (o) { return o.featured; }) && options.some(function (o) { return !o.featured; });
      var expanded = false;
      var custom = null;
      var buttons = options.map(function (option) {
        var chip = make(doc, 'button', 'pf-solbi-options-chip');
        chip.type = 'button';
        chip.setAttribute('type', 'button');
        chip.setAttribute('data-value', String(option.value));
        chip.appendChild(make(doc, 'span', 'pf-solbi-options-name', option.label != null ? option.label : option.value));
        if (option.detail) chip.appendChild(make(doc, 'span', 'pf-solbi-options-detail', option.detail));
        chip.addEventListener('click', function () {
          if (state !== 'open') return;
          if (multiple) {
            var list = values[group.key].filter(function (v) { return !same(v, option.value); });
            if (list.length === values[group.key].length) list.push(option.value);
            values[group.key] = list.sort(function (a, b) { return a - b; });
          } else values[group.key] = option.value;
          edited[group.key] = true;
          if (custom) custom.value = '';
          if (group.key === 'mode') follow(option.value);
          say('');
          draw();
          showAll();
        });
        chips.appendChild(chip);
        controls.push(chip);
        return { option: option, chip: chip };
      });
      var more = null;
      if (hasRest) {
        more = make(doc, 'button', 'pf-solbi-options-more', '전체 보기');
        more.type = 'button';
        more.setAttribute('type', 'button');
        more.setAttribute('aria-expanded', 'false');
        more.addEventListener('click', function () {
          expanded = !expanded;
          draw();
        });
        chips.appendChild(more);
      }
      // 이격 여유율 (a group with a number range): the number is typed, min ~ max (owner, 2026-11-21: no preset choices).
      // A payload that still lists choices keeps its chips beside the field.
      // 지붕 경사 (unit °, optional: empty = the per-roof estimate) is such a field too (2026-11-30).
      var numeric = typeof group.max === 'number';
      var low = numeric ? Number(group.min || 0) : 0;
      var typedOnly = numeric && !options.length;
      var unit = group.unit || '%';
      var optional = !!group.optional || group.value === null && unit !== '%';
      if (!typedOnly) field.appendChild(chips);
      if (numeric) {
        var row = make(doc, 'label', 'pf-solbi-options-custom', typedOnly ? '숫자로 입력' : '직접 입력');
        custom = make(doc, 'input', 'pf-solbi-options-input');
        var attrs = { type: 'number', inputmode: 'decimal', min: String(low), max: String(group.max), step: '1',
          placeholder: group.placeholder ? String(group.placeholder) : low + '~' + group.max,
          'aria-label': (group.label || '') + (typedOnly ? ' 숫자로 입력 (' + low + '~' + group.max + unit + ')' : ' 직접 입력 (' + unit + ')') };
        Object.keys(attrs).forEach(function (k) { custom.setAttribute(k, attrs[k]); });
        if (!options.some(function (o) { return same(o.value, group.value); }) && group.value != null) custom.value = String(group.value);
        custom.addEventListener('input', function () {
          if (state !== 'open') return;
          var raw = String(custom.value || '').trim();
          edited[group.key] = true;
          if (raw) values[group.key] = Number(raw);
          else if (optional) values[group.key] = null;  // empty: the estimate
          else if (typedOnly) values[group.key] = NaN;  // an emptied field is no value: the submit asks for the number
          else if (!options.some(function (o) { return same(o.value, values[group.key]); })) values[group.key] = group.value;
          say('');
          draw();
        });
        row.appendChild(custom);
        row.appendChild(make(doc, 'span', '', typedOnly ? unit + ' (' + low + '~' + group.max + ')' : unit));
        field.appendChild(row);
        controls.push(custom);
        inputs[group.key] = custom;
      }
      if (group.help) field.appendChild(make(doc, 'p', 'pf-solbi-options-help', group.help));
      function draw() {
        var current = values[group.key];
        var shown = null;
        buttons.forEach(function (entry) {
          var on = isOn(entry.option.value);
          entry.chip.setAttribute('aria-pressed', on ? 'true' : 'false');
          // the rest stays behind "전체 보기", except the one that is chosen
          entry.chip.hidden = !!(hasRest && !expanded && !entry.option.featured && !on);
          if (on) shown = entry.option;
        });
        if (more) {
          more.textContent = expanded ? '주요 항목만 보기' : '전체 보기';
          more.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        }
        if (multiple) {
          picked.textContent = current.length ? current.join('·') + '번 빼고 분석' : '모두 분석';
          return;
        }
        picked.textContent = shown ? String(shown.label != null ? shown.label : shown.value)
          : (numeric && typeof current === 'number' && isFinite(current) && current >= low && current <= group.max ? current + unit
            : numeric && optional && current == null && group.placeholder ? String(group.placeholder) : '');
      }
      redraw.push(draw);
      drawers[group.key] = draw;
      draw();
      fields.push({ group: group, field: field });
      box.appendChild(field);
    });
    showAll();

    // the e-mail the PDF report goes to (optional)
    var mail = null;
    if (email.label || email.value !== undefined) {
      var mailField = make(doc, 'div', 'pf-solbi-options-group');
      var mailLabel = make(doc, 'label', 'pf-solbi-options-label', email.label || 'PDF 리포트 받을 이메일');
      mail = make(doc, 'input', 'pf-solbi-options-input');
      mail.id = uid + '-email';
      mailLabel.setAttribute('for', mail.id);
      var mailAttrs = { type: multiple ? 'text' : 'email', inputmode: 'email', autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false',
        maxlength: multiple ? '520' : '254', placeholder: multiple ? 'name@example.com (쉼표로 2개까지)' : 'name@example.com' };
      Object.keys(mailAttrs).forEach(function (k) { mail.setAttribute(k, mailAttrs[k]); });
      mail.value = email.mailReady === false ? '' : String(email.value || '');
      var wrap = make(doc, 'div', 'pf-solbi-options-email');
      wrap.appendChild(mail);
      mailField.appendChild(mailLabel);
      mailField.appendChild(wrap);
      mailField.appendChild(make(doc, 'p', 'pf-solbi-options-help', email.mailReady === false
        ? '메일 서버 설정이 없어 지금은 메일로 보낼 수 없습니다. 결과에서 PDF를 받을 수 있습니다.'
        : (email.required ? '분석이 끝나면 이 주소로 PDF 리포트를 보냅니다.' : '선택 사항입니다. 넣어 두면 분석이 끝난 뒤 PDF 리포트를 이 주소로 보냅니다.')));
      if (email.mailReady === false) mail.disabled = true;
      box.appendChild(mailField);
      controls.push(mail);
    }

    var actions = make(doc, 'div', 'pf-solbi-options-actions');
    var submit = make(doc, 'button', 'pf-solbi-options-submit', action.submitLabel || '이 조건으로 분석');
    submit.type = 'button';
    submit.setAttribute('type', 'button');
    var cancel = make(doc, 'button', 'pf-solbi-options-cancel', action.cancelLabel || '취소');
    cancel.type = 'button';
    cancel.setAttribute('type', 'button');
    actions.appendChild(submit);
    actions.appendChild(cancel);
    controls.push(submit, cancel);
    box.appendChild(actions);
    box.appendChild(status);

    function lock(next, text) {
      state = next;
      box.setAttribute('data-state', next);
      controls.forEach(function (c) { c.disabled = true; });
      if (root.clearTimeout && timer) root.clearTimeout(timer);
      say(text != null ? text : (LOCKED[next] || LOCKED.closed), next === 'submitted' ? 'ok' : '');
    }
    function expired() { return !!action.expiresAt && Date.now() / 1000 >= Number(action.expiresAt); }
    function hold(on) {
      // while a message is on its way the buttons do nothing twice
      submit.disabled = on; cancel.disabled = on;
    }
    function hand(message, extra, done, sending) {
      if (state !== 'open') return;
      if (expired()) { lock('expired'); return; }
      if (isDisabled() || typeof opts.send !== 'function') { say('지금은 보낼 수 없습니다. 잠시 후 다시 눌러 주세요.', 'fail'); return; }
      state = 'sending';
      hold(true);
      say(sending);
      var result;
      try { result = opts.send(message, extra); } catch (_) { result = false; }
      Promise.resolve(result).then(function (sent) {
        if (state !== 'sending') return;  // the server's answer already settled the card
        if (sent === false) { state = 'open'; hold(false); say('지금은 보낼 수 없습니다. 잠시 후 다시 눌러 주세요.', 'fail'); return; }
        lock(done);
      }, function () {
        if (state !== 'sending') return;
        state = 'open'; hold(false); say('보내지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.', 'fail');
      });
    }
    submit.addEventListener('click', function () {
      if (state !== 'open') return;
      var chosen = { id: id };
      for (var i = 0; i < groups.length; i++) {
        var group = groups[i], value = values[group.key];
        if (!visible(group)) continue;
        if (group.input === 'amount') {
          if (value === null || value === undefined) continue;  // empty: the default
          var limits = Array.isArray(group.range) ? group.range : [0, Infinity];
          if (typeof value !== 'number' || !isFinite(value) || value < limits[0] || value > limits[1] || (group.whole && Math.floor(value) !== value)) {
            say((group.label || '값') + ' 값은 ' + limits[0] + '~' + limits[1] + (group.unit || '') + (group.whole ? ' 사이의 정수로' : ' 범위의 숫자로') + ' 입력하세요.', 'fail');
            if (inputs[group.key] && inputs[group.key].focus) inputs[group.key].focus();
            return;
          }
          chosen[group.key] = value;
          continue;
        }
        if (typeof group.max === 'number') {
          if ((value === null || value === undefined) && (group.optional || (group.value === null && group.unit && group.unit !== '%'))) continue;
          if (typeof value !== 'number' || !isFinite(value) || value < (group.min || 0) || value > group.max) {
            say((group.label || '값') + '은 ' + (group.min || 0) + '~' + group.max + (group.unit || '%') + ' 사이의 숫자로 입력하세요.', 'fail');
            var typed = inputs[group.key];
            if (typed && typed.focus) typed.focus();
            return;
          }
        }
        chosen[group.key] = value;
      }
      var address = mail && !mail.disabled ? validEmail(mail.value, multiple) : '';
      if (address === null) {
        say(multiple ? '받을 메일 주소를 확인해 주세요. 쉼표로 구분해 2개까지 넣을 수 있습니다.' : '받을 메일 주소 하나를 정확히 입력해 주세요. 예: name@example.com', 'fail');
        if (mail.focus) mail.focus();
        return;
      }
      chosen.email = address;
      if (amounts.length) chosen.financeShown = true;  // this card states every 사업성 설정: an empty field is the default
      hand(action.submitMessage || SUBMIT_MESSAGE, { analysisOptions: chosen }, 'submitted', '접수 중…');
    });
    cancel.addEventListener('click', function () {
      hand(CANCEL_MESSAGE, {}, 'cancelled', '취소하는 중…');
    });

    var timer = 0;
    if (action.expiresAt && root.setTimeout) {
      var left = Number(action.expiresAt) * 1000 - Date.now();
      if (left > 0 && left < 2147483647) timer = root.setTimeout(function () { if (state === 'open') lock('expired'); }, left);
    }
    var api = {
      id: id,
      state: function () { return state; },
      values: function () { var out = {}; Object.keys(values).forEach(function (k) { out[k] = values[k]; }); return out; },
      lock: lock
    };
    box.pfOptions = api;
    if (id) {
      // an earlier card of the same draft (shown again after a refused value) hands over to this one
      (cards[id] || []).forEach(function (old) { if (old.state() === 'open' || old.state() === 'sending') old.lock('replaced'); });
      (cards[id] = cards[id] || []).push(api);
    }
    if (expired()) lock('expired');
    else if (isDisabled() && opts.readOnly) lock('closed');
    return box;
  }

  /* The server ended a draft: its cards are read-only from now on. A card that already says so keeps its own words. */
  function settle(id, next) {
    (cards[String(id || '')] || []).forEach(function (card) {
      var now = card.state();
      if (now === 'open' || now === 'sending') card.lock(LOCKED[next] ? next : 'closed');
    });
  }

  var api = { render: render, settle: settle, css: CSS, SUBMIT_MESSAGE: SUBMIT_MESSAGE, CANCEL_MESSAGE: CANCEL_MESSAGE };
  root.PFSolbiOptions = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
