# Card payments (JCC) for the Ανθοεπιλογές site

GitHub Pages can't keep JCC's API password secret, so `worker.js` runs on Cloudflare's free plan and does the JCC part:

- `POST /pay`: prices the cart from the site's own `static/products.json` (it ignores any price sent by the browser), adds the delivery fee, registers the order with JCC (`register.do`) and sends the customer to JCC's card page.
- `GET /status`: after the customer comes back, asks JCC whether the order was really paid (`getOrderStatusExtended.do`).

Card details are typed only on JCC's page. Neither the site nor the worker sees them.

The site shows the card option only when `static/pay.json` holds the worker's address. Until then it orders through WhatsApp only, as before.

## Switch it on (about 10 minutes, free)

**Before you start, you need from JCC:** the **test** API login and API password. The client asks JCC to enable e-commerce on her account and gives them the site address.

1. Make a free account at **dash.cloudflare.com**.
2. Go to **Workers & Pages → Create → Create Worker** and name it `antho-jcc`. Press **Deploy**.
3. Press **Edit code**. Delete everything there, paste in the whole of `worker.js`, and press **Deploy**.
4. Go to **Settings → Variables and Secrets** and add:

   | Name | Type | Value |
   |---|---|---|
   | `JCC_USER` | Secret | the API login from JCC |
   | `JCC_PASS` | Secret | the API password from JCC |
   | `JCC_LIVE` | Text | `0` (test) |
   | `SITE` | Text | `https://mourtou.github.io/anthoepiloges/` |

5. Copy the worker's address, e.g. `https://antho-jcc.yourname.workers.dev`. Open it in the browser: it should show `"ready":true`.
6. On GitHub, open the repo and go to `static/pay.json`. Press ✏️ **Edit** and set:
   ```json
   {"api": "https://antho-jcc.yourname.workers.dev"}
   ```
   Commit. After about a minute the site shows **Πληρωμή με κάρτα**, the card logos, and the card text in the terms.
7. **Test:** place an order and pay with JCC's test card. You should land back on «Η πληρωμή ολοκληρώθηκε ✔», and WhatsApp should open with the order marked **ΠΛΗΡΩΜΕΝΗ**.

## Going live

When JCC approves the site, they send **live** API details. In Cloudflare:

1. Replace `JCC_USER` and `JCC_PASS` with the live details.
2. Set `JCC_LIVE` to `1`.
3. Press **Deploy**.

Nothing changes on GitHub.

**To switch card payments off at any time,** set `static/pay.json` back to `{"api": ""}`.

## Good to know

- **How orders reach the shop:** every paid order opens WhatsApp for the customer, with the order and the paid amount. JCC's merchant portal is the record of what was actually paid; look up the order number there (it starts with `AE`). Turn on JCC's email notification for successful payments.
- **Prices and delivery fees** come from `static/products.json`, which is built from the WordPress copy. Change them there and republish the site.
- **Refunds** are done in JCC's merchant portal.
