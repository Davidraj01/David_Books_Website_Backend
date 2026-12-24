// Image storage on Cloudinary, so uploaded photos and covers survive Render restarts.
// Credentials come from the admin panel (Payments & Store -> Image storage) or from the
// CLOUDINARY_URL environment variable. With neither, uploads fall back to the server disk.
const crypto = require('crypto');
const { Settings } = require('../models');

async function creds() {
  const url = process.env.CLOUDINARY_URL && process.env.CLOUDINARY_URL.match(/^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/);
  if (url) return { key: url[1], secret: url[2], cloud: url[3], source: 'env' };
  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    return { cloud: process.env.CLOUDINARY_CLOUD_NAME, key: process.env.CLOUDINARY_API_KEY, secret: process.env.CLOUDINARY_API_SECRET, source: 'env' };
  }
  const s = await Settings.findOne({ key: 'main' }).lean();
  if (s?.cloudName && s.cloudApiKey && s.cloudApiSecret) return { cloud: s.cloudName.trim(), key: s.cloudApiKey.trim(), secret: s.cloudApiSecret.trim(), source: 'admin' };
  return null;
}

// returns the https URL, or null when Cloudinary is not set up
async function upload(buffer, { folder = 'davidraj-publications', mime = 'image/webp' } = {}) {
  const c = await creds();
  if (!c) return null;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = crypto.createHash('sha1').update(`folder=${folder}&timestamp=${timestamp}${c.secret}`).digest('hex');
  const fd = new FormData();
  fd.append('file', new Blob([buffer], { type: mime }), 'image');
  fd.append('api_key', c.key);
  fd.append('timestamp', String(timestamp));
  fd.append('folder', folder);
  fd.append('signature', signature);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(c.cloud)}/image/upload`, { method: 'POST', body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Cloudinary: ${data?.error?.message || res.status}`);
  return data.secure_url;
}

// quick "are these credentials right?" check for the admin panel
async function check() {
  const c = await creds();
  if (!c) return { ok: false, message: 'Not set up yet' };
  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(c.cloud)}/resources/image?max_results=1`, {
    headers: { Authorization: `Basic ${Buffer.from(`${c.key}:${c.secret}`).toString('base64')}` },
  });
  if (res.ok) return { ok: true, message: `Connected to Cloudinary (${c.cloud})`, source: c.source };
  const d = await res.json().catch(() => ({}));
  return { ok: false, message: d?.error?.message || `Cloudinary refused the credentials (${res.status})` };
}

module.exports = { upload, check, creds };
