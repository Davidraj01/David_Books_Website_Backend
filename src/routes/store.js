const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { Book, Order, PaymentMethod } = require('../models');
const { getSettings } = require('./public');
const rzp = require('../services/razorpay');
const push = require('../services/push');
const ebook = require('../services/ebook');
const { mailOrderPlaced, markPaid, publicView, findForBuyer, code, money } = require('../services/orders');

const clean = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

const shippingFor = (s, subtotal) => (s.freeShippingAbove > 0 && subtotal >= s.freeShippingAbove ? 0 : s.shippingFee || 0);

// everything the checkout needs: money settings and the payment methods that are switched on
router.get('/store/config', async (_req, res) => {
  const s = await getSettings();
  const methods = await PaymentMethod.find({ enabled: true }).sort({ order: 1, createdAt: 1 }).lean();
  const view = (m) => ({ _id: m._id, name: m.name, type: m.type, forEbook: m.forEbook, forPaperback: m.forPaperback });
  res.json({
    open: s.storeOpen, paperbackOpen: !!s.paperbackOpen, currency: s.currency, symbol: s.currencySymbol, shippingFee: s.shippingFee, freeShippingAbove: s.freeShippingAbove,
    supportPhone: s.supportPhone, supportEmail: s.supportEmail,
    ebookMethods: methods.filter((m) => m.forEbook && m.type !== 'cod').map(view),
    paperbackMethods: methods.filter((m) => m.forPaperback).map(view),
  });
});

const orderLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many orders from this connection, please try again later' } });

router.post('/orders', orderLimiter, async (req, res) => {
  const b = req.body || {};
  const s = await getSettings();
  if (!s.storeOpen) return res.status(400).json({ message: 'The store is closed for the moment. Please try again later.' });
  const type = b.type === 'paperback' ? 'paperback' : 'ebook';
  if (type === 'paperback' && !s.paperbackOpen) return res.status(400).json({ message: 'Paperbacks are coming soon. Ordering is not open yet.' });
  const book = await Book.findOne({ _id: /^[a-f0-9]{24}$/.test(String(b.bookId)) ? b.bookId : null, published: true });
  if (!book) return res.status(404).json({ message: 'Book not found' });
  const unitPrice = type === 'ebook' ? book.ebookPrice : book.paperbackPrice;
  if (!unitPrice || unitPrice <= 0) return res.status(400).json({ message: `The ${type === 'ebook' ? 'e-book' : 'paperback'} of this book is not for sale on this website.` });
  if (type === 'ebook' && !book.ebookFileId) return res.status(400).json({ message: 'The e-book file is not ready yet.' });

  const customer = { name: clean(b.customer?.name, 120), email: clean(b.customer?.email, 200).toLowerCase(), phone: clean(b.customer?.phone, 20) };
  if (!customer.name) return res.status(400).json({ message: 'Please enter your name' });
  if (!emailOk(customer.email)) return res.status(400).json({ message: 'Please enter a valid email address' });
  if (!/^[+\d][\d\s-]{6,18}$/.test(customer.phone)) return res.status(400).json({ message: 'Please enter a valid phone number' });

  let address;
  if (type === 'paperback') {
    const a = b.address || {};
    address = { line1: clean(a.line1, 200), line2: clean(a.line2, 200), landmark: clean(a.landmark, 120), city: clean(a.city, 80), state: clean(a.state, 80), pincode: clean(a.pincode, 12), country: clean(a.country, 60) || 'India' };
    if (!address.line1 || !address.city || !address.state || !address.pincode) return res.status(400).json({ message: 'Please fill in your full delivery address (address, city, state and pincode)' });
  }

  const method = await PaymentMethod.findOne({ _id: /^[a-f0-9]{24}$/.test(String(b.methodId)) ? b.methodId : null, enabled: true });
  if (!method || (type === 'ebook' ? !method.forEbook || method.type === 'cod' : !method.forPaperback)) return res.status(400).json({ message: 'Please choose a payment method' });

  const quantity = type === 'paperback' ? Math.min(20, Math.max(1, parseInt(b.quantity, 10) || 1)) : 1;
  const subtotal = unitPrice * quantity;
  const shipping = type === 'paperback' ? shippingFor(s, subtotal) : 0;
  const total = Math.round((subtotal + shipping) * 100) / 100;

  const order = new Order({
    type, book: book._id, bookTitle: book.title, bookSlug: book.slug, bookCover: book.cover,
    quantity, unitPrice, shipping, total, currency: s.currency, customer, address,
    method: method._id, methodName: method.name, methodType: method.type,
    paymentStatus: method.type === 'cod' ? 'cod_pending' : 'pending',
    status: 'new',
  });

  let razorpay;
  if (method.type === 'razorpay') {
    if (!method.keyId || !method.keySecret) return res.status(400).json({ message: 'Online payment is not set up yet. Please choose another method.' });
    try {
      const r = await rzp.createOrder(method, { amount: total, currency: s.currency, receipt: `DIP-${Date.now()}`, notes: { book: book.title, type } });
      order.rzpOrderId = r.id;
      razorpay = { keyId: method.keyId, orderId: r.id, amount: r.amount, currency: r.currency };
    } catch (e) { return res.status(502).json({ message: e.message }); }
  }
  await order.save();

  mailOrderPlaced(order, method.name);
  if (s.adminEmail || s.supportEmail) require('../services/mailer').send({ to: s.adminEmail || s.supportEmail, subject: `New ${type === 'ebook' ? 'e-book' : 'paperback'} order ${code(order)}`, text: `${customer.name} (${customer.email}, ${customer.phone}) ordered ${book.title} for ${money(order)} via ${method.name}. Open the admin panel to review.` });
  push.notifyAdmins({
    title: `New ${type === 'ebook' ? 'e-book' : 'paperback'} order ${code(order)}`,
    body: `${customer.name} · ${book.title} · ${money(order)} · ${method.name}`,
    url: '/admin/orders', tag: `order-${order._id}`,
  });
  res.status(201).json({ order: publicView(order, method), razorpay });
});

router.get('/orders/:id', async (req, res) => {
  const o = await findForBuyer(req.params.id, req.query.key);
  if (!o) return res.status(404).json({ message: 'Order not found' });
  res.json(publicView(o, await PaymentMethod.findById(o.method).lean()));
});

// called by the browser right after Razorpay checkout succeeds
router.post('/orders/:id/verify', async (req, res) => {
  const o = await findForBuyer(req.params.id, req.body.key);
  if (!o) return res.status(404).json({ message: 'Order not found' });
  const m = await PaymentMethod.findById(o.method);
  if (!m || m.type !== 'razorpay' || !o.rzpOrderId) return res.status(400).json({ message: 'Not an online payment' });
  const { paymentId, signature } = req.body;
  if (!rzp.verifyPayment(m.keySecret, o.rzpOrderId, paymentId, signature)) return res.status(400).json({ message: 'Payment could not be verified. If money was deducted, it will be confirmed automatically or contact us with your order number.' });
  await markPaid(o, { rzpPaymentId: paymentId, ref: paymentId });
  res.json(publicView(o, m));
});

// manual methods (UPI / bank transfer): buyer sends the transaction reference, admin approves
router.post('/orders/:id/proof', async (req, res) => {
  const o = await findForBuyer(req.params.id, req.body.key);
  if (!o) return res.status(404).json({ message: 'Order not found' });
  if (o.methodType !== 'manual' || o.paymentStatus === 'paid') return res.status(400).json({ message: 'Nothing to confirm for this order' });
  const ref = clean(req.body.reference, 120);
  if (ref.length < 4) return res.status(400).json({ message: 'Please enter the transaction / UTR number from your payment app' });
  o.paymentRef = ref;
  o.paymentStatus = 'awaiting_verification';
  await o.save();
  const s = await getSettings();
  const to = s.adminEmail || s.supportEmail;
  if (to) require('../services/mailer').send({ to, subject: `Payment waiting for approval ${code(o)} – ${money(o)}`, text: `${o.customer.name} (${o.customer.email}, ${o.customer.phone}) says they paid ${money(o)} for “${o.bookTitle}” (${o.type}) via ${o.methodName}.\n\nPayment number (UTR) they entered: ${ref}\n\nCheck it in your UPI app, then approve it here: ${require('../config').siteUrl}/admin/orders` });
  push.notifyAdmins({ title: `Verify payment ${code(o)}`, body: `${o.customer.name} says they paid ${money(o)}. Ref: ${ref}`, url: '/admin/orders', tag: `order-${o._id}` });
  res.json(publicView(o, await PaymentMethod.findById(o.method).lean()));
});

// buyer wants status updates on this phone / laptop
router.post('/orders/:id/push', async (req, res) => {
  const o = await findForBuyer(req.params.id, req.body.key);
  const sub = req.body.subscription;
  if (!o || !sub?.endpoint || !sub?.keys) return res.status(400).json({ message: 'Invalid request' });
  if (!o.pushSubs.some((x) => x.endpoint === sub.endpoint)) { o.pushSubs.push({ endpoint: sub.endpoint, keys: sub.keys }); await o.save(); }
  res.json({ ok: true });
});

const lookupLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many attempts, please try again in a few minutes' } });
router.post('/orders-lookup', lookupLimiter, async (req, res) => {
  const o = await Order.findOne({ number: parseInt(String(req.body.number).replace(/\D/g, ''), 10) || -1, 'customer.email': clean(req.body.email, 200).toLowerCase() });
  if (!o) return res.status(404).json({ message: 'We could not find an order with that number and email' });
  res.json({ id: o._id, key: o.publicKey });
});

router.get('/push/key', async (_req, res) => res.json({ key: await push.publicKey() }));

// Razorpay calls this by itself (safety net if the buyer closes the page right after paying)
router.post('/webhooks/razorpay', async (req, res) => {
  const sig = req.headers['x-razorpay-signature'];
  const methods = await PaymentMethod.find({ type: 'razorpay', webhookSecret: { $ne: '' } });
  if (!req.rawBody || !methods.some((m) => rzp.verifyWebhook(m.webhookSecret, req.rawBody, sig))) return res.status(400).end();
  const ent = req.body?.payload?.payment?.entity;
  if (['payment.captured', 'order.paid'].includes(req.body.event) && ent?.order_id) {
    const o = await Order.findOne({ rzpOrderId: ent.order_id });
    if (o) await markPaid(o, { rzpPaymentId: ent.id, ref: ent.id });
  }
  res.json({ ok: true });
});

// ---------- e-book reader ----------
const readLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many attempts, please try again later' } });

router.post('/read/session', readLimiter, async (req, res) => {
  const token = clean(req.body.token, 80);
  const device = clean(req.body.device, 80);
  const o = token && device.length >= 8 ? await Order.findOne({ accessToken: token, type: 'ebook' }) : null;
  if (!o || o.paymentStatus !== 'paid') return res.status(403).json({ message: 'This reading link is not active. If you just paid, wait for the payment to be approved.' });
  const book = await Book.findById(o.book).lean();
  if (!book?.ebookFileId) return res.status(404).json({ message: 'This e-book is not available right now' });
  const s = await getSettings();
  if (!o.devices.includes(device)) {
    if (o.devices.length >= s.maxReaderDevices) return res.status(403).json({ message: `This e-book is already open on ${s.maxReaderDevices} devices. It is for your own personal reading only. Contact us if you changed your phone.` });
    o.devices.push(device);
    await o.save();
  }
  const session = jwt.sign({ oid: String(o._id), dev: device, p: 'read' }, config.jwtSecret, { expiresIn: '3h' });
  res.json({ session, title: book.title, pages: book.ebookPages, cover: book.cover, email: o.customer.email, number: o.number, orderId: o._id, key: o.publicKey });
});

router.get('/read/page/:n', async (req, res) => {
  let p;
  try { p = jwt.verify(String(req.query.s || ''), config.jwtSecret); } catch { return res.status(401).json({ message: 'Session expired. Reload the page.' }); }
  if (p.p !== 'read') return res.status(401).end();
  const o = await Order.findById(p.oid).lean();
  if (!o || o.paymentStatus !== 'paid' || !o.devices.includes(p.dev)) return res.status(403).json({ message: 'Access removed' });
  const book = await Book.findById(o.book).lean();
  const img = book?.ebookFileId ? await ebook.renderPage(book.ebookFileId, parseInt(req.params.n, 10), '') : null;
  if (!img) return res.status(404).json({ message: 'Page not found' });
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline; filename="page.jpg"', 'X-Robots-Tag': 'noindex' });
  res.send(img);
});

module.exports = router;
