// Sends email with nodemailer. SMTP details come from the admin panel (Payments & Store -> Email)
// or from the SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM environment variables.
const nodemailer = require('nodemailer');
const { Settings } = require('../models');
const config = require('../config');

async function conf() {
  const s = (await Settings.findOne({ key: 'main' }).lean()) || {};
  const host = s.smtpHost || process.env.SMTP_HOST;
  const user = s.smtpUser || process.env.SMTP_USER;
  const pass = s.smtpPass || process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;
  const port = Number(s.smtpHost ? s.smtpPort : process.env.SMTP_PORT) || 587;
  const secure = s.smtpHost ? !!s.smtpSecure : port === 465;
  const name = s.siteName || 'Davidraj International Publications';
  return { host, port, secure, user, pass, from: s.smtpFrom || process.env.SMTP_FROM || `"${name}" <${user}>`, name, support: s.supportEmail };
}

const isSetUp = async () => !!(await conf());
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// never throws unless asked to: a mail problem must not break an order
async function send({ to, subject, text, html }, { throwOnError = false } = {}) {
  try {
    const c = await conf();
    if (!c) throw new Error('Email is not set up yet. Add your SMTP details in the admin panel.');
    const t = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: { user: c.user, pass: c.pass }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 });
    await t.sendMail({ from: c.from, to, subject, text, html: html || undefined, replyTo: c.support || undefined });
    return true;
  } catch (e) {
    console.error('mail failed:', e.message);
    if (throwOnError) throw e;
    return false;
  }
}

// simple branded wrapper
function layout(title, bodyHtml, { button, url } = {}) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;background:#f6f9ff;padding:24px"><div style="max-width:520px;margin:auto;background:#fff;border:1px solid #d6e2f5;border-radius:12px;overflow:hidden">
<div style="background:#1457c8;color:#fff;padding:16px 22px;font-size:18px;font-weight:bold">Davidraj International Publications</div>
<div style="padding:22px;color:#10233f;line-height:1.6"><h2 style="margin:0 0 12px;font-size:20px">${esc(title)}</h2>${bodyHtml}
${button && url ? `<p style="margin:22px 0"><a href="${esc(url)}" style="background:#1457c8;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">${esc(button)}</a></p>` : ''}
</div><div style="padding:14px 22px;background:#f6f9ff;color:#55698a;font-size:12px">${esc(config.siteUrl)}</div></div></div>`;
}

module.exports = { send, isSetUp, layout, esc };
