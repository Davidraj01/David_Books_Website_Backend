// Buyer accounts: sign in with an email and a 6-digit code sent by email. No password to remember.
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { Customer, LoginCode, Order } = require('../models');
const mailer = require('../services/mailer');

const emailOf = (v) => String(v || '').trim().toLowerCase().slice(0, 200);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const hash = (email, code) => crypto.createHash('sha256').update(`${email}:${code}:${config.jwtSecret}`).digest('hex');
const lim = (max, msg) => rateLimit({ windowMs: 15 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false, message: { message: msg } });

router.post('/account/request-code', lim(8, 'Too many requests. Please try again in a few minutes.'), async (req, res) => {
  const email = emailOf(req.body.email);
  if (!emailOk(email)) return res.status(400).json({ message: 'Please enter a valid email address' });
  if (!(await mailer.isSetUp())) return res.status(503).json({ message: 'Login by email is not available yet. Please use "Find an order" below.' });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await LoginCode.deleteMany({ email });
  await LoginCode.create({ email, codeHash: hash(email, code), expiresAt: new Date(Date.now() + 10 * 60 * 1000) });
  const sent = await mailer.send({
    to: email, subject: `Your login code: ${code}`,
    text: `Your login code is ${code}. It works for 10 minutes. If you did not ask for it, you can ignore this email.`,
    html: mailer.layout('Your login code', `<p>Use this code to sign in:</p><p style="font-size:32px;letter-spacing:8px;font-weight:bold;margin:8px 0">${code}</p><p style="color:#55698a">It works for 10 minutes. If you did not ask for it, you can ignore this email.</p>`),
  });
  if (!sent) return res.status(502).json({ message: 'We could not send the email right now. Please try again later.' });
  res.json({ ok: true });
});

router.post('/account/verify', lim(20, 'Too many attempts. Please try again in a few minutes.'), async (req, res) => {
  const email = emailOf(req.body.email);
  const code = String(req.body.code || '').replace(/\D/g, '');
  const rec = await LoginCode.findOne({ email });
  if (!rec || rec.expiresAt < new Date()) return res.status(400).json({ message: 'That code has expired. Please ask for a new one.' });
  if (rec.tries >= 5) { await rec.deleteOne(); return res.status(400).json({ message: 'Too many wrong codes. Please ask for a new one.' }); }
  if (rec.codeHash !== hash(email, code)) { rec.tries += 1; await rec.save(); return res.status(400).json({ message: 'That code is not right' }); }
  await rec.deleteOne();
  const c = await Customer.findOneAndUpdate({ email }, { email, lastLogin: new Date() }, { upsert: true, new: true });
  res.json({ token: jwt.sign({ cid: String(c._id), email, p: 'customer' }, config.jwtSecret, { expiresIn: '60d' }), email });
});

const needLogin = (req, res, next) => {
  try {
    const p = jwt.verify(String(req.headers.authorization || '').replace(/^Bearer /, ''), config.jwtSecret);
    if (p.p !== 'customer') throw new Error('x');
    req.customer = p; next();
  } catch { res.status(401).json({ message: 'Please sign in again' }); }
};

// every order made with the account's email, newest first
router.get('/account/orders', needLogin, async (req, res) => {
  const list = await Order.find({ 'customer.email': req.customer.email }).sort({ createdAt: -1 }).limit(200).lean();
  res.json(list.map((o) => ({ id: o._id, key: o.publicKey, number: o.number, type: o.type, bookTitle: o.bookTitle, bookSlug: o.bookSlug, cover: o.bookCover, total: o.total, currency: o.currency, paymentStatus: o.paymentStatus, status: o.status, createdAt: o.createdAt })));
});

module.exports = router;
