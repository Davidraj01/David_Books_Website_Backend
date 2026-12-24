// Web Push (works in Chrome, Edge, Firefox, Android; iPhone needs the site added to the Home Screen).
// The VAPID key pair is created automatically the first time and kept in the database, so there is nothing to configure.
const webpush = require('web-push');
const { Settings, PushSub, Order } = require('../models');

let ready = null;
async function init() {
  if (ready) return ready;
  ready = (async () => {
    let s = (await Settings.findOne({ key: 'main' })) || (await Settings.create({ key: 'main' }));
    if (!s.vapidPublic || !s.vapidPrivate) {
      const k = webpush.generateVAPIDKeys();
      s.vapidPublic = k.publicKey;
      s.vapidPrivate = k.privateKey;
      await s.save();
    }
    webpush.setVapidDetails(`mailto:${s.supportEmail || 'admin@example.com'}`, s.vapidPublic, s.vapidPrivate);
    return s.vapidPublic;
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

async function publicKey() {
  return init();
}

async function sendOne(sub, payload, onGone) {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), { TTL: 60 * 60 * 24 });
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) await onGone(sub).catch(() => {});
    else console.warn('push failed:', e.statusCode || e.message);
  }
}

// to every browser where an admin switched notifications on
async function notifyAdmins(payload) {
  try {
    await init();
    const subs = await PushSub.find({ role: 'admin' }).lean();
    await Promise.all(subs.map((s) => sendOne(s, payload, (x) => PushSub.deleteOne({ endpoint: x.endpoint }))));
  } catch (e) { console.warn('notifyAdmins:', e.message); }
}

// to the browser(s) the buyer allowed notifications on while placing this order
async function notifyBuyer(order, payload) {
  try {
    if (!order.pushSubs || !order.pushSubs.length) return;
    await init();
    await Promise.all(order.pushSubs.map((s) => sendOne(s, payload, (x) => Order.updateOne({ _id: order._id }, { $pull: { pushSubs: { endpoint: x.endpoint } } }))));
  } catch (e) { console.warn('notifyBuyer:', e.message); }
}

module.exports = { init, publicKey, notifyAdmins, notifyBuyer };
