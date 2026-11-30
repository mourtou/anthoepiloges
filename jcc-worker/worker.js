/**
 * Ανθοεπιλογές: card payments (JCC) for the GitHub Pages shop.
 *
 * The site can't hold JCC's API password, so this small Cloudflare Worker does the JCC part:
 *   POST /pay     prices the cart from the site's own products.json (never trusts the browser),
 *                 registers the order with JCC (register.do) and returns JCC's payment page.
 *   GET  /status  asks JCC whether an order was paid (getOrderStatusExtended.do).
 *
 * Settings (Cloudflare › Workers › this worker › Settings › Variables and Secrets):
 *   JCC_USER   secret  API login from JCC
 *   JCC_PASS   secret  API password from JCC
 *   JCC_LIVE   text    "0" = JCC test gateway (default), "1" = live (real charges)
 *   SITE       text    https://mourtou.github.io/anthoepiloges/   (the shop's address)
 */

const TEST_API = 'https://gateway-test.jcc.com.cy/payment/rest/';
const LIVE_API = 'https://gateway.jcc.com.cy/payment/rest/';
const EUR = 978;

export default {
  async fetch(request, env) {
    const site = String(env.SITE || 'https://mourtou.github.io/anthoepiloges/').replace(/\/?$/, '/');
    const cors = {
      'Access-Control-Allow-Origin': new URL(site).origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    try {
      if (path === '/pay' && request.method === 'POST') {
        return reply(await pay(await request.json(), env, site), cors);
      }
      if (path === '/status' && request.method === 'GET') {
        return reply(await status(new URL(request.url).searchParams.get('o'), env), cors);
      }
      if (path === '/') {
        return reply({ ok: true, live: env.JCC_LIVE === '1', ready: Boolean(env.JCC_USER && env.JCC_PASS) }, cors);
      }
      return reply({ error: 'Not found' }, cors, 404);
    } catch (e) {
      return reply({ error: e.message || String(e) }, cors, e.status || 400);
    }
  },
};

function reply(data, cors, code = 200) {
  return new Response(JSON.stringify(data), {
    status: code,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function fail(message, code = 400) {
  const e = new Error(message);
  e.status = code;
  return e;
}

async function jcc(method, params, env) {
  if (!env.JCC_USER || !env.JCC_PASS) {
    throw fail('Οι πληρωμές με κάρτα δεν έχουν ενεργοποιηθεί ακόμα.', 503);
  }
  const body = new URLSearchParams({ userName: env.JCC_USER, password: env.JCC_PASS, ...params });
  const res = await fetch((env.JCC_LIVE === '1' ? LIVE_API : TEST_API) + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.errorCode && String(data.errorCode) !== '0')) {
    throw fail('JCC: ' + (data.errorMessage || 'σφάλμα ' + (data.errorCode || res.status)), 502);
  }
  return data;
}

/* Price of one cart line, exactly like the site's cart (antho-static.js linePrice). */
function linePrice(p, it) {
  const sizes = p.s || [];
  let base = null;
  if (it.size) {
    const z = sizes.find((s) => (s[0] || '') === it.size);
    if (!z) throw fail('Άγνωστο μέγεθος: ' + p.n);
    base = z[1];
  } else {
    if (!sizes.length) throw fail('Χωρίς τιμή: ' + p.n);
    base = sizes[0][1];
  }
  for (const [name, values] of p.o || []) {
    const chosen = it.opts && it.opts[name];
    if (chosen === undefined) continue;
    const v = values.find((x) => x[0] === chosen);
    if (!v) throw fail('Άγνωστη επιλογή: ' + p.n);
    base += v[1];
  }
  return base;
}

async function pay(body, env, site) {
  const res = await fetch(site + 'static/products.json', { cf: { cacheTtl: 120 } });
  if (!res.ok) throw fail('Δεν βρέθηκε ο κατάλογος.', 502);
  const data = await res.json();
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length || items.length > 50) throw fail('Το καλάθι είναι άδειο.');

  let cents = 0;
  const lines = [];
  for (const it of items) {
    const p = data.p[it.sku];
    const qty = Number(it.qty);
    if (!p || !Number.isInteger(qty) || qty < 1 || qty > 99) throw fail('Μη έγκυρο προϊόν στο καλάθι.');
    cents += Math.round(linePrice(p, it) * 100) * qty;
    lines.push(qty + 'x ' + p.n + (it.size ? ' ' + it.size : ''));
  }
  const ship = data.ship || {};
  if (!(body.method in ship)) throw fail('Επιλέξτε τρόπο παράδοσης.');
  cents += Math.round(ship[body.method] * 100);
  if (cents < 100) throw fail('Μη έγκυρο ποσό.');

  // Unique order number: AE + time + random (JCC allows up to 32 characters).
  const rnd = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase();
  const orderNumber = ('AE' + Date.now().toString(36).toUpperCase() + rnd).slice(0, 32);
  const back = site + 'cart/?jcc=' + orderNumber;

  const params = {
    orderNumber,
    amount: String(cents),
    currency: String(EUR),
    returnUrl: back,
    failUrl: back + '&fail=1',
    language: 'el',
    description: (body.method + ' | ' + lines.join(', ')).slice(0, 590),
    sessionTimeoutSecs: '1200',
  };
  if (body.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) params.email = String(body.email).slice(0, 100);
  const r = await jcc('register.do', params, env);
  if (!r.formUrl) throw fail('JCC δεν έδωσε σελίδα πληρωμής.', 502);
  return { formUrl: r.formUrl, orderNumber, amount: cents, live: env.JCC_LIVE === '1' };
}

async function status(orderNumber, env) {
  if (!/^AE[0-9A-Z]{6,30}$/.test(orderNumber || '')) throw fail('Μη έγκυρος αριθμός παραγγελίας.');
  const r = await jcc('getOrderStatusExtended.do', { orderNumber, language: 'el' }, env);
  const code = Number(r.orderStatus);
  return {
    orderNumber,
    paid: code === 1 || code === 2, // 1 = authorised (on hold), 2 = paid
    status: code,
    amount: Number(r.amount || 0),
    message: r.actionCodeDescription || '',
  };
}
