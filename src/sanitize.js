const sanitizeHtml = require('sanitize-html');

// Blog posts are written in the admin editor, but the HTML is still cleaned on the server:
// scripts, event handlers and javascript: links never reach a visitor.
const OPTS = {
  allowedTags: ['h2', 'h3', 'h4', 'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'ul', 'ol', 'li', 'blockquote', 'img', 'figure', 'figcaption', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'div', 'sub', 'sup'],
  allowedAttributes: { a: ['href', 'title', 'target', 'rel'], img: ['src', 'alt', 'title', 'width', 'height', 'loading'], '*': ['class'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], div: ['style'], p: ['style'], h2: ['style'], h3: ['style'], h4: ['style'] },
  allowedStyles: { '*': { 'text-align': [/^(left|right|center|justify)$/] } },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowedClasses: { '*': ['img-left', 'img-right', 'img-center', 'img-wide', 'callout'] },
  transformTags: {
    a: (tag, attribs) => ({ tagName: 'a', attribs: { ...attribs, rel: 'noopener noreferrer' + (/^https?:/i.test(attribs.href || '') ? ' ugc' : ''), ...(/^https?:/i.test(attribs.href || '') ? { target: '_blank' } : {}) } }),
    img: (tag, attribs) => ({ tagName: 'img', attribs: { ...attribs, loading: 'lazy' } }),
  },
};
const clean = (html) => sanitizeHtml(String(html || ''), OPTS);
const textOf = (html) => sanitizeHtml(String(html || ''), { allowedTags: [], allowedAttributes: {} }).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
module.exports = { clean, textOf };
