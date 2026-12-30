// 品牌專區的回報表單。語法刻意保守，LINE 和 Gmail 的內建瀏覽器才跑得動。
// 檢查規則和 4_tools/senders/回報表單接收.gs 相同，那邊會再檢查一次，改的時候兩邊一起改。
(function () {
  var source = document.getElementById('form-data');
  if (!source) return;
  var data = JSON.parse(source.textContent);
  var WEEK = '日一二三四五六';
  var OTHER = '其他';
  var MAX_MONEY = 999999;
  var TIMEOUT = 60000;
  var PICK_WAIT = 700;      // 停止輸入多久之後，才把唯一符合的品牌直接帶出來

  var form = byId('report-form');
  var brand = null;         // 選好的品牌
  var paidEdited = false;   // 實際匯款金額自己改過，就不再跟著應匯金額變
  var sending = false;
  var only = null;          // 可以直接帶出的品牌：剛好一家符合才有
  var pickTimer = 0;
  var composing = false;    // 輸入法正在組字
  var last = { body: '', key: '' };

  function byId(id) { return document.getElementById(id); }
  function show(node, on) { node.hidden = !on; }
  function money(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ',') + ' 元'; }
  // 畫面上的斜線用全形。只用在顯示，送出的內容不能換
  function wide(text) { return text.replace(/\//g, '／'); }
  function half(text) { return text.normalize ? text.normalize('NFKC') : text; }
  // 搜尋用：全形半形、大小寫、重音（é 和 e）、空白、標點符號、臺和台都當成一樣
  function fold(text) {
    var t = text.normalize ? text.normalize('NFKD') : text;
    return t.toLowerCase().replace(/臺/g, '台')
      .replace(/[\s!-\/:-@\[-`{-~\u00a0-\u00bf\u00d7\u0300-\u036f\u2000-\u206f\u2190-\u2bff\u3001-\u3004\u3008-\u3020\u30fb\ufe0f]/g, '');
  }
  function value(id) { return byId(id).value.replace(/^\s+|\s+$/g, ''); }
  function all(selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); }

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // 斜線和括號旁邊放一個不顯示的字元（U+2060），日期才不會被拆成兩行
  function dayText(iso) {
    var p = iso.split('-').map(Number);
    return p[1] + '\u2060／\u2060' + p[2] + '\u2060（' + WEEK.charAt(new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()) + '）';
  }

  // 台灣的今天，和手機設定的時區無關
  function today() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }

  // 「3,000」和全形數字可以，「3000+100」不行。看不懂回傳 null，不會自己猜
  function parseMoney(text) {
    var t = half(text).replace(/\s/g, '');
    if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(t)) return null;
    var n = Number(t.replace(/,/g, ''));
    return n <= MAX_MONEY ? n : null;
  }

  // ---- 錯誤訊息 ----

  all('.field', form).forEach(addErrorLine);

  function addErrorLine(box) {
    var line = make('p', 'error');
    line.id = 'error-' + box.getAttribute('data-field');
    line.hidden = true;
    box.appendChild(line);
  }

  function fieldBox(name) { return form.querySelector('[data-field="' + name + '"]'); }

  function setError(name, text) {
    var box = fieldBox(name);
    var line = byId('error-' + name);
    line.textContent = text || '';
    line.hidden = !text;
    box.className = text ? 'field has-error' : 'field';
    all('input, textarea', box).forEach(function (input) {
      if (text) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', line.id);
      } else {
        input.removeAttribute('aria-invalid');
        input.removeAttribute('aria-describedby');
      }
    });
  }

  // 開始改就先把那一格的錯誤拿掉
  function clearOnEdit(event) {
    var node = event.target;
    while (node && node !== form && !(node.getAttribute && node.getAttribute('data-field'))) node = node.parentNode;
    if (node && node !== form) setError(node.getAttribute('data-field'), '');
    show(byId('form-message'), false);
  }

  // ---- 選品牌 ----

  var duplicated = {};
  data.brands.forEach(function (b) { duplicated[b.name] = (duplicated[b.name] || 0) + 1; });

  var options = data.brands.map(function (b) {
    var item = make('li');
    var button = make('button', 'option');
    button.type = 'button';
    // 有同名的品牌時加上編號，才分得出來
    button.appendChild(make('span', 'option-name', b.name + (duplicated[b.name] > 1 ? '（' + b.code + '）' : '')));
    button.appendChild(make('span', 'option-days', b.days.map(dayText).join('、')));
    button.addEventListener('click', function () { choose(b); });
    item.appendChild(button);
    return { brand: b, item: item, words: fold(b.name) + ' ' + fold(b.code) };
  });

  function filter() {
    var typed = value('brand-search');
    var query = fold(typed);
    var words = typed.split(/\s+/).map(fold);
    var list = byId('brand-options');
    // 還沒輸入就不列出品牌。整串找不到時，分開的每個詞都有出現也算符合
    var hits = !query ? [] : options.filter(function (o) {
      return o.words.indexOf(query) >= 0 || words.every(function (w) { return o.words.indexOf(w) >= 0; });
    });
    list.textContent = '';
    hits.forEach(function (o) { list.appendChild(o.item); });
    show(list, hits.length > 0);
    // 注音還沒選字的時候，先不要說找不到
    show(byId('brand-none'), !!query && !hits.length && !/[\u3105-\u312f]/.test(typed));
    list.scrollTop = 0;

    // 一個字太短，不直接帶出。名稱沒有符合、只碰巧和編號的一部分相同時也不帶，免得帶到不相干的品牌
    var enough = typed.replace(/\s/g, '').length >= 2 && query.length >= 2;
    only = enough && hits.length === 1 ? hits[0].brand : null;
    if (only) {
      var name = fold(only.name);
      var named = name.indexOf(query) >= 0 || words.every(function (w) { return name.indexOf(w) >= 0; });
      if (!named && fold(only.code) !== query) only = null;
    }
  }

  // 直接帶出唯一符合的品牌。打到一半不能跳走，所以每次輸入都重新計時
  function pickLater() {
    clearTimeout(pickTimer);
    if (only && !composing) pickTimer = setTimeout(pickOnly, PICK_WAIT);
  }

  function pickOnly() {
    clearTimeout(pickTimer);
    if (only && !composing && !brand) choose(only);
  }

  function choose(b) {
    clearTimeout(pickTimer);
    brand = b;
    byId('chosen-name').textContent = b.name;
    byId('chosen-code').textContent = b.code;
    var days = byId('chosen-days');
    days.textContent = '';
    b.days.forEach(function (day, i) {  // 一天一段，真的放不下時只會從兩天之間換行
      days.appendChild(make('span', 'whole', dayText(day) + (i < b.days.length - 1 ? '、' : '')));
    });
    byId('chosen-fee').textContent = money(b.fee);
    show(byId('brand-picker'), false);
    show(byId('brand-chosen'), true);
    show(byId('form-rest'), true);
    setError('brand', '');
    drawChairs();
    update();
    byId('chosen-name').focus();
  }

  function unchoose() {
    clearTimeout(pickTimer);
    brand = null;
    byId('brand-search').value = '';
    show(byId('brand-picker'), true);
    show(byId('brand-chosen'), false);
    show(byId('form-rest'), false);
    filter();
  }

  // ---- 椅子 ----

  function drawChairs() {
    var root = byId('chairs');
    root.textContent = '';
    if (!data.chairMax) return;
    brand.days.forEach(function (day) {
      var box = make('fieldset', 'field');
      box.setAttribute('data-field', 'chair-' + day);
      box.appendChild(make('legend', '', dayText(day) + '要租借幾張椅子？'));
      box.appendChild(make('p', 'small', '每張 ' + money(data.chairFee)));
      var row = make('div', 'counts');
      for (var n = 0; n <= data.chairMax; n += 1) {
        var label = make('label', 'count');
        var input = make('input');
        input.type = 'radio';
        input.name = 'chair-' + day;
        input.value = String(n);
        input.checked = n === 0;
        label.appendChild(input);
        label.appendChild(make('span', '', String(n)));
        row.appendChild(label);
      }
      box.appendChild(row);
      root.appendChild(box);
      addErrorLine(box);
    });
  }

  function checkedValues(name) {
    return all('input[name="' + name + '"]:checked', form).map(function (i) { return i.value; });
  }

  // ---- 金額 ----

  function amounts() {
    var chairs = {};
    var count = 0;
    brand.days.forEach(function (day) {
      chairs[day] = data.chairMax ? Number(checkedValues('chair-' + day)[0] || 0) : 0;
      count += chairs[day];
    });
    var hasCredit = checkedValues('has-credit')[0] === 'yes';
    var credit = hasCredit ? parseMoney(value('credit')) : 0;
    var chairFee = count * data.chairFee;
    return {
      chairs: chairs, count: count, chairFee: chairFee, hasCredit: hasCredit, credit: credit,
      due: Math.max(0, brand.fee + chairFee - (credit || 0))
    };
  }

  // note 是標籤後面的括號，放不下時整段換到下一行
  function addLine(list, label, text, className, note) {
    var row = make('div', className);
    var term = make('dt', '', label);
    if (note) term.appendChild(make('span', 'whole', note));
    row.appendChild(term);
    row.appendChild(make('dd', '', text));
    list.appendChild(row);
  }

  function update() {
    if (!brand) return;
    var a = amounts();
    show(byId('credit-box'), a.hasCredit);

    var list = byId('sum-lines');
    list.textContent = '';
    addLine(list, '市集費用', money(brand.fee), '', '（' + brand.days.length + ' 天）');
    if (data.chairMax) addLine(list, '＋租借椅子', money(a.chairFee), '', '（共 ' + a.count + ' 張 × ' + data.chairFee + ' 元）');
    addLine(list, '－延期折抵', a.credit === null ? '還沒填好' : money(a.credit));
    byId('sum-due').textContent = a.credit === null ? '請先填好折抵金額' : money(a.due);
    byId('sum-note').textContent = a.hasCredit ? '折抵金額會由主辦核對。' : '';

    var free = a.credit !== null && a.due === 0;
    show(byId('pay-box'), !free);
    show(byId('no-pay'), free);
    if (!paidEdited) byId('paid').value = a.credit === null || free ? '' : String(a.due);
    var paid = parseMoney(value('paid'));
    var differs = !free && a.credit !== null && paid !== null && paid !== a.due;
    byId('paid-hint').textContent = differs
      ? '和應匯金額 ' + money(a.due) + '不同，' + (paid > a.due ? '多 ' : '少 ') + money(Math.abs(paid - a.due)) + '。確定匯的是這個金額再送出。'
      : '';
    show(byId('paid-hint'), differs);

    data.questions.forEach(function (q, number) {
      var other = byId('q' + number + '-other');
      if (other) show(other, checkedValues('q' + number).indexOf(OTHER) >= 0);
    });
  }

  // ---- 檢查並整理成要送出的內容 ----

  function collect() {
    var errors = [];
    function fail(name, text) { setError(name, text); errors.push(name); }
    all('.field', form).forEach(function (box) { setError(box.getAttribute('data-field'), ''); });

    var a = amounts();
    var out = {
      event: data.event, code: brand.code, brand: brand.name, days: brand.days, fee: brand.fee,
      chairs: a.chairs, chairFee: a.chairFee, credit: a.credit, creditNote: '', due: a.due,
      paid: 0, last5: '', payer: '', paidDate: '', answers: {}, message: value('message'),
      trap: byId('lole-extra').value
    };
    if (a.hasCredit) {
      out.creditNote = value('credit-note');
      if (!value('credit')) fail('credit', '請填折抵金額。沒有要折抵的話，上面請改選「沒有」。');
      else if (a.credit === null) fail('credit', '只能填數字，例如 1500。');
      else if (a.credit === 0) fail('credit', '折抵金額要大於 0。沒有要折抵的話，上面請改選「沒有」。');
      if (!out.creditNote) fail('creditNote', '請寫是哪一場延期的，主辦才查得到。');
    }

    if (a.credit === null || a.due > 0) {
      out.paid = parseMoney(value('paid'));
      if (!value('paid')) fail('paid', '請填實際匯了多少錢。');
      else if (out.paid === null) fail('paid', '只能填一個數字，不要寫算式，例如 3100。');
      else if (out.paid === 0) fail('paid', '匯款金額要大於 0。');

      out.last5 = half(value('last5'));
      if (!out.last5) fail('last5', '請填匯款帳號的最後五個數字。');
      else if (!/^\d{5}$/.test(out.last5)) fail('last5', '要剛好五個數字，開頭是 0 也要填。');

      out.payer = value('payer');
      if (!out.payer) fail('payer', '請填匯款帳戶的戶名。');

      out.paidDate = value('paid-date');
      if (!out.paidDate) fail('paidDate', '請選匯款日期。');
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(out.paidDate)) fail('paidDate', '日期請寫成 2027-01-05 這種格式。');
      else if (out.paidDate > today()) fail('paidDate', '匯款日期不能是未來。請在匯款之後再送出回報。');
      else if (out.paidDate < data.earliest) fail('paidDate', '這個日期太早了，請確認年份有沒有選對。');
    }

    data.questions.forEach(function (q, number) {
      var name = 'q' + number;
      var answer;
      if (q.kind === '文字') {
        answer = value(name + '-text');
        if (q.required && !answer) fail(name, '這一題要填。');
      } else {
        var other = byId(name + '-other');
        var missing = false;
        answer = checkedValues(name).map(function (v) {
          if (v !== OTHER || !other) return v;
          var text = value(name + '-other');
          if (!text) missing = true;
          return OTHER + '：' + text.replace(/、/g, '，');  // 頓號是複選答案的分隔符號
        });
        if (missing) fail(name, '選了「其他」，請寫明是什麼。');
        else if (q.required && !answer.length) {
          fail(name, q.kind === '勾選' ? '請先看過，再打勾。' : q.kind === '複選' ? '請至少選一個。' : '請選一個。');
        }
      }
      out.answers[q.title] = answer;
    });
    return { errors: errors, report: out };
  }

  // ---- 送出 ----

  function message(text) {
    var box = byId('form-message');
    box.textContent = text;
    show(box, !!text);
  }

  function setSending(on) {
    sending = on;
    var button = byId('submit');
    button.disabled = on;
    button.textContent = on ? '送出中，請稍等…' : '送出回報';
  }

  function submit(event) {
    event.preventDefault();
    if (sending || !brand) return;
    message('');
    var result = collect();
    if (result.errors.length) {
      message('還沒有送出。有 ' + result.errors.length + ' 個地方要修正，已經用紅字標出來。');
      // 照畫面順序，跳到最上面那一個
      var first = form.querySelector('.has-error');
      var input = first.querySelector('input:not([hidden]), textarea');
      first.scrollIntoView();
      if (input) input.focus();
      return;
    }
    var body = JSON.stringify(result.report);
    // 內容沒改的重送用同一個代碼，接收端就不會多寫一列
    if (body !== last.body) last = { body: body, key: newKey() };
    result.report.key = last.key;
    setSending(true);
    send(JSON.stringify(result.report), function (error, reply) {
      setSending(false);
      if (error) {
        message(error);
        byId('form-message').focus();
        return;
      }
      last = { body: '', key: '' };
      showDone(result.report, reply);
    });
  }

  function newKey() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 6);
  }

  var RETRY = '你填的內容都還在，請檢查網路後再按一次「送出回報」。同樣的內容重複送也沒關係。';

  // 接收端的訊息用的是試算表的欄位名稱，換成頁面上的說法
  function pageWords(text) {
    return wide(String(text).replace(/攤位費/g, '市集費用').replace(/攤商|攤位/g, '品牌'));
  }

  // text/plain 加上不掛 upload 事件，瀏覽器就不會先送預檢請求，Apps Script 沒辦法回應預檢。
  // Apps Script 會回 302，瀏覽器自己跟過去拿到 JSON。只有讀到 ok 和回報編號才算成功。
  function send(body, done) {
    var request = new XMLHttpRequest();
    var finished = false;
    function finish(error, reply) {
      if (finished) return;
      finished = true;
      done(error, reply);
    }
    request.onload = function () {
      var reply = null;
      try { reply = JSON.parse(request.responseText); } catch (e) { reply = null; }
      if (reply && reply.ok === true && reply.id) finish(null, reply);
      else if (reply && reply.error) finish('沒有送出成功：' + pageWords(reply.error));
      else finish('沒有送出成功，接收端沒有正常回應。' + RETRY);
    };
    request.onerror = function () { finish('沒有送出成功，連不上接收端。' + RETRY); };
    request.onabort = request.onerror;
    request.ontimeout = function () { finish('等了一分鐘還沒收到確認，先當作沒有送出成功。' + RETRY); };
    try {
      request.open('POST', data.url, true);
      request.timeout = TIMEOUT;
      request.setRequestHeader('Content-Type', 'text/plain;charset=utf-8');
      request.send(body);
    } catch (e) {
      request.onerror();
    }
  }

  function showDone(r, reply) {
    var list = byId('done-list');
    list.textContent = '';
    addLine(list, '回報編號', reply.id);
    addLine(list, '品牌', r.brand + '（' + r.code + '）');
    addLine(list, '錄取日期', r.days.map(dayText).join('、'));
    if (data.chairMax) {
      addLine(list, '租借椅子', r.days.map(function (d) { return dayText(d) + '\u2060' + r.chairs[d] + '\u00a0張'; }).join('、'));
    }
    if (r.credit) addLine(list, '延期折抵', money(r.credit) + '（' + r.creditNote + '）', 'typed');
    addLine(list, '應匯金額', money(r.due));
    if (r.due > 0) {
      addLine(list, '實際匯款', money(r.paid));
      addLine(list, '後五碼', r.last5);
      addLine(list, '匯款戶名', r.payer, 'typed');
      addLine(list, '匯款日期', r.paidDate);
    }
    data.questions.forEach(function (q) {
      var answer = r.answers[q.title];
      addLine(list, wide(q.title), typeof answer === 'string' ? answer || '沒有填' : wide(answer.join('、')) || '沒有填',
        q.kind === '文字' || q.options.indexOf(OTHER) >= 0 ? 'long typed' : 'long');
    });
    if (r.message) addLine(list, '留言', r.message, 'long typed');
    show(form, false);
    show(byId('form-done'), true);
    byId('report').scrollIntoView();
    byId('form-done').focus();
  }

  function restart() {
    form.reset();
    paidEdited = false;
    message('');
    all('.field', form).forEach(function (box) { setError(box.getAttribute('data-field'), ''); });
    unchoose();
    show(byId('form-done'), false);
    show(form, true);
    byId('report').scrollIntoView();
  }

  // ---- 接上事件 ----

  byId('paid-date').max = today();
  byId('paid-date').min = data.earliest;
  byId('brand-search').addEventListener('input', function () { filter(); pickLater(); });
  byId('brand-search').addEventListener('compositionstart', function () { composing = true; clearTimeout(pickTimer); });
  byId('brand-search').addEventListener('compositionend', function () { composing = false; filter(); pickLater(); });
  byId('brand-search').addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' && event.keyCode !== 13) return;
    event.preventDefault();  // 按搜尋鍵不要送出整張表單
    if (!event.isComposing && event.keyCode !== 229) pickOnly();  // 229 是輸入法用來選字的 Enter
  });
  byId('brand-change').addEventListener('click', function () { unchoose(); byId('brand-search').focus(); });
  byId('paid').addEventListener('input', function () { paidEdited = true; });
  ['input', 'change'].forEach(function (type) {
    form.addEventListener(type, function (event) { clearOnEdit(event); update(); });
  });
  form.addEventListener('submit', submit);
  byId('again').addEventListener('click', restart);
  filter();
  show(byId('form-loading'), false);
  show(form, true);
})();
