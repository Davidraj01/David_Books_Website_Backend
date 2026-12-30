const router = require('express').Router();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const auth = require('../middleware/auth');
const sharp = require('sharp');
const { Book, Author, Settings, Contact, PaymentMethod, Order, PushSub, Page, Post } = require('../models');
const cloud = require('../services/cloudinary');
const { ensureDefaults } = require('./pages');
const ebook = require('../services/ebook');
const push = require('../services/push');
const { markPaid, notifyStatus } = require('../services/orders');
const { clean: cleanHtml, textOf } = require('../sanitize');
const { uniqueSlug, uniquePostSlug, slugify, isHttpUrl } = require('../util');
const { getSettings, getAuthor } = require('./public');

router.use(auth);

// ---------- uploads ----------
// Images are checked by decoding them (not by trusting the file name), resized to at most
// 1600px wide, auto-rotated, stripped of camera/location data and saved as WebP.
fs.mkdirSync(config.uploadDir, { recursive: true });
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => (/^image\/(jpeg|png|webp)$/.test(file.mimetype) ? cb(null, true) : cb(new Error('Only JPG, PNG or WebP images are allowed'))),
});

router.post('/upload', (req, res) => {
  upload.single('image')(req, res, async (err) => {
    if (err) return res.status(400).json({ message: err.code === 'LIMIT_FILE_SIZE' ? 'Image is larger than 8 MB' : err.message });
    if (!req.file) return res.status(400).json({ message: 'No image received' });
    try {
      let out;
      try { out = await sharp(req.file.buffer).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 86 }).toBuffer(); } catch { return res.status(400).json({ message: 'That file is not a valid image' }); }
      const remote = await cloud.upload(out); // Cloudinary when it is set up, otherwise the server disk
      if (remote) return res.json({ url: remote });
      const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.webp`;
      fs.writeFileSync(path.join(config.uploadDir, name), out);
      res.json({ url: `/uploads/${name}` });
    } catch (e) {
      res.status(502).json({ message: e.message || 'Could not save the image' });
    }
  });
});

// ---------- helpers ----------
const plain = (x) => (x && typeof x.toObject === 'function' ? x.toObject() : { ...(x || {}) });
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
const SEO_KEYS = ['metaTitle', 'metaDescription', 'keywords', 'ogImage', 'noindex', 'focusKeyword', 'hashtags', 'canonicalUrl', 'ogTitle', 'ogDescription', 'twitterCard', 'nofollow'];
const cleanSeo = (s = {}) => pick(s, SEO_KEYS);

// ---------- books ----------
const BOOK_KEYS = ['title', 'subtitle', 'language', 'description', 'cover', 'amazonUrl', 'isbn', 'published', 'ebookPrice', 'paperbackPrice'];
const price = (v) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);
router.get('/books', async (_req, res) => res.json(await Book.find().sort({ order: 1, createdAt: 1 }).lean()));

router.get('/books/:id', async (req, res) => {
  const b = await Book.findById(req.params.id).lean();
  if (!b) return res.status(404).json({ message: 'Book not found' });
  res.json(b);
});

router.post('/books', async (req, res) => {
  const b = req.body;
  if (!String(b.title || '').trim()) return res.status(400).json({ message: 'Title is required' });
  if (b.amazonUrl && !isHttpUrl(b.amazonUrl)) return res.status(400).json({ message: 'Amazon link must start with https:// (or leave it empty)' });
  const last = await Book.findOne().sort({ order: -1 }).lean();
  const book = await Book.create({
    ...pick(b, BOOK_KEYS),
    ebookPrice: price(b.ebookPrice),
    paperbackPrice: price(b.paperbackPrice),
    slug: await uniqueSlug(b.slug || b.title),
    order: (last?.order || 0) + 1,
    seo: cleanSeo(b.seo),
  });
  res.status(201).json(book);
});

router.put('/books/:id', async (req, res) => {
  const b = req.body;
  const book = await Book.findById(req.params.id);
  if (!book) return res.status(404).json({ message: 'Book not found' });
  if (b.title !== undefined && !String(b.title).trim()) return res.status(400).json({ message: 'Title is required' });
  if (b.amazonUrl && !isHttpUrl(b.amazonUrl)) return res.status(400).json({ message: 'Amazon link must start with https:// (or leave it empty)' });
  Object.assign(book, pick(b, BOOK_KEYS));
  if (b.ebookPrice !== undefined) book.ebookPrice = price(b.ebookPrice);
  if (b.paperbackPrice !== undefined) book.paperbackPrice = price(b.paperbackPrice);
  if (b.slug !== undefined && b.slug !== '' && slugify(b.slug) !== book.slug) {
    const old = book.slug;
    book.slug = await uniqueSlug(b.slug, book._id);
    if (old !== book.slug) book.oldSlugs = [...new Set([...(book.oldSlugs || []), old])].filter((x) => x !== book.slug);
  }
  if (b.seo) book.seo = { ...plain(book.seo), ...cleanSeo(b.seo) };
  await book.save();
  res.json(book);
});

router.delete('/books/:id', async (req, res) => {
  const gone = await Book.findByIdAndDelete(req.params.id);
  if (gone?.ebookFileId) await ebook.deleteFile(gone.ebookFileId);
  res.json({ ok: true });
});

// body: { ids: [id1, id2, ...] } in the new display order
router.put('/books-order', async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
  await Book.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { order: i + 1 } } })));
  res.json({ ok: true });
});

// ---------- messages from the contact form ----------
router.get('/messages', async (_req, res) => res.json(await Contact.find().sort({ createdAt: -1 }).limit(500).lean()));
router.put('/messages/:id', async (req, res) => res.json(await Contact.findByIdAndUpdate(req.params.id, { read: !!req.body.read }, { new: true })));
router.delete('/messages/:id', async (req, res) => { await Contact.findByIdAndDelete(req.params.id); res.json({ ok: true }); });

// ---------- backup (everything except images and the admin login) ----------
router.get('/export', async (_req, res) => {
  const [books, author, settings] = await Promise.all([Book.find().sort({ order: 1 }).lean(), getAuthor(), getSettings()]);
  res.setHeader('Content-Disposition', `attachment; filename="site-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exportedAt: new Date().toISOString(), books, author, settings });
});

// ---------- author ----------
router.get('/author', async (_req, res) => res.json(await getAuthor()));
router.put('/author', async (req, res) => {
  const a = await getAuthor();
  const b = req.body;
  Object.assign(a, pick(b, ['name', 'coAuthors', 'tagline', 'photo', 'bio', 'email']));
  if (Array.isArray(b.qualifications)) a.qualifications = b.qualifications.map((x) => String(x).trim()).filter(Boolean);
  if (Array.isArray(b.highlights)) a.highlights = b.highlights.filter((h) => h && (h.label || h.value));
  if (b.socials) a.socials = { ...plain(a.socials), ...b.socials };
  if (b.seo) a.seo = { ...plain(a.seo), ...cleanSeo(b.seo) };
  await a.save();
  res.json(a);
});

// ---------- site settings / SEO ----------
const safeSettings = (s) => { const o = s.toObject(); delete o.vapidPrivate; o.hasCloudSecret = !!o.cloudApiSecret; delete o.cloudApiSecret; o.hasSmtpPass = !!o.smtpPass; delete o.smtpPass; return o; };
router.get('/settings', async (_req, res) => res.json(safeSettings(await getSettings())));
router.put('/settings', async (req, res) => {
  const s = await getSettings();
  const b = req.body;
  Object.assign(
    s,
    pick(b, ['adminEmail', 'siteName', 'homeHeading', 'homeSubheading', 'footerText', 'authorAmazonUrl', 'defaultOgImage', 'twitterHandle', 'googleVerification', 'bingVerification', 'gaId', 'robotsExtra', 'currency', 'currencySymbol', 'supportPhone', 'supportEmail', 'cloudName', 'cloudApiKey', 'smtpHost', 'smtpUser', 'smtpFrom'])
  );
  Object.assign(s, pick(b, ['storeOpen', 'paperbackOpen']));
  if (b.smtpPass) s.smtpPass = String(b.smtpPass).replace(/\s+/g, ''); // blank = keep the saved one (app passwords are shown with spaces)
  if (b.smtpPort !== undefined) s.smtpPort = Number(b.smtpPort) || 587;
  if (b.smtpSecure !== undefined) s.smtpSecure = !!b.smtpSecure;
  if (b.cloudApiSecret) s.cloudApiSecret = String(b.cloudApiSecret).trim(); // blank = keep the saved one
  for (const k of ['shippingFee', 'freeShippingAbove', 'maxReaderDevices']) if (b[k] !== undefined) s[k] = Math.max(k === 'maxReaderDevices' ? 1 : 0, Number(b[k]) || 0);
  for (const k of ['titleSuffix', 'defaultKeywords', 'defaultHashtags', 'orgLogo', 'orgLocality', 'orgCountry', 'blogTitle', 'blogIntro']) if (b[k] !== undefined) s[k] = String(b[k]).trim().slice(0, 600);
  if (Array.isArray(b.faqs)) s.faqs = b.faqs.slice(0, 40).map((f) => ({ q: String(f.q || '').trim().slice(0, 300), a: String(f.a || '').trim().slice(0, 3000) })).filter((f) => f.q && f.a);
  if (b.social) s.social = { ...plain(s.social), ...Object.fromEntries(Object.entries(b.social).filter(([k, v]) => k in plain(s.social) && typeof v === 'string').map(([k, v]) => [k, v.trim().slice(0, 300)])) };
  if (b.blogSeo) s.blogSeo = { ...plain(s.blogSeo), ...cleanSeo(b.blogSeo) };
  if (b.homeSeo) s.homeSeo = { ...plain(s.homeSeo), ...cleanSeo(b.homeSeo) };
  await s.save();
  res.json(safeSettings(s));
});


// ---------- blog posts ----------
const POST_KEYS = ['title', 'excerpt', 'cover', 'coverAlt', 'category', 'author'];
const tagList = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean))].slice(0, 20);
function applyPost(post, b) {
  Object.assign(post, pick(b, POST_KEYS));
  if (b.content !== undefined) {
    post.content = cleanHtml(b.content);
    post.readMinutes = Math.max(1, Math.round(textOf(post.content).split(' ').filter(Boolean).length / 200));
  }
  if (b.tags !== undefined) post.tags = tagList(b.tags);
  if (b.seo) post.seo = { ...plain(post.seo), ...cleanSeo(b.seo) };
}
router.get('/posts', async (_req, res) => {
  res.json(await Post.find().sort({ updatedAt: -1 }).select('-content').lean());
});
router.get('/posts/:id', async (req, res) => {
  const p = await Post.findById(req.params.id).lean();
  if (!p) return res.status(404).json({ message: 'Post not found' });
  res.json(p);
});
router.post('/posts', async (req, res) => {
  const b = req.body || {};
  if (!String(b.title || '').trim()) return res.status(400).json({ message: 'Please give the post a title' });
  const post = new Post({ title: String(b.title).trim(), slug: await uniquePostSlug(b.slug || b.title) });
  applyPost(post, b);
  if (b.status === 'published') { post.status = 'published'; post.publishedAt = b.publishedAt ? new Date(b.publishedAt) : new Date(); }
  await post.save();
  res.status(201).json(post);
});
router.put('/posts/:id', async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) return res.status(404).json({ message: 'Post not found' });
  const b = req.body || {};
  if (b.title !== undefined && !String(b.title).trim()) return res.status(400).json({ message: 'Title cannot be empty' });
  applyPost(post, b);
  if (b.slug !== undefined && slugify(b.slug) !== post.slug && String(b.slug).trim()) {
    const next = await uniquePostSlug(b.slug, post._id);
    if (next !== post.slug) { post.oldSlugs = [...new Set([...(post.oldSlugs || []), post.slug])].filter((x) => x !== next); post.slug = next; }
  }
  if (b.status === 'published' && post.status !== 'published') { post.status = 'published'; post.publishedAt = b.publishedAt ? new Date(b.publishedAt) : post.publishedAt || new Date(); }
  else if (b.status === 'draft') post.status = 'draft';
  if (b.publishedAt && post.status === 'published') post.publishedAt = new Date(b.publishedAt);
  await post.save();
  res.json(post);
});
router.delete('/posts/:id', async (req, res) => {
  await Post.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

// ---------- e-book file (PDF kept privately in the database) ----------
const pdfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
router.post('/books/:id/ebook', (req, res) => {
  pdfUpload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ message: err.code === 'LIMIT_FILE_SIZE' ? 'PDF is larger than 60 MB' : err.message });
    const f = req.file;
    if (!f || f.buffer.slice(0, 5).toString() !== '%PDF-') return res.status(400).json({ message: 'Please choose a PDF file' });
    const book = await Book.findById(req.params.id);
    if (!book) return res.status(404).json({ message: 'Book not found' });
    let pages;
    try { pages = await ebook.pageCount(f.buffer); } catch { return res.status(400).json({ message: 'That PDF could not be read. Try exporting it again.' }); }
    const id = await ebook.saveFile(f.buffer, f.originalname);
    if (book.ebookFileId) await ebook.deleteFile(book.ebookFileId);
    book.ebookFileId = id; book.ebookFileName = f.originalname; book.ebookPages = pages;
    await book.save();
    res.json({ ebookFileName: book.ebookFileName, ebookPages: pages });
  });
});
router.delete('/books/:id/ebook', async (req, res) => {
  const book = await Book.findById(req.params.id);
  if (book?.ebookFileId) { await ebook.deleteFile(book.ebookFileId); book.ebookFileId = null; book.ebookFileName = ''; book.ebookPages = 0; await book.save(); }
  res.json({ ok: true });
});

// ---------- payment methods ----------
const mView = (m) => { const o = m.toObject ? m.toObject() : m; const { keySecret, webhookSecret, ...rest } = o; return { ...rest, hasSecret: !!keySecret, hasWebhookSecret: !!webhookSecret }; };
const M_KEYS = ['type', 'name', 'enabled', 'forEbook', 'forPaperback', 'instructions', 'qrImage', 'keyId', 'upiId', 'upiName'];
const UPI_RE = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9.-]{1,}$/;
router.get('/payment-methods', async (_req, res) => res.json((await PaymentMethod.find().sort({ order: 1, createdAt: 1 })).map(mView)));
router.post('/payment-methods', async (req, res) => {
  const b = req.body;
  if (!['razorpay', 'manual', 'cod'].includes(b.type)) return res.status(400).json({ message: 'Choose a type' });
  if (!String(b.name || '').trim()) return res.status(400).json({ message: 'Give this method a name' });
  if (b.upiId && !UPI_RE.test(String(b.upiId).trim())) return res.status(400).json({ message: 'UPI ID looks wrong. It should look like name@bank' });
  const last = await PaymentMethod.findOne().sort({ order: -1 }).lean();
  const m = await PaymentMethod.create({ ...pick(b, M_KEYS), keySecret: b.keySecret || '', webhookSecret: b.webhookSecret || '', order: (last?.order || 0) + 1, ...(b.type === 'cod' ? { forEbook: false } : {}) });
  res.status(201).json(mView(m));
});
router.put('/payment-methods/:id', async (req, res) => {
  const m = await PaymentMethod.findById(req.params.id);
  if (!m) return res.status(404).json({ message: 'Not found' });
  const b = req.body;
  if (b.upiId && !UPI_RE.test(String(b.upiId).trim())) return res.status(400).json({ message: 'UPI ID looks wrong. It should look like name@bank' });
  Object.assign(m, pick(b, M_KEYS.filter((k) => k !== 'type')));
  if (b.keySecret) m.keySecret = b.keySecret; // left blank = keep the saved secret
  if (b.webhookSecret) m.webhookSecret = b.webhookSecret;
  if (m.type === 'cod') m.forEbook = false;
  await m.save();
  res.json(mView(m));
});
router.delete('/payment-methods/:id', async (req, res) => { await PaymentMethod.findByIdAndDelete(req.params.id); res.json({ ok: true }); });
router.put('/payment-methods-order', async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
  await PaymentMethod.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { order: i + 1 } } })));
  res.json({ ok: true });
});

// ---------- orders ----------
router.get('/orders', async (req, res) => {
  const q = {};
  if (req.query.type) q.type = req.query.type;
  if (req.query.filter === 'verify') q.paymentStatus = 'awaiting_verification';
  else if (req.query.filter === 'todo') { q.type = 'paperback'; q.status = { $in: ['new', 'processing'] }; q.paymentStatus = { $in: ['paid', 'cod_pending'] }; }
  const list = await Order.find(q).sort({ createdAt: -1 }).limit(500).select('-pushSubs -accessToken').lean();
  const counts = { verify: await Order.countDocuments({ paymentStatus: 'awaiting_verification' }), todo: await Order.countDocuments({ type: 'paperback', status: { $in: ['new', 'processing'] }, paymentStatus: { $in: ['paid', 'cod_pending'] } }) };
  res.json({ orders: list, counts });
});
router.put('/orders/:id', async (req, res) => {
  const o = await Order.findById(req.params.id);
  if (!o) return res.status(404).json({ message: 'Order not found' });
  const b = req.body;
  const before = o.status;
  Object.assign(o, pick(b, ['courier', 'trackingNo', 'trackingUrl', 'adminNote']));
  if (b.markPaid && o.paymentStatus !== 'paid') { await markPaid(o, { ref: o.paymentRef }); }
  if (b.rejectPayment) { o.paymentStatus = 'failed'; }
  if (b.resetDevices) o.devices = [];
  if (b.status && ['new', 'processing', 'shipped', 'delivered', 'cancelled'].includes(b.status)) {
    o.status = b.status;
    if (b.status === 'delivered' && o.paymentStatus === 'cod_pending') { o.paymentStatus = 'paid'; o.paidAt = new Date(); }
  }
  await o.save();
  if (o.status !== before) notifyStatus(o, o.status);
  else if (b.notifyTracking && o.status === 'shipped') notifyStatus(o, 'shipped');
  res.json(o);
});
router.delete('/orders/:id', async (req, res) => { await Order.findByIdAndDelete(req.params.id); res.json({ ok: true }); });

// ---------- push notifications for the admin ----------
router.post('/push/subscribe', async (req, res) => {
  const sub = req.body.subscription;
  if (!sub?.endpoint || !sub?.keys) return res.status(400).json({ message: 'Invalid subscription' });
  await PushSub.findOneAndUpdate({ endpoint: sub.endpoint }, { endpoint: sub.endpoint, keys: sub.keys, role: 'admin', ua: String(req.headers['user-agent'] || '').slice(0, 200) }, { upsert: true });
  res.json({ ok: true });
});
router.post('/push/unsubscribe', async (req, res) => { await PushSub.deleteOne({ endpoint: req.body.endpoint }); res.json({ ok: true }); });
router.post('/push/test', async (_req, res) => { await push.notifyAdmins({ title: 'Notifications are working', body: 'You will be alerted here for new orders and payments.', url: '/admin/orders', tag: 'test' }); res.json({ ok: true }); });

// ---------- email ----------
router.post('/mail/test', async (req, res) => {
  const to = String(req.body.to || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return res.status(400).json({ ok: false, message: 'Enter a valid email address to send the test to' });
  const r = await require('../services/mailer').send({ to, subject: 'Test email from your website', text: 'Email sending is working. Buyers will now get login codes and order emails.' }, { throwOnError: true }).then(() => ({ ok: true, message: `Test email sent to ${to}` })).catch((e) => ({ ok: false, message: e.message }));
  res.json(r);
});

// ---------- image storage (Cloudinary) ----------
router.get('/storage', async (_req, res) => {
  const c = await cloud.creds();
  res.json(c ? { configured: true, source: c.source, cloud: c.cloud } : { configured: false });
});
router.post('/storage/test', async (_req, res) => {
  try { res.json(await cloud.check()); } catch (e) { res.json({ ok: false, message: e.message }); }
});
// moves images that live on this server's disk (/uploads/...) to Cloudinary and rewrites the links
router.post('/storage/migrate', async (_req, res) => {
  if (!(await cloud.creds())) return res.status(400).json({ message: 'Set up Cloudinary first' });
  const seen = new Map();
  const stats = { moved: 0, missing: 0, failed: 0 };
  const move = async (url) => {
    if (typeof url !== 'string' || !url.startsWith('/uploads/')) return url;
    if (seen.has(url)) return seen.get(url);
    const file = path.join(config.uploadDir, path.basename(url));
    let out = url;
    if (!fs.existsSync(file)) stats.missing += 1;
    else {
      try { out = (await cloud.upload(fs.readFileSync(file), { mime: /\.jpe?g$/i.test(file) ? 'image/jpeg' : /\.png$/i.test(file) ? 'image/png' : 'image/webp' })) || url; if (out !== url) stats.moved += 1; } catch { stats.failed += 1; }
    }
    seen.set(url, out);
    return out;
  };
  for (const b of await Book.find()) {
    b.cover = await move(b.cover);
    if (b.seo) b.seo.ogImage = await move(b.seo.ogImage);
    await b.save();
  }
  const a = await getAuthor();
  a.photo = await move(a.photo);
  if (a.seo) a.seo.ogImage = await move(a.seo.ogImage);
  await a.save();
  const s = await getSettings();
  s.defaultOgImage = await move(s.defaultOgImage);
  if (s.homeSeo) s.homeSeo.ogImage = await move(s.homeSeo.ogImage);
  await s.save();
  for (const m of await PaymentMethod.find()) { m.qrImage = await move(m.qrImage); await m.save(); }
  res.json(stats);
});

// ---------- policy pages ----------
router.get('/pages', async (_req, res) => { await ensureDefaults(); res.json(await Page.find().sort({ order: 1, createdAt: 1 }).lean()); });
router.post('/pages', async (req, res) => {
  const b = req.body;
  if (!String(b.title || '').trim()) return res.status(400).json({ message: 'Title is required' });
  const slug = slugify(b.slug || b.title);
  if (await Page.exists({ slug })) return res.status(400).json({ message: 'A page with that address already exists' });
  const last = await Page.findOne().sort({ order: -1 }).lean();
  res.status(201).json(await Page.create({ slug, title: b.title, body: b.body || '', published: b.published !== false, inFooter: b.inFooter !== false, order: (last?.order || 0) + 1 }));
});
router.put('/pages/:id', async (req, res) => {
  const p = await Page.findById(req.params.id);
  if (!p) return res.status(404).json({ message: 'Page not found' });
  const b = req.body;
  if (b.title !== undefined && !String(b.title).trim()) return res.status(400).json({ message: 'Title is required' });
  Object.assign(p, pick(b, ['title', 'body', 'published', 'inFooter']));
  await p.save();
  res.json(p);
});
router.delete('/pages/:id', async (req, res) => { await Page.findByIdAndDelete(req.params.id); res.json({ ok: true }); });

module.exports = router;
