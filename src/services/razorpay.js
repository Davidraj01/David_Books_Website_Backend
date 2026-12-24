const crypto = require('crypto');

const auth = (m) => `Basic ${Buffer.from(`${m.keyId}:${m.keySecret}`).toString('base64')}`;

// amount is in the main currency unit (rupees); Razorpay wants the smallest unit (paise)
async function createOrder(method, { amount, currency, receipt, notes }) {
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: auth(method), 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: Math.round(amount * 100), currency, receipt: String(receipt).slice(0, 40), notes }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.description || 'Razorpay rejected the request. Check the Key ID and Key Secret in Admin → Payments.');
  return data;
}

const timingSafe = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const verifyPayment = (secret, rzpOrderId, paymentId, signature) =>
  timingSafe(crypto.createHmac('sha256', secret).update(`${rzpOrderId}|${paymentId}`).digest('hex'), signature || '');
const verifyWebhook = (secret, rawBody, signature) =>
  timingSafe(crypto.createHmac('sha256', secret).update(rawBody).digest('hex'), signature || '');

module.exports = { createOrder, verifyPayment, verifyWebhook };
