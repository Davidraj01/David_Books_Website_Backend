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
// fills {{siteName}} / {{supportPhone}} / {{supportEmail}}; a bullet whose value is blank is left out
const fill = (text, s) => {
  const vals = { siteName: s.siteName || '', supportPhone: s.supportPhone || '', supportEmail: s.supportEmail || '' };
  return String(text || '')
    .split('\n')
    .filter((line) => !/^\s*[-•]\s/.test(line) || !Object.keys(vals).some((k) => line.includes(`{{${k}}}`) && !vals[k]))
    .join('\n')
    .replace(/\{\{(siteName|supportPhone|supportEmail)\}\}/g, (_m, k) => vals[k])
    .replace(/[ \t]+([.,])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ');
};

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
