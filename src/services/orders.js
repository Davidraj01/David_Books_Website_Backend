const { Order } = require('../models');
const push = require('./push');

const money = (o) => `${o.currency === 'INR' ? '₹' : o.currency + ' '}${o.total}`;
const code = (o) => `#${o.number}`;

const mailer = require('./mailer');
const orderUrl = (o) => `${require('../config').siteUrl}/order/${o._id}?key=${o.publicKey}`;
// email to the buyer; failures are logged and never block the order
function mailBuyer(order, subject, title, html, button) {
  return mailer.send({ to: order.customer.email, subject, text: `${title}\n\n${orderUrl(order)}`, html: mailer.layout(title, html, { button, url: orderUrl(order) }) });
}
function mailOrderPlaced(order, methodName) {
  const e = mailer.esc;
  const manual = order.methodType === 'manual';
  return mailBuyer(order, `We received your order ${code(order)}`, 'Thank you for your order',
    `<p>Hello ${e(order.customer.name)},</p><p>We have your order for <b>${e(order.bookTitle)}</b> (${order.type === 'ebook' ? 'e-book' : 'paperback'}), total <b>${e(money(order))}</b>. Payment method: ${e(methodName || order.methodName)}.</p>${manual ? '<p>Your payment will be confirmed by us after we check it. You will get another email as soon as it is approved.</p>' : ''}<p>Order number: <b>${e(code(order))}</b></p>`, 'View your order');
}

async function markPaid(order, { ref, rzpPaymentId } = {}) {
  if (order.paymentStatus === 'paid') return order;
  order.paymentStatus = 'paid';
  order.paidAt = new Date();
  if (ref) order.paymentRef = ref;
  if (rzpPaymentId) order.rzpPaymentId = rzpPaymentId;
  if (order.type === 'paperback' && order.status === 'new') order.status = 'processing';
  await order.save();
  mailBuyer(order, `Payment confirmed ${code(order)}`, 'Payment confirmed',
    order.type === 'ebook' ? `<p>Thank you! Your payment for <b>${mailer.esc(order.bookTitle)}</b> is confirmed. You can read it now on the website.</p><p>You can read it on a limited number of devices. Sign in any time with this email address to find all your books.</p>` : `<p>Thank you! Your payment for <b>${mailer.esc(order.bookTitle)}</b> is confirmed and we are packing your book for dispatch.</p>`,
    order.type === 'ebook' ? 'Read your e-book' : 'View your order');
  push.notifyAdmins({ title: `Payment received ${code(order)}`, body: `${order.customer.name} paid ${money(order)} for “${order.bookTitle}” (${order.type})`, url: `/admin/orders`, tag: `order-${order._id}` });
  push.notifyBuyer(order, {
    title: 'Payment received. Thank you!',
    body: order.type === 'ebook' ? `“${order.bookTitle}” is ready to read in your browser.` : `We are packing “${order.bookTitle}” for dispatch.`,
    url: `/order/${order._id}?key=${order.publicKey}`,
    tag: `order-${order._id}`,
  });
  return order;
}

// buyer-facing push when the admin moves an order along
function notifyStatus(order, what) {
  const lines = {
    shipped: { title: 'Your book is on its way', body: `“${order.bookTitle}” was shipped${order.courier ? ` via ${order.courier}` : ''}${order.trackingNo ? ` (tracking ${order.trackingNo})` : ''}.` },
    delivered: { title: 'Delivered', body: `“${order.bookTitle}” has been delivered. Enjoy reading!` },
    cancelled: { title: `Order ${code(order)} cancelled`, body: 'Please contact us if you have any questions.' },
    paid: { title: 'Payment confirmed', body: order.type === 'ebook' ? `“${order.bookTitle}” is ready to read.` : `Payment for ${code(order)} is confirmed.` },
    processing: { title: 'Order confirmed', body: `We are getting “${order.bookTitle}” ready.` },
  };
  const l = lines[what];
  if (l) mailBuyer(order, l.title, l.title, `<p>${mailer.esc(l.body)}</p>`, order.type === 'ebook' && what === 'paid' ? 'Read your e-book' : 'View your order');
  if (l) push.notifyBuyer(order, { ...l, url: `/order/${order._id}?key=${order.publicKey}`, tag: `order-${order._id}` });
}

// what the buyer is allowed to see about an order (never the access token before payment)
function publicView(order, method) {
  const o = order.toObject ? order.toObject() : order;
  return {
    _id: o._id, key: o.publicKey, number: o.number, type: o.type, bookTitle: o.bookTitle, bookSlug: o.bookSlug, bookCover: o.bookCover,
    quantity: o.quantity, unitPrice: o.unitPrice, shipping: o.shipping, total: o.total, currency: o.currency,
    customer: o.customer, address: o.type === 'paperback' ? o.address : undefined,
    methodName: o.methodName, methodType: o.methodType,
    paymentStatus: o.paymentStatus, paymentRef: o.paymentRef, status: o.status,
    courier: o.courier, trackingNo: o.trackingNo, trackingUrl: o.trackingUrl, createdAt: o.createdAt,
    readToken: o.type === 'ebook' && o.paymentStatus === 'paid' ? o.accessToken : undefined,
    payInstructions: method && o.methodType === 'manual' && o.paymentStatus !== 'paid' ? { text: method.instructions, qrImage: method.qrImage, upiId: method.upiId || undefined, upiName: method.upiName || undefined } : undefined,
  };
}

async function findForBuyer(id, key) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !key) return null;
  const o = await Order.findById(id);
  return o && o.publicKey === String(key) ? o : null;
}

module.exports = { mailOrderPlaced, markPaid, notifyStatus, publicView, findForBuyer, money, code };
