/* Ανθοεπιλογές static shop: cart in the browser, orders sent to WhatsApp.
   Card payments (JCC) go through a small Cloudflare Worker; they are switched on by
   putting its address in static/pay.json ({"api": "https://..."}). Empty = WhatsApp only. */
(function () {
  'use strict';

  var script = document.currentScript || document.querySelector('script[src*="antho-static.js"]');
  var ROOT = script.getAttribute('src').replace(/static\/antho-static\.js.*$/, '');
  var KEY = 'antho_cart_v1';
  var DATA = null;
  var PAY = { api: '' };
  var PENDING = 'antho_pay_pending';

  var store = {
    get: function () { try { return JSON.parse(window.localStorage.getItem(KEY) || '[]'); } catch (e) { return memory; } },
    set: function (v) { memory = v; try { window.localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
  };
  var memory = [];

  function money(v) {
    return (Math.round(v * 100) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' €';
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

  function linePrice(it) {
    var p = DATA.p[it.sku];
    if (!p) { return 0; }
    var base = 0;
    p.s.forEach(function (z) { if ((z[0] || '') === (it.size || '')) { base = z[1]; } });
    if (!it.size && p.s.length) { base = p.s[0][1]; }
    p.o.forEach(function (o) {
      var chosen = it.opts && it.opts[o[0]];
      o[1].forEach(function (v) { if (v[0] === chosen) { base += v[1]; } });
    });
    return base;
  }
  function cartCount() { return store.get().reduce(function (n, it) { return n + it.qty; }, 0); }
  function cartTotal() { return store.get().reduce(function (n, it) { return n + linePrice(it) * it.qty; }, 0); }

  function add(item) {
    var cart = store.get();
    var key = item.sku + '|' + (item.size || '') + '|' + JSON.stringify(item.opts || {});
    var found = cart.filter(function (c) { return c.key === key; })[0];
    if (found) { found.qty += item.qty; } else { item.key = key; cart.push(item); }
    store.set(cart);
    refresh();
    toast('Προστέθηκε στο καλάθι: <strong>' + esc(DATA.p[item.sku].n) + '</strong>', true);
  }

  var toastEl, toastTimer;
  function toast(html, withLink) {
    if (!toastEl) { toastEl = el('<div class="as-toast" role="status" aria-live="polite"></div>'); document.body.appendChild(toastEl); }
    toastEl.innerHTML = '<span>' + html + '</span>' + (withLink ? '<a href="' + ROOT + 'cart/">Καλάθι</a>' : '');
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 3500);
  }

  /* Header cart, mobile footer bar and the shop's bottom bar. */
  function refresh() {
    var n = cartCount();
    var total = DATA ? cartTotal() : 0;
    document.querySelectorAll('.antho-count, .site-header-cart .count, .storefront-handheld-footer-bar .count').forEach(function (c) { c.textContent = n; });
    document.querySelectorAll('.site-header-cart .amount').forEach(function (c) { c.textContent = money(total); });
    document.querySelectorAll('.am-cartbar').forEach(function (bar) {
      if (!n) { bar.hidden = true; bar.innerHTML = ''; return; }
      bar.hidden = false;
      bar.innerHTML = '<a href="' + ROOT + 'cart/"><span class="am-cb-n">' + n + '</span><span>Δείτε το καλάθι</span><span class="am-cb-t">' + money(total) + '</span></a>';
    });
  }

  /* "+" buttons on the shop menu and product grids (products with one price). */
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a.ajax_add_to_cart, a.add_to_cart_button');
    if (!a || !DATA) { return; }
    var sku = a.getAttribute('data-product_sku');
    var p = sku && DATA.p[sku];
    if (!p) { return; }
    e.preventDefault();
    if (p.s.filter(function (z) { return z[0]; }).length > 1 || p.o.length) { window.location.href = ROOT + p.u; return; }
    add({ sku: sku, size: p.s[0] ? p.s[0][0] : null, opts: {}, qty: 1 });
  });

  /* Product page buy box. */
  function buyBox(box) {
    var sku = box.getAttribute('data-sku');
    var p = DATA.p[sku];
    if (!p) { box.innerHTML = '<p>Για παραγγελία επικοινωνήστε μαζί μας στο WhatsApp.</p>'; return; }
    var sizes = p.s.filter(function (z) { return z[0]; });
    var h = '';
    if (sizes.length > 1) {
      h += '<fieldset class="as-field"><legend>Μέγεθος</legend><div class="as-pills">';
      sizes.forEach(function (z, i) {
        h += '<label class="as-pill"><input type="radio" name="as-size" value="' + esc(z[0]) + '"' + (i === 0 ? ' checked' : '') + '><span>' + esc(z[0]) + '<small>' + money(z[1]) + '</small></span></label>';
      });
      h += '</div></fieldset>';
    }
    p.o.forEach(function (o, k) {
      h += '<p class="as-field"><label for="as-opt-' + k + '">' + esc(o[0]) + '</label><select id="as-opt-' + k + '" data-attr="' + esc(o[0]) + '">';
      o[1].forEach(function (v) { h += '<option value="' + esc(v[0]) + '">' + esc(v[0]) + (v[1] ? ' (+' + money(v[1]) + ')' : '') + '</option>'; });
      h += '</select></p>';
    });
    h += '<div class="as-row"><div class="as-qty"><button type="button" data-d="-1" aria-label="Λιγότερα">−</button><input type="number" min="1" max="99" value="1" aria-label="Ποσότητα"><button type="button" data-d="1" aria-label="Περισσότερα">+</button></div>'
      + '<button type="button" class="button alt as-add">Προσθήκη στο καλάθι</button></div><p class="as-price"></p>';
    box.innerHTML = h;
    var qty = box.querySelector('.as-qty input');
    function current() {
      var r = box.querySelector('input[name="as-size"]:checked');
      var opts = {};
      box.querySelectorAll('select[data-attr]').forEach(function (s) { opts[s.getAttribute('data-attr')] = s.value; });
      return { sku: sku, size: r ? r.value : (p.s[0] ? p.s[0][0] : null), opts: opts, qty: Math.max(1, Math.min(99, parseInt(qty.value, 10) || 1)) };
    }
    function show() { var it = current(); box.querySelector('.as-price').innerHTML = 'Σύνολο: <strong>' + money(linePrice(it) * it.qty) + '</strong>'; }
    box.addEventListener('change', show);
    box.addEventListener('input', show);
    box.querySelectorAll('.as-qty button').forEach(function (b) {
      b.addEventListener('click', function () { qty.value = Math.max(1, Math.min(99, (parseInt(qty.value, 10) || 1) + parseInt(b.getAttribute('data-d'), 10))); show(); });
    });
    box.querySelector('.as-add').addEventListener('click', function () { add(current()); });
    show();
  }

  /* Cart page with the order form. */
  var SLOTS = ['09:00 – 12:00', '12:00 – 15:00', '15:00 – 18:00', '18:00 – 21:00', 'Όποτε βολεύει'];
  var METHODS = ['Παράδοση στο Γέρι', 'Παράδοση στη Λευκωσία', 'Παράδοση στην υπόλοιπη Κύπρο', 'Παραλαβή από το κατάστημα'];
  function today() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function greekDate(ymd) {
    var days = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
    var d = new Date(ymd + 'T12:00:00');
    return days[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function itemText(it) {
    var p = DATA.p[it.sku];
    var bits = [];
    if (it.size) { bits.push(it.size); }
    Object.keys(it.opts || {}).forEach(function (k) { bits.push(it.opts[k]); });
    return p.n + (bits.length ? ' (' + bits.join(', ') + ')' : '');
  }

  function cartPage(root) {
    var cart = store.get().filter(function (it) { return DATA.p[it.sku]; });
    if (!cart.length) {
      root.innerHTML = '<h1>Καλάθι</h1><div class="as-empty"><p>Το καλάθι σας είναι άδειο.</p><a class="button" href="' + ROOT + 'shop/">Αγοράστε τώρα</a></div>';
      return;
    }
    var h = '<h1>Καλάθι</h1><ul class="as-lines">';
    cart.forEach(function (it, i) {
      var p = DATA.p[it.sku];
      var bits = [];
      if (it.size) { bits.push(it.size); }
      Object.keys(it.opts || {}).forEach(function (k) { bits.push(k + ': ' + it.opts[k]); });
      h += '<li class="as-line"><a class="as-thumb" href="' + ROOT + p.u + '">' + (p.t ? '<img src="' + ROOT + p.t + '" alt="" loading="lazy">' : '') + '</a>'
        + '<div class="as-line-body"><a class="as-name" href="' + ROOT + p.u + '">' + esc(p.n) + '</a>' + (bits.length ? '<span class="as-bits">' + esc(bits.join(' · ')) + '</span>' : '')
        + '<div class="as-line-foot"><div class="as-qty"><button type="button" data-i="' + i + '" data-d="-1" aria-label="Λιγότερα">−</button><span>' + it.qty + '</span><button type="button" data-i="' + i + '" data-d="1" aria-label="Περισσότερα">+</button></div>'
        + '<strong>' + money(linePrice(it) * it.qty) + '</strong></div></div>'
        + '<button type="button" class="as-remove" data-i="' + i + '" aria-label="Αφαίρεση">×</button></li>';
    });
    h += '</ul><p class="as-total">Σύνολο προϊόντων: <strong>' + money(cartTotal()) + '</strong></p>';
    h += '<form class="as-form" novalidate>'
      + '<h2>Πότε και πού;</h2>'
      + '<fieldset class="as-field"><legend>Τρόπος</legend><div class="as-pills">' + METHODS.map(function (m, i) { return '<label class="as-pill"><input type="radio" name="method" value="' + esc(m) + '"' + (i === 1 ? ' checked' : '') + '><span>' + esc(m) + '</span></label>'; }).join('') + '</div></fieldset>'
      + '<div class="as-2"><p class="as-field"><label for="as-date">Ημερομηνία *</label><input id="as-date" name="date" type="date" min="' + today() + '" value="' + today() + '" required></p>'
      + '<p class="as-field"><label for="as-slot">Ώρα *</label><select id="as-slot" name="slot">' + SLOTS.map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select></p></div>'
      + '<h2>Τα στοιχεία σας</h2>'
      + '<div class="as-2"><p class="as-field"><label for="as-name">Ονοματεπώνυμο *</label><input id="as-name" name="name" autocomplete="name" required></p>'
      + '<p class="as-field"><label for="as-phone">Τηλέφωνο *</label><input id="as-phone" name="phone" type="tel" autocomplete="tel" required></p></div>'
      + '<div class="as-recipient"><h2>Παραλήπτης</h2>'
      + '<div class="as-2"><p class="as-field"><label for="as-rname">Ονοματεπώνυμο παραλήπτη *</label><input id="as-rname" name="rname"></p>'
      + '<p class="as-field"><label for="as-rphone">Τηλέφωνο παραλήπτη *</label><input id="as-rphone" name="rphone" type="tel"></p></div>'
      + '<p class="as-field"><label for="as-addr">Διεύθυνση παράδοσης *</label><input id="as-addr" name="addr" placeholder="Οδός, αριθμός, όροφος/διαμέρισμα"></p>'
      + '<p class="as-field"><label for="as-city">Περιοχή / Πόλη *</label><input id="as-city" name="city"></p></div>'
      + '<p class="as-field"><label for="as-card">Μήνυμα για την κάρτα ευχών</label><textarea id="as-card" name="card" rows="3" maxlength="300" placeholder="π.χ. Χρόνια σου πολλά! Με αγάπη, Μαρία"></textarea></p>'
      + '<p class="as-field"><label for="as-notes">Σημειώσεις</label><textarea id="as-notes" name="notes" rows="2" placeholder="π.χ. κουδούνι, όροφος"></textarea></p>'
      + (PAY.api ? '<h2>Πληρωμή</h2><div class="as-payopts">'
        + '<label class="as-payopt"><input type="radio" name="pay" value="card" checked><span><strong>Πληρωμή τώρα με κάρτα</strong>' + cardLogos() + '<small>Στην ασφαλή σελίδα της JCC. Εμείς δεν βλέπουμε ούτε κρατάμε τα στοιχεία της κάρτας.</small></span></label>'
        + '<label class="as-payopt"><input type="radio" name="pay" value="wa"><span><strong>Αποστολή στο WhatsApp</strong><small>Σας απαντάμε για επιβεβαίωση και πληρώνετε όπως συμφωνήσουμε.</small></span></label></div>'
        + '<p class="as-field as-email"><label for="as-email">Email για την απόδειξη (προαιρετικό)</label><input id="as-email" name="email" type="email" autocomplete="email"></p>'
        + '<div class="as-sum"></div>' : '')
      + '<p class="as-terms"><label><input type="checkbox" name="terms" required> Έχω διαβάσει τους <a href="' + ROOT + 'oroi-xrisis/" target="_blank">όρους χρήσης</a>' + (PAY.api ? ' και την <a href="' + ROOT + 'refund_returns/" target="_blank">πολιτική επιστροφών</a>' : '') + '.</label></p>'
      + '<p class="as-note"></p>'
      + '<p class="as-error" role="alert" hidden></p>'
      + '<button type="submit" class="as-wa"></button></form>';
    root.innerHTML = h;

    root.querySelectorAll('.as-qty button, .as-remove').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = store.get(); var i = parseInt(b.getAttribute('data-i'), 10);
        if (b.classList.contains('as-remove')) { c.splice(i, 1); } else { c[i].qty = Math.max(0, c[i].qty + parseInt(b.getAttribute('data-d'), 10)); if (!c[i].qty) { c.splice(i, 1); } }
        store.set(c); refresh(); cartPage(root);
      });
    });
    var form = root.querySelector('.as-form');
    var rec = root.querySelector('.as-recipient');
    function pickup() { return form.method.value === METHODS[3]; }
    function card() { return Boolean(PAY.api && form.pay && form.pay.value === 'card'); }
    function fee() { return (DATA.ship && DATA.ship[form.method.value]) || 0; }
    var btn = form.querySelector('button[type=submit]');
    function toggle() {
      rec.querySelectorAll('#as-addr, #as-city').forEach(function (i) { i.closest('p').hidden = pickup(); });
      var c = card();
      if (form.email) { form.email.closest('p').hidden = !c; }
      var sum = form.querySelector('.as-sum');
      if (sum) {
        sum.hidden = !c;
        sum.innerHTML = '<span>Προϊόντα</span><span>' + money(cartTotal()) + '</span><span>' + esc(form.method.value) + '</span><span>' + money(fee()) + '</span><strong>Σύνολο</strong><strong>' + money(cartTotal() + fee()) + '</strong>';
      }
      form.querySelector('.as-note').textContent = c
        ? 'Πατώντας το κουμπί θα μεταφερθείτε στην ασφαλή σελίδα πληρωμής της JCC.'
        : 'Το κόστος παράδοσης και τον τρόπο πληρωμής θα σας τα επιβεβαιώσουμε στο WhatsApp.';
      btn.className = c ? 'as-paybtn' : 'as-wa';
      btn.innerHTML = c ? lockIcon + 'Πληρωμή με κάρτα · ' + money(cartTotal() + fee()) : waIcon + 'Αποστολή παραγγελίας στο WhatsApp';
    }
    form.addEventListener('change', toggle); toggle();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form, errs = [];
      var v = function (n) { return (f[n].value || '').trim(); };
      if (!v('date') || v('date') < today()) { errs.push('Επιλέξτε σωστή ημερομηνία.'); }
      if (!v('name')) { errs.push('Συμπληρώστε το ονοματεπώνυμό σας.'); }
      if (v('phone').replace(/\D/g, '').length < 8) { errs.push('Συμπληρώστε το τηλέφωνό σας.'); }
      if (!v('rname')) { errs.push('Συμπληρώστε το όνομα του παραλήπτη.'); }
      if (v('rphone').replace(/\D/g, '').length < 8) { errs.push('Συμπληρώστε το τηλέφωνο του παραλήπτη.'); }
      if (!pickup() && (!v('addr') || !v('city'))) { errs.push('Συμπληρώστε τη διεύθυνση και την περιοχή.'); }
      if (!f.terms.checked) { errs.push('Αποδεχτείτε τους όρους χρήσης.'); }
      var box = root.querySelector('.as-error');
      if (errs.length) { box.hidden = false; box.innerHTML = errs.map(esc).join('<br>'); box.scrollIntoView({ block: 'center' }); return; }
      box.hidden = true;
      var d = new Date();
      var ref = 'W' + String(d.getDate()).padStart(2, '0') + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
      var paying = card();
      var L = [];
      store.get().forEach(function (it) { L.push('• ' + it.qty + ' × ' + itemText(it) + ' — ' + money(linePrice(it) * it.qty).replace(' ', ' ')); });
      if (paying) {
        L.push('', f.method.value + ': ' + money(fee()).replace(' ', ' '), '*Σύνολο: ' + money(cartTotal() + fee()).replace(' ', ' ') + '*', '');
      } else {
        L.push('', '*Σύνολο προϊόντων: ' + money(cartTotal()).replace(' ', ' ') + '*', '');
      }
      L.push('*Πελάτης:* ' + v('name') + ', ' + v('phone'));
      L.push('*Τρόπος:* ' + f.method.value);
      L.push('*Ημερομηνία:* ' + greekDate(v('date')));
      L.push('*Ώρα:* ' + v('slot'));
      L.push('*Παραλήπτης:* ' + v('rname') + ' ' + v('rphone'));
      if (!pickup()) { L.push('*Διεύθυνση:* ' + v('addr') + ', ' + v('city')); }
      if (v('card')) { L.push('*Κάρτα ευχών:* ' + v('card')); }
      if (v('notes')) { L.push('*Σημειώσεις:* ' + v('notes')); }
      if (paying) { payByCard(f, L, btn, box); return; }
      L.unshift('*Νέα παραγγελία ' + ref + '* από την ιστοσελίδα', '');
      var link = 'https://wa.me/' + DATA.wa + '?text=' + encodeURIComponent(L.join('\n'));
      store.set([]); refresh();
      root.innerHTML = '<div class="as-done"><h1>Τελευταίο βήμα</h1><p>Η παραγγελία σας ' + ref + ' είναι έτοιμη. Πατήστε το κουμπί, και μετά <strong>«Αποστολή»</strong> στο WhatsApp. Θα σας απαντήσουμε για επιβεβαίωση και πληρωμή.</p>'
        + '<a class="as-wa" href="' + link + '" target="_blank" rel="noopener">' + waIcon + 'Άνοιγμα WhatsApp</a>'
        + '<p class="as-note">Δεν έχετε WhatsApp; Καλέστε μας στο 96 456865.</p></div>';
      window.scrollTo(0, 0);
      window.location.href = link;
    });
  }

  /* Card payment: the Worker prices the cart itself and returns JCC's payment page. */
  function payByCard(f, L, btn, box) {
    btn.disabled = true;
    btn.innerHTML = lockIcon + 'Μεταφορά στη σελίδα πληρωμής…';
    var items = store.get().map(function (it) { return { sku: it.sku, size: it.size || '', opts: it.opts || {}, qty: it.qty }; });
    fetch(PAY.api + '/pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: items, method: f.method.value, email: (f.email.value || '').trim() }) })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r.formUrl) { throw new Error(r.error || 'Η πληρωμή δεν ξεκίνησε.'); }
        try { window.localStorage.setItem(PENDING, JSON.stringify({ o: r.orderNumber, amount: r.amount, lines: L, ts: Date.now() })); } catch (e) {}
        window.location.href = r.formUrl;
      })
      .catch(function (e) {
        btn.disabled = false;
        f.dispatchEvent(new Event('change'));
        box.hidden = false;
        box.innerHTML = esc(e.message || 'Η πληρωμή δεν ξεκίνησε.') + '<br>Δοκιμάστε ξανά ή επιλέξτε «Αποστολή στο WhatsApp».';
      });
  }

  /* Back from JCC: ask the Worker whether the order was really paid. */
  function payReturn(root, o) {
    root.innerHTML = '<div class="as-done as-wait"><h1>Ελέγχουμε την πληρωμή…</h1><p>Ένα λεπτό, παρακαλώ.</p></div>';
    var pend = null;
    try { pend = JSON.parse(window.localStorage.getItem(PENDING) || 'null'); } catch (e) {}
    var mine = Boolean(pend && pend.o === o);
    function waLink(extra) {
      var L = (mine ? pend.lines.slice() : []);
      L.unshift('*Νέα παραγγελία ' + o + '* από την ιστοσελίδα', '');
      L.push('', extra);
      return 'https://wa.me/' + DATA.wa + '?text=' + encodeURIComponent(L.join('\n'));
    }
    fetch(PAY.api + '/status?o=' + encodeURIComponent(o))
      .then(function (r) { return r.json(); })
      .then(function (s) {
        if (s.error) { throw new Error(s.error); }
        if (s.paid) {
          var link = waLink('*✅ ΠΛΗΡΩΜΕΝΗ με κάρτα: ' + money(s.amount / 100).replace(' ', ' ') + '* (JCC ' + o + ')');
          if (mine) { store.set([]); refresh(); try { window.localStorage.removeItem(PENDING); } catch (e) {} }
          root.innerHTML = '<div class="as-done"><h1>Η πληρωμή ολοκληρώθηκε ✔</h1>'
            + '<p>Ευχαριστούμε! Η παραγγελία σας <strong>' + esc(o) + '</strong> πληρώθηκε (' + money(s.amount / 100) + '). Πατήστε το κουμπί και μετά <strong>«Αποστολή»</strong> στο WhatsApp, για να τη λάβουμε αμέσως και να την ετοιμάσουμε.</p>'
            + '<a class="as-wa" href="' + link + '" target="_blank" rel="noopener">' + waIcon + 'Άνοιγμα WhatsApp</a>'
            + '<p class="as-note">Δεν έχετε WhatsApp; Καλέστε μας στο 96 456865 και πείτε μας τον αριθμό παραγγελίας.</p></div>';
          if (mine) { setTimeout(function () { window.location.href = link; }, 900); }
          return;
        }
        root.innerHTML = '<div class="as-done as-fail"><h1>Η πληρωμή δεν ολοκληρώθηκε</h1><p>Η κάρτα σας δεν χρεώθηκε' + (s.message ? ' (' + esc(s.message) + ')' : '') + '. Το καλάθι σας είναι όπως το αφήσατε: δοκιμάστε ξανά ή επιλέξτε «Αποστολή στο WhatsApp».</p></div><div class="as-again"></div>';
        cartPage(root.querySelector('.as-again'));
      })
      .catch(function () {
        root.innerHTML = '<div class="as-done as-fail"><h1>Δεν μπορέσαμε να ελέγξουμε την πληρωμή</h1><p>Αν η κάρτα σας χρεώθηκε, η παραγγελία ισχύει. Στείλτε μας την παραγγελία στο WhatsApp ή καλέστε μας στο 96 456865 με τον αριθμό <strong>' + esc(o) + '</strong>.</p>'
          + '<a class="as-wa" href="' + waLink('*Έλεγχος πληρωμής με κάρτα: JCC ' + o + '*') + '" target="_blank" rel="noopener">' + waIcon + 'Αποστολή στο WhatsApp</a></div>';
      });
  }

  function cardLogos() {
    var b = ROOT + 'wp-content/plugins/woocommerce/assets/images/icons/credit-cards/';
    return '<span class="antho-cards"><img src="' + b + 'visa.svg" alt="Visa" width="40" height="26"><img src="' + b + 'mastercard.svg" alt="Mastercard" width="40" height="26"></span>';
  }
  var lockIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9z"/></svg>';

  var waIcon = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 3.2A12.7 12.7 0 0 0 5.1 22.4L3.3 28.8l6.6-1.7A12.7 12.7 0 1 0 16 3.2zm0 23.2c-2 0-3.9-.5-5.6-1.5l-.4-.2-3.9 1 1-3.8-.3-.4A10.5 10.5 0 1 1 16 26.4zm5.8-7.9c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-1 1.2-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.7l.5-.6c.2-.2.2-.3.3-.6.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8s1.2 3.3 1.4 3.5c.2.2 2.4 3.6 5.8 5.1 2.8 1.1 3.4.9 4 .8.6-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4z"/></svg>';


  /* Seasonal order of the shop sections (same rules as the WordPress theme). */
  var SEASONS = ['xristougenna', 'gia-tin-agapi', 'mera-gynaikas', 'pasxa', 'giorti-miteras', 'giorti-patera', 'apofoitisi', 'halloween'];
  function easter(y) {
    var a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
    var m = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
    return new Date(y, m - 1, day + 13, 12);
  }
  function nthSunday(y, m, n) { var f = new Date(y, m - 1, 1, 12); return new Date(y, m - 1, 1 + ((7 - f.getDay()) % 7) + 7 * (n - 1), 12); }
  function seasonDate(slug, y) {
    switch (slug) {
      case 'xristougenna': return new Date(y, 11, 25, 12);
      case 'gia-tin-agapi': return new Date(y, 1, 14, 12);
      case 'mera-gynaikas': return new Date(y, 2, 8, 12);
      case 'pasxa': return easter(y);
      case 'giorti-miteras': return nthSunday(y, 5, 2);
      case 'giorti-patera': return nthSunday(y, 6, 3);
      case 'apofoitisi': return new Date(y, 5, 25, 12);
      case 'halloween': return new Date(y, 9, 31, 12);
    }
    return null;
  }
  function seasonDays(slug) {
    var t = new Date(); t = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12);
    for (var y = t.getFullYear(); y <= t.getFullYear() + 1; y++) {
      var d = seasonDate(slug, y);
      if (!d) { return null; }
      var days = Math.round((d - t) / 864e5);
      if (days >= 0) { return days; }
    }
    return null;
  }
  function seasonRank(slug, i) {
    if (slug === 'prosfores') { return -2; }
    if (slug === 'best-sellers') { return -1; }
    var days = seasonDays(slug);
    if (days !== null) { return days <= 60 ? days : 100000 + days; }
    var lead = ['louloudia', 'dora'].indexOf(slug);
    return lead >= 0 ? 1000 + lead : 2000 + i;
  }
  function seasonOrder() {
    var wrap = document.querySelector('.am-sections');
    if (!wrap) { return; }
    var secs = Array.prototype.slice.call(wrap.querySelectorAll(':scope > section.am-sec'));
    var rank = {};
    secs.forEach(function (s, i) { rank[s.id.slice(2)] = seasonRank(s.id.slice(2), i); });
    var tail = wrap.querySelector('#am-none');
    secs.sort(function (a, b) { return rank[a.id.slice(2)] - rank[b.id.slice(2)]; }).forEach(function (s) { wrap.insertBefore(s, tail); });
    var nav = document.querySelector('.am-nav');
    if (nav) {
      Array.prototype.slice.call(nav.querySelectorAll('a[data-s]'))
        .sort(function (a, b) { return (rank[a.getAttribute('data-s')] || 0) - (rank[b.getAttribute('data-s')] || 0); })
        .forEach(function (a) { nav.appendChild(a); });
    }
    // Main menu: the occasion link points at the nearest occasion.
    var next = SEASONS.filter(function (s) { return document.getElementById('s-' + s) || (DATA && DATA.sec && DATA.sec[s]); })
      .map(function (s) { return [s, seasonDays(s)]; }).sort(function (a, b) { return a[1] - b[1]; })[0];
    if (next && DATA && DATA.sec) {
      document.querySelectorAll('.antho-menu a').forEach(function (a) {
        var m = (a.getAttribute('href') || '').match(/#s-([a-z-]+)$/);
        if (m && SEASONS.indexOf(m[1]) >= 0 && m[1] !== next[0]) {
          a.setAttribute('href', a.getAttribute('href').replace(m[1], next[0]));
          a.textContent = DATA.sec[next[0]];
        }
      });
    }
  }

  memory = (function () { try { return JSON.parse(window.localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } })();
  var payCfg = fetch(ROOT + 'static/pay.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  Promise.all([fetch(ROOT + 'static/products.json').then(function (r) { return r.json(); }), payCfg]).then(function (res) {
    DATA = res[0];
    PAY.api = String((res[1] && res[1].api) || '').replace(/\/+$/, '');
    if (PAY.api) { document.documentElement.classList.add('pay-on'); }
    seasonOrder();
    refresh();
    document.querySelectorAll('.as-buy[data-sku]').forEach(buyBox);
    var c = document.getElementById('as-cart');
    var o = new URLSearchParams(window.location.search).get('jcc');
    if (c && o && PAY.api) { payReturn(c, o); } else if (c) { cartPage(c); }
  });
})();

/* Design polish: trust strip under the hero */
(function () {
  var hero = document.querySelector('.antho-hero');
  if (hero && !document.querySelector('.antho-trust')) {
    var t = document.createElement('section');
    t.className = 'antho-trust';
    t.innerHTML = '<div><span class="i"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.5c1.7 0 3 1.5 3 3.3 0 .6-.2 1.2-.4 1.7.5-.3 1.1-.4 1.7-.4 1.8 0 3.2 1.4 3.2 3.1 0 1.2-.6 2.2-1.6 2.7 1 .5 1.6 1.6 1.6 2.8 0 1.7-1.4 3.1-3.2 3.1-.6 0-1.2-.2-1.7-.5.3.5.4 1.1.4 1.7 0 1.8-1.3 3.3-3 3.3s-3-1.5-3-3.3c0-.6.1-1.2.4-1.7-.5.3-1.1.5-1.7.5C4.7 18.8 3.3 17.4 3.3 15.7c0-1.2.6-2.3 1.6-2.8-1-.5-1.6-1.5-1.6-2.7 0-1.7 1.4-3.1 3.2-3.1.6 0 1.2.1 1.7.4-.3-.5-.4-1.1-.4-1.7 0-1.8 1.3-3.3 3-3.3zm0 7.3a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z"/></svg></span><span><b>Φρέσκα λουλούδια</b>Διαλεγμένα κάθε μέρα</span></div>'
      + '<div><span class="i"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 5h11v9h1.5V8H19l2.5 3.5V16H20a2.5 2.5 0 0 1-5 0H9.5a2.5 2.5 0 0 1-5 0H3V5zm4 9.8a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zm10.5 0a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM16 9.5V12h3.6L18 9.5h-2z"/></svg></span><span><b>Παράδοση σε όλη την Κύπρο</b>Ή παραλαβή από το κατάστημα</span></div>'
      + '<div><span class="i"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm-1 3h2v5.2l3.6 2.1-1 1.7L11 13.4V7z"/></svg></span><span><b>08:30 – 02:00</b>Κάθε μέρα, κατόπιν τηλεφώνου</span></div>';
    hero.insertAdjacentElement('afterend', t);
  }
})();

/* v5: announcement bar */
(function () {
  if (document.querySelector('.v-announce')) { return; }
  var b = document.createElement('div');
  b.className = 'v-announce';
  b.innerHTML = '<span>Παράδοση σε όλη την Κύπρο</span><span>Ανοιχτά κάθε μέρα 08:30 – 02:00</span><span>Παραγγελίες και στο WhatsApp 96 456865</span>';
  document.body.insertBefore(b, document.body.firstChild);
})();

/* v6.2: header shrinks on scroll; phone menu drawer */
(function () {
  var b = document.body, hdr = document.querySelector('.site-header');
  if (!hdr) { return; }
  var on = false;
  function sc() { var s = window.scrollY > 30; if (s !== on) { on = s; b.classList.toggle('v-scrolled', s); } }
  window.addEventListener('scroll', sc, { passive: true }); sc();
  var row = hdr.querySelector('.antho-hrow'), nav = hdr.querySelector('.antho-menu');
  if (!row || !nav || document.querySelector('.v-drawer')) { return; }
  var btn = document.createElement('button');
  btn.className = 'v-menubtn'; btn.type = 'button';
  btn.setAttribute('aria-label', 'Μενού'); btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<span></span>';
  row.insertBefore(btn, row.firstChild);
  var logo = hdr.querySelector('.antho-logo img'), phone = hdr.querySelector('.antho-hphone'), soc = hdr.querySelector('.antho-soc');
  var here = location.pathname.replace(/index\.html$/, '');
  var links = Array.prototype.map.call(nav.querySelectorAll('a'), function (a) {
    var u = new URL(a.href, location.href);
    var cur = (u.pathname === here && !u.hash) ? ' aria-current="page"' : '';
    return '<a href="' + a.getAttribute('href') + '"' + cur + '>' + a.textContent.trim() + '</a>';
  }).join('');
  var scrim = document.createElement('div'); scrim.className = 'v-scrim';
  var d = document.createElement('aside'); d.className = 'v-drawer';
  d.setAttribute('aria-label', 'Μενού'); d.setAttribute('aria-hidden', 'true');
  d.innerHTML = '<div class="v-dtop">' + (logo ? '<img src="' + logo.getAttribute('src') + '" alt="Ανθοεπιλογές">' : '') + '<button class="v-close" type="button" aria-label="Κλείσιμο">×</button></div>'
    + '<nav>' + links + '</nav>'
    + '<div class="v-dinfo"><b>08:30 – 02:00</b> κάθε μέρα, κατόπιν τηλεφώνου<br>Αγίου Μηνά 15, Γέρι, Λευκωσία'
    + '<div class="v-dbtns"><a class="v-call" href="' + (phone ? phone.getAttribute('href') : 'tel:+35796456865') + '">Κλήση</a><a class="v-wa" href="https://wa.me/35796456865" target="_blank" rel="noopener">WhatsApp</a></div>'
    + (soc ? '<div class="v-dsoc">' + soc.innerHTML + '</div>' : '') + '</div>';
  b.appendChild(scrim); b.appendChild(d);
  function open(x) { b.classList.toggle('v-open', x); btn.setAttribute('aria-expanded', x); d.setAttribute('aria-hidden', !x); if (x) { d.querySelector('.v-close').focus(); } }
  btn.addEventListener('click', function () { open(true); });
  scrim.addEventListener('click', function () { open(false); });
  d.querySelector('.v-close').addEventListener('click', function () { open(false); btn.focus(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && b.classList.contains('v-open')) { open(false); btn.focus(); } });
})();

/* v7: motion: rotating showcase, image zoom/fades, scroll reveals, drawer stagger */
(function () {
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;
  var each = function (sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); };

  // 1. Hero showcase: crossfading best sellers (Christmas piece only in season)
  var show = document.querySelector('.v-show');
  if (show) {
    var now = new Date(), mo = now.getMonth(), da = now.getDate();
    var xmas = mo === 10 || mo === 11 || (mo === 0 && da <= 6);
    var all = Array.prototype.slice.call(show.querySelectorAll('.v-slide'));
    var allBars = Array.prototype.slice.call(show.querySelectorAll('.v-bars button'));
    all.forEach(function (s, k) { if (s.getAttribute('data-season') === 'xmas' && !xmas) { s.parentNode.removeChild(s); allBars[k].parentNode.removeChild(allBars[k]); } });
    var slides = Array.prototype.slice.call(show.querySelectorAll('.v-slide'));
    var bars = Array.prototype.slice.call(show.querySelectorAll('.v-bars button'));
    var cur = 0, timer = null, DUR = 4800;
    show.style.setProperty('--dur', DUR + 'ms');
    var go = function (n) {
      cur = (n + slides.length) % slides.length;
      slides.forEach(function (s, k) { var on = k === cur; s.classList.toggle('is-on', on); s.setAttribute('aria-hidden', on ? 'false' : 'true'); s.tabIndex = on ? 0 : -1; });
      bars.forEach(function (b, k) {
        b.classList.toggle('is-done', k < cur); b.setAttribute('aria-selected', k === cur ? 'true' : 'false');
        b.classList.remove('is-on'); if (k === cur) { void b.offsetWidth; b.classList.add('is-on'); }
      });
      var nx = slides[(cur + 1) % slides.length].querySelector('img');
      if (nx && nx.getAttribute('loading') === 'lazy') { nx.setAttribute('loading', 'eager'); }
    };
    var play = function () { clearInterval(timer); if (!reduce && slides.length > 1) { timer = setInterval(function () { go(cur + 1); }, DUR); } };
    bars.forEach(function (b, k) { b.addEventListener('click', function () { go(k); play(); }); });
    show.addEventListener('mouseenter', function () { clearInterval(timer); show.classList.add('paused'); });
    show.addEventListener('mouseleave', function () { show.classList.remove('paused'); go(cur); play(); });
    var sx = null;
    show.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; }, { passive: true });
    show.addEventListener('touchend', function (e) {
      if (sx === null) { return; }
      var dx = e.changedTouches[0].clientX - sx;
      if (Math.abs(dx) > 40) { go(cur + (dx < 0 ? 1 : -1)); play(); }
      sx = null;
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden) { clearInterval(timer); } else { go(cur); play(); } });
    go(0); play();
  }

  // 2. Product photos: zoom inside a frame on hover
  each('ul.products li.product > a:first-child img', function (img) {
    if (img.parentNode.classList.contains('v-zoom')) { return; }
    var w = document.createElement('span'); w.className = 'v-zoom';
    img.parentNode.insertBefore(w, img); w.appendChild(img);
  });

  // 3. Lazy photos fade in instead of popping in
  each('img[loading="lazy"]', function (img) {
    if (img.complete && img.naturalWidth) { return; }
    img.classList.add('v-fade');
    var done = function () { img.classList.add('v-loaded'); };
    img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true });
  });

  // 4. Content glides in as it scrolls into view (only what is below the fold now)
  if (!reduce && 'IntersectionObserver' in window) {
    var sel = '.antho-intro > *, .antho-trust > div, .antho-trio > div, .antho-st, .antho-cat, ul.products li.product, .antho-story > *, .antho-rev > *, .antho-fcols > div, .am-sec > h2, .am-item, .entry-content > *';
    var vh = window.innerHeight;
    var els = Array.prototype.filter.call(document.querySelectorAll(sel), function (el) { return el.getBoundingClientRect().top > vh * 0.9; });
    if (els.length) {
      root.classList.add('v-js');
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('v-in'); io.unobserve(e.target); } });
      }, { rootMargin: '0px 0px -6% 0px' });
      els.forEach(function (el) {
        var idx = el.parentNode ? Array.prototype.indexOf.call(el.parentNode.children, el) : 0;
        el.style.setProperty('--d', (idx % 4) * 90 + 'ms');
        el.classList.add('v-rv'); io.observe(el);
      });
    }
  }

  // 5. Phone menu links slide in one after another
  each('.v-drawer nav a', function (a, i) { a.style.setProperty('--i', i); });
})();
