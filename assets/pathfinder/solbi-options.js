/* Solbi's analysis conditions card (owner request 2026-11-10): when a chat asks to analyse an address, the reply carries
   action.kind === 'analysis_options' (pf_solbi_analysis_options.card) and this renders it on both surfaces — the phone page
   (templates/solbi_mobile.html, renderCards) and the PC panel (static/ai_assistant.js, lazy-loaded).

     PFSolbiOptions.render(action, {send, disabled})  ->  the card's element
       action   {id, expiresAt, addresses, count, groups:[{key,label,value,options:[{value,label,detail,featured}],
                 showWhen:{key,value}?, multiple?, image?}],   (a group with showWhen is rendered hidden unless the named group
                 has that value; `multiple`: chips that toggle, the value a list — 뺄 지붕, none chosen = every roof; `image`:
                 a data:image/jpeg URL drawn above the chips — the address's roofs numbered on the aerial image)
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
      var label = make(doc, 'div', 'pf-solbi-options-label', group.label || group.key);
      label.id = uid + '-' + group.key;
      var picked = make(doc, 'span', 'pf-solbi-options-picked');
      label.appendChild(picked);
      field.setAttribute('aria-labelledby', label.id);
      field.appendChild(label);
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
