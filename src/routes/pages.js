const router = require('express').Router();
const { Page } = require('../models');
const defaults = require('../defaultPages');
const { getSettings } = require('./public');

// the four policy pages are created the first time anyone asks for pages
let seeded = false;
async function ensureDefaults() {
  if (seeded) return;
  if (!(await Page.countDocuments())) await Page.insertMany(defaults.map((p, i) => ({ ...p, order: i + 1 })));
  seeded = true;
}
const fill = (text, s) =>
  String(text || '')
    .replace(/\{\{siteName\}\}/g, s.siteName)
    .replace(/\{\{supportPhone\}\}/g, s.supportPhone || '')
    .replace(/\{\{supportEmail\}\}/g, s.supportEmail || '');

router.get('/pages', async (_req, res) => {
  await ensureDefaults();
  res.json(await Page.find({ published: true, inFooter: true }).sort({ order: 1 }).select('slug title').lean());
});

router.get('/pages/:slug', async (req, res) => {
  await ensureDefaults();
  const p = await Page.findOne({ slug: req.params.slug, published: true }).lean();
  if (!p) return res.status(404).json({ message: 'Page not found' });
  const s = await getSettings();
  res.json({ slug: p.slug, title: p.title, body: fill(p.body, s), updatedAt: p.updatedAt });
});

module.exports = router;
module.exports.ensureDefaults = ensureDefaults;
