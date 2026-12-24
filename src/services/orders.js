const { Order } = require('../models');
const push = require('./push');

const money = (o) => `${o.currency === 'INR' ? '₹' : o.currency + ' '}${o.total}`;
const code = (o) => `#${o.number}`;

async function markPaid(order, { ref, rzpPaymentId } = {}) {
  if (order.paymentStatus === 'paid') return order;
  order.paymentStatus = 'paid';
  order.paidAt = new Date();
  if (ref) order.paymentRef = ref;
  if (rzpPaymentId) order.rzpPaymentId = rzpPaymentId;
  if (order.type === 'paperback' && order.status === 'new') order.status = 'processing';
  await order.save();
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
    payInstructions: method && o.methodType === 'manual' && o.paymentStatus !== 'paid' ? { text: method.instructions, qrImage: method.qrImage } : undefined,
  };
}

async function findForBuyer(id, key) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !key) return null;
  const o = await Order.findById(id);
  return o && o.publicKey === String(key) ? o : null;
}

module.exports = { markPaid, notifyStatus, publicView, findForBuyer, money, code };
