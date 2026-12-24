// E-books live inside MongoDB (GridFS), never on a public URL. Readers only ever receive
// page IMAGES with their own e-mail printed faintly across them; the PDF itself never leaves the server.
const mongoose = require('mongoose');
const nc = require('@napi-rs/canvas');

globalThis.DOMMatrix = globalThis.DOMMatrix || nc.DOMMatrix;
globalThis.Path2D = globalThis.Path2D || nc.Path2D;
globalThis.ImageData = globalThis.ImageData || nc.ImageData;

class Factory {
  create(w, h) { const canvas = nc.createCanvas(w, h); return { canvas, context: canvas.getContext('2d') }; }
  reset(cc, w, h) { cc.canvas.width = w; cc.canvas.height = h; }
  destroy(cc) { cc.canvas.width = 0; cc.canvas.height = 0; cc.canvas = null; cc.context = null; }
}
const factory = new Factory();

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'ebooks' });

async function saveFile(buffer, filename) {
  return new Promise((resolve, reject) => {
    const up = bucket().openUploadStream(filename, { contentType: 'application/pdf' });
    up.on('error', reject);
    up.on('finish', () => resolve(up.id));
    up.end(buffer);
  });
}
const deleteFile = (id) => bucket().delete(new mongoose.Types.ObjectId(id)).catch(() => {});
async function readFile(id) {
  const chunks = [];
  const stream = bucket().openDownloadStream(new mongoose.Types.ObjectId(id));
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

// keep a couple of opened books in memory so turning pages is quick
const docs = new Map(); // fileId -> { doc, at }
async function openDoc(fileId) {
  const key = String(fileId);
  const hit = docs.get(key);
  if (hit) { hit.at = Date.now(); return hit.doc; }
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(await readFile(fileId));
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true, CanvasFactory: Factory, canvasFactory: factory, verbosity: 0 }).promise;
  docs.set(key, { doc, at: Date.now() });
  if (docs.size > 3) {
    const oldest = [...docs.entries()].sort((a, b) => a[1].at - b[1].at)[0][0];
    docs.get(oldest).doc.destroy().catch(() => {});
    docs.delete(oldest);
  }
  return doc;
}

async function pageCount(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, CanvasFactory: Factory, canvasFactory: factory, verbosity: 0 }).promise;
  const n = doc.numPages;
  await doc.destroy();
  return n;
}

const cache = new Map(); // "fileId:page:wm" -> jpeg buffer
async function renderPage(fileId, pageNo, watermark) {
  const key = `${fileId}:${pageNo}:${watermark}`;
  if (cache.has(key)) return cache.get(key);
  const doc = await openDoc(fileId);
  if (pageNo < 1 || pageNo > doc.numPages) return null;
  const page = await doc.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(2, 1400 / base.width); // about 1400px wide: sharp on phones and laptops
  const vp = page.getViewport({ scale });
  const cc = factory.create(Math.ceil(vp.width), Math.ceil(vp.height));
  cc.context.fillStyle = '#ffffff';
  cc.context.fillRect(0, 0, cc.canvas.width, cc.canvas.height);
  await page.render({ canvasContext: cc.context, viewport: vp, canvasFactory: factory }).promise;
  // faint diagonal watermark with the buyer's e-mail: a leaked screenshot can be traced
  const ctx = cc.context;
  ctx.save();
  ctx.globalAlpha = 0.09;
  ctx.fillStyle = '#000000';
  ctx.font = `${Math.round(cc.canvas.width / 30)}px sans-serif`;
  ctx.rotate(-Math.PI / 6);
  const step = cc.canvas.width / 4;
  for (let y = -cc.canvas.height; y < cc.canvas.height * 1.5; y += step) {
    for (let x = -cc.canvas.width; x < cc.canvas.width * 1.5; x += step * 2.2) ctx.fillText(watermark, x + ((y / step) % 2) * step, y);
  }
  ctx.restore();
  const out = cc.canvas.toBuffer('image/jpeg', 80);
  factory.destroy(cc);
  cache.set(key, out);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return out;
}

module.exports = { saveFile, deleteFile, pageCount, renderPage };
