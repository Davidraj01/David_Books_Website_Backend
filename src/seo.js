// Server-side SEO: the React app is a single page, so search engines and WhatsApp/Facebook
// previews would see an empty page. This injects real <title>, meta, Open Graph and JSON-LD
// into index.html for every public URL before it is sent.
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { Book, Page, Post } = require('./models');
const { getSettings, getAuthor } = require('./routes/public');
const { esc } = require('./util');
const { faqList } = require('./faqs');
const { textOf } = require('./sanitize');

const abs = (u) => (!u ? '' : /^https?:\/\//.test(u) ? u : `${config.siteUrl}${u.startsWith('/') ? '' : '/'}${u}`);
const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trim()}…` : t;
};

const tagsOf = (str) => String(str || '').split(/[\s,]+/).map((x) => x.replace(/^#/, '').trim()).filter(Boolean);
const joinKw = (...parts) => [...new Set(parts.flatMap((p) => String(p || '').split(',')).map((x) => x.trim()).filter(Boolean))].join(', ');
const socialLinks = (settings, extra = []) => [...Object.entries(settings.social || {}).filter(([k, v]) => v && k !== 'whatsapp').map(([, v]) => v), ...extra].filter(Boolean);

// one place that merges a page's own SEO fields with the sitewide defaults
function seoOf(s = {}, settings, { title, description, keywords } = {}) {
  return {
    title: s.metaTitle || title,
    description: s.metaDescription || description,
    keywords: joinKw(s.focusKeyword, s.keywords, keywords, settings.defaultKeywords, tagsOf(s.hashtags).join(',')),
    ogTitle: s.ogTitle,
    ogDescription: s.ogDescription,
    canonical: s.canonicalUrl,
    noindex: s.noindex,
    nofollow: s.nofollow,
    twitterCard: s.twitterCard,
    hashtags: joinKw(s.hashtags, settings.defaultHashtags),
    suffix: s.metaTitle ? '' : settings.titleSuffix || '',
  };
}

function headTags({ title, description, keywords, image, url, type = 'website', noindex, nofollow, canonical, ogTitle, ogDescription, twitterCard, hashtags, suffix, article, jsonLd, settings }) {
  const t = [];
  if (suffix && !title.includes(' | ') && !title.includes(suffix.trim())) title = `${title}${suffix}`; // generated titles already carry the site name
  canonical = /^https?:\/\//.test(canonical || '') ? canonical : url;
  const ogT = ogTitle || title;
  const ogD = ogDescription || description;
  t.push(`<title>${esc(title)}</title>`);
  if (description) t.push(`<meta name="description" content="${esc(description)}">`);
  if (keywords) t.push(`<meta name="keywords" content="${esc(keywords)}">`);
  t.push(`<meta name="robots" content="${noindex ? 'noindex,nofollow' : `${nofollow ? 'index,nofollow' : 'index,follow'},max-image-preview:large,max-snippet:-1`}">`);
  t.push(`<link rel="canonical" href="${esc(canonical)}">`);
  t.push(`<meta property="og:site_name" content="${esc(settings.siteName)}">`);
  t.push(`<meta property="og:type" content="${type}">`);
  t.push(`<meta property="og:title" content="${esc(ogT)}">`);
  if (ogD) t.push(`<meta property="og:description" content="${esc(ogD)}">`);
  t.push(`<meta property="og:url" content="${esc(canonical)}">`);
  t.push(`<meta property="og:locale" content="en_IN">`);
  if (article) {
    if (article.published) t.push(`<meta property="article:published_time" content="${esc(article.published)}">`);
    if (article.modified) t.push(`<meta property="article:modified_time" content="${esc(article.modified)}">`);
    if (article.section) t.push(`<meta property="article:section" content="${esc(article.section)}">`);
    for (const tg of article.tags || []) t.push(`<meta property="article:tag" content="${esc(tg)}">`);
  }
  for (const h of tagsOf(hashtags).slice(0, 10)) if (!article) t.push(`<meta property="article:tag" content="${esc(h)}">`);
  if (image) t.push(`<meta property="og:image" content="${esc(image)}">`);
  t.push(`<meta name="twitter:card" content="${esc(twitterCard || (image ? 'summary_large_image' : 'summary'))}">`);
  t.push(`<meta name="twitter:title" content="${esc(ogT)}">`);
  if (ogD) t.push(`<meta name="twitter:description" content="${esc(ogD)}">`);
  if (image) t.push(`<meta name="twitter:image" content="${esc(image)}">`);
  if (settings.twitterHandle) t.push(`<meta name="twitter:site" content="${esc(settings.twitterHandle)}">`);
  if (settings.googleVerification) t.push(`<meta name="google-site-verification" content="${esc(settings.googleVerification)}">`);
  if (settings.bingVerification) t.push(`<meta name="msvalidate.01" content="${esc(settings.bingVerification)}">`);
  if (jsonLd) t.push(`<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`);
  if (settings.gaId && /^[A-Za-z0-9-]+$/.test(settings.gaId)) {
    t.push(`<script async src="https://www.googletagmanager.com/gtag/js?id=${settings.gaId}"></script>`);
    t.push(`<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${settings.gaId}');</script>`);
  }
  return t.join('\n    ');
}

// the real prices and formats, so AI assistants and Google can quote them
function bookOffers(book, settings, url) {
  const cur = settings.currency || 'INR';
  const offer = (price) => ({ '@type': 'Offer', price: String(price), priceCurrency: cur, availability: 'https://schema.org/InStock', url, seller: { '@type': 'Organization', name: settings.siteName } });
  const work = [];
  const ebookOn = !!(book.ebookFileId && book.ebookPrice > 0);
  if (ebookOn) work.push({ '@type': 'Book', name: book.title, bookFormat: 'https://schema.org/EBook', inLanguage: book.language, offers: offer(book.ebookPrice) });
  if (settings.paperbackOpen && book.paperbackPrice > 0) work.push({ '@type': 'Book', name: book.title, bookFormat: 'https://schema.org/Paperback', inLanguage: book.language, offers: offer(book.paperbackPrice) });
  return {
    offers: ebookOn ? offer(book.ebookPrice) : { '@type': 'Offer', url: book.amazonUrl || url, availability: 'https://schema.org/InStock' },
    workExample: work.length ? work : undefined,
  };
}
const breadcrumb = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) });

async function metaForInner(pathname) {
  const settings = (await getSettings()).toObject();
  const author = (await getAuthor()).toObject();
  const fallbackImg = abs(settings.defaultOgImage);
  const base = { settings, url: `${config.siteUrl}${pathname === '/' ? '/' : pathname}` };
  const authorName = author.name || settings.siteName;

  if (pathname === '/' || pathname === '') {
    const s = settings.homeSeo || {};
    return {
      status: 200,
      tags: headTags({
        ...base,
        ...seoOf(s, settings, { title: `${settings.siteName} – ${settings.homeHeading}`, description: settings.homeSubheading }),
        image: abs(s.ogImage) || fallbackImg,
        jsonLd: [
          { '@context': 'https://schema.org', '@type': 'WebSite', name: settings.siteName, url: config.siteUrl, inLanguage: 'en-IN' },
          {
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: settings.siteName,
            url: config.siteUrl,
            logo: abs(settings.orgLogo || settings.defaultOgImage) || undefined,
            email: settings.supportEmail || undefined,
            telephone: settings.supportPhone || undefined,
            address: settings.orgLocality ? { '@type': 'PostalAddress', addressLocality: settings.orgLocality, addressCountry: settings.orgCountry || 'IN' } : undefined,
            sameAs: socialLinks(settings, [settings.authorAmazonUrl]).length ? socialLinks(settings, [settings.authorAmazonUrl]) : undefined,
          },
        ],
      }),
    };
  }

  if (pathname === '/about') {
    const s = author.seo || {};
    const same = [...new Set([...Object.values(author.socials || {}).filter(Boolean), ...socialLinks(settings)])];
    return {
      status: 200,
      tags: headTags({
        ...base,
        ...seoOf(s, settings, { title: `About ${authorName} | ${settings.siteName}`, description: clip(author.bio || author.tagline, 160) }),
        image: abs(s.ogImage) || abs(author.photo) || fallbackImg,
        type: 'profile',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Person',
          name: authorName,
          description: clip(author.bio, 300),
          image: abs(author.photo) || undefined,
          jobTitle: author.tagline || undefined,
          url: base.url,
          worksFor: { '@type': 'Organization', name: settings.siteName, url: config.siteUrl },
          hasCredential: (author.qualifications || []).length ? author.qualifications : undefined,
          sameAs: same.length ? same : undefined,
        },
      }),
    };
  }

  const m = pathname.match(/^\/books\/([^/]+)$/);
  if (m) {
    const book = await Book.findOne({ slug: decodeURIComponent(m[1]), published: true }).lean();
    if (!book) {
      const moved = await Book.findOne({ oldSlugs: decodeURIComponent(m[1]), published: true }).select('slug').lean();
      if (moved) return { redirect: `/books/${encodeURIComponent(moved.slug)}` };
      return { status: 404, tags: headTags({ ...base, title: `Page not found | ${settings.siteName}`, noindex: true }) };
    }
    const s = book.seo || {};
    const img = abs(s.ogImage) || abs(book.cover) || fallbackImg;
    return {
      status: 200,
      tags: headTags({
        ...base,
        ...seoOf(s, settings, { title: `${book.title}${book.subtitle ? ` – ${book.subtitle}` : ''} | ${authorName}`, description: clip(book.description || book.subtitle, 160) }),
        image: img,
        type: 'book',
        jsonLd: [{
          '@context': 'https://schema.org',
          '@type': 'Book',
          name: book.title,
          alternativeHeadline: book.subtitle || undefined,
          description: clip(book.description || book.subtitle, 300),
          image: img || undefined,
          inLanguage: book.language,
          isbn: book.isbn || undefined,
          author: { '@type': 'Person', name: authorName, url: `${config.siteUrl}/about` },
          publisher: { '@type': 'Organization', name: settings.siteName, url: config.siteUrl },
          url: base.url,
          ...bookOffers(book, settings, base.url),
        },
        breadcrumb([['Books', `${config.siteUrl}/`], [book.title, base.url]])],
      }),
    };
  }

  if (pathname === '/faq') {
    const faqs = faqList(settings, author);
    return {
      status: 200,
      tags: headTags({
        ...base,
        title: `Frequently asked questions | ${settings.siteName}`,
        description: clip(`Answers about buying and reading e-books, payment, paperbacks and contacting ${settings.siteName}.`, 160),
        image: fallbackImg,
        jsonLd: { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
      }),
    };
  }

  if (pathname === '/blog') {
    const s = settings.blogSeo || {};
    return {
      status: 200,
      tags: headTags({
        ...base,
        ...seoOf(s, settings, { title: `${settings.blogTitle || 'Blog'} | ${settings.siteName}`, description: settings.blogIntro || `Articles and updates from ${authorName}.` }),
        image: abs(s.ogImage) || fallbackImg,
        jsonLd: { '@context': 'https://schema.org', '@type': 'Blog', name: settings.blogTitle || 'Blog', url: base.url, publisher: { '@type': 'Organization', name: settings.siteName } },
      }),
    };
  }

  const pm = pathname.match(/^\/blog\/([^/]+)$/);
  if (pm) {
    const slug = decodeURIComponent(pm[1]);
    const post = await Post.findOne({ slug, status: 'published', publishedAt: { $lte: new Date() } }).lean();
    if (!post) {
      const moved = await Post.findOne({ oldSlugs: slug, status: 'published' }).select('slug').lean();
      if (moved) return { redirect: `/blog/${encodeURIComponent(moved.slug)}` };
      return { status: 404, tags: headTags({ ...base, title: `Page not found | ${settings.siteName}`, noindex: true }) };
    }
    const s = post.seo || {};
    const img = abs(s.ogImage) || abs(post.cover) || fallbackImg;
    const desc = post.excerpt || textOf(post.content);
    const own = seoOf(s, settings, { title: post.title, description: clip(desc, 160), keywords: post.tags.join(', ') });
    return {
      status: 200,
      tags: headTags({
        ...base,
        ...own,
        title: s.metaTitle || `${post.title} | ${settings.siteName}`,
        suffix: '',
        image: img,
        type: 'article',
        article: { published: post.publishedAt && post.publishedAt.toISOString(), modified: post.updatedAt.toISOString(), section: post.category, tags: [...post.tags, ...tagsOf(s.hashtags)] },
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: clip(post.title, 110),
          description: clip(desc, 300),
          image: img || undefined,
          datePublished: post.publishedAt,
          dateModified: post.updatedAt,
          keywords: post.tags.length ? post.tags.join(', ') : undefined,
          articleSection: post.category || undefined,
          wordCount: textOf(post.content).split(' ').filter(Boolean).length,
          inLanguage: 'en-IN',
          mainEntityOfPage: base.url,
          author: { '@type': 'Person', name: post.author || authorName },
          publisher: { '@type': 'Organization', name: settings.siteName, logo: abs(settings.orgLogo || settings.defaultOgImage) ? { '@type': 'ImageObject', url: abs(settings.orgLogo || settings.defaultOgImage) } : undefined },
        },
      }),
    };
  }

  const pg = pathname.match(/^\/page\/([^/]+)$/);
  if (pg) {
    const page = await Page.findOne({ slug: decodeURIComponent(pg[1]), published: true }).lean();
    if (!page) return { status: 404, tags: headTags({ ...base, title: `Page not found | ${settings.siteName}`, noindex: true }) };
    return { status: 200, tags: headTags({ ...base, title: `${page.title} | ${settings.siteName}`, description: clip(plainText(page.body, settings), 160), image: fallbackImg }) };
  }
  // pages that only make sense for one buyer: real pages, but not for search engines
  if (/^\/(my-orders|checkout|order|read)(\/|$)/.test(pathname)) {
    return { status: 200, tags: headTags({ ...base, title: settings.siteName, noindex: true }) };
  }

  if (pathname.startsWith('/admin')) {
    return { status: 200, tags: headTags({ ...base, title: 'Admin', noindex: true }) };
  }
  return { status: 404, tags: headTags({ ...base, title: `Page not found | ${settings.siteName}`, noindex: true }) };
}

// ---------- readable page content ----------
// Most AI crawlers (and many search bots) do not run JavaScript, so every public page also carries
// its real text in the HTML. The React app replaces it as soon as it starts.
const para = (t) => String(t || '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${esc(x).replace(/\n/g, '<br>')}</p>`).join('');
const money = (s, n) => `${s.currencySymbol || '₹'}${Number(n).toLocaleString('en-IN')}`;
const LANG = { en: 'English', ta: 'Tamil' };

function frame(settings, inner) {
  return `<header><a href="/">${esc(settings.siteName)}</a> <nav><a href="/">Books</a> <a href="/blog">Blog</a> <a href="/about">About the author</a> <a href="/faq">FAQ</a></nav></header><main>${inner}</main><footer>${esc(settings.footerText || '')} ${settings.supportEmail ? `Contact: ${esc(settings.supportEmail)}` : ''}</footer>`;
}

// policy pages are written with "## heading", "- bullet" and {{siteName}} style fields
const plainText = (body, settings) => String(body || '').replace(/\{\{siteName\}\}/g, settings.siteName || '').replace(/\{\{supportEmail\}\}/g, settings.supportEmail || '').replace(/\{\{supportPhone\}\}/g, settings.supportPhone || '').replace(/^##\s+/gm, '').replace(/\*\*/g, '').replace(/^[-•]\s+/gm, '').replace(/\s+/g, ' ').trim();
const policyHtml = (body, settings) => String(body || '').replace(/\{\{siteName\}\}/g, settings.siteName || '').replace(/\{\{supportEmail\}\}/g, settings.supportEmail || '').replace(/\{\{supportPhone\}\}/g, settings.supportPhone || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (/^##\s+/.test(l) ? `<h2>${esc(l.replace(/^##\s+/, ''))}</h2>` : /^[-•]\s+/.test(l) ? `<p>• ${esc(l.replace(/^[-•]\s+/, '').replace(/\*\*/g, ''))}</p>` : `<p>${esc(l.replace(/\*\*/g, ''))}</p>`)).join('');

async function bodyFor(pathname) {
  const settings = (await getSettings()).toObject();
  const author = (await getAuthor()).toObject();
  const authorName = author.name || settings.siteName;
  let m;
  if (pathname === '/' || pathname === '') {
    const books = await Book.find({ published: true }).sort({ order: 1, createdAt: 1 }).select('title subtitle slug language ebookPrice ebookFileId').lean();
    return frame(settings, `<h1>${esc(settings.siteName)}</h1><p>${esc(settings.homeHeading)}</p>${para(settings.homeSubheading)}<p>${esc(settings.siteName)} publishes the books of ${esc(authorName)} in English and Tamil. ${books.length} titles. E-books are read online in the browser.</p><h2>Books</h2><ul>${books
      .map((b) => `<li><a href="/books/${encodeURIComponent(b.slug)}">${esc(b.title)}</a>${b.subtitle ? ` – ${esc(b.subtitle)}` : ''} (${esc(LANG[b.language] || b.language)}${b.ebookFileId && b.ebookPrice > 0 ? `, e-book ${money(settings, b.ebookPrice)}` : ''})</li>`)
      .join('')}</ul>`);
  }
  if (pathname === '/about') {
    return frame(settings, `<h1>${esc(authorName)}</h1>${author.tagline ? `<p>${esc(author.tagline)}</p>` : ''}${para(author.bio)}${(author.qualifications || []).length ? `<h2>Qualifications</h2><ul>${author.qualifications.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}${(author.highlights || []).length ? `<ul>${author.highlights.map((h) => `<li>${esc(h.value)} ${esc(h.label)}</li>`).join('')}</ul>` : ''}`);
  }
  if ((m = pathname.match(/^\/page\/([^/]+)$/))) {
    const pg = await Page.findOne({ slug: decodeURIComponent(m[1]), published: true }).lean();
    return pg ? frame(settings, `<h1>${esc(pg.title)}</h1>${policyHtml(pg.body, settings)}`) : '';
  }
  if (pathname === '/faq') {
    return frame(settings, `<h1>Frequently asked questions</h1>${faqList(settings, author).map((f) => `<h2>${esc(f.q)}</h2>${para(f.a)}`).join('')}`);
  }
  if (pathname === '/blog') {
    const posts = await Post.find({ status: 'published', publishedAt: { $lte: new Date() } }).sort({ publishedAt: -1 }).select('title slug excerpt publishedAt').lean();
    return frame(settings, `<h1>${esc(settings.blogTitle || 'Blog')}</h1>${para(settings.blogIntro)}<ul>${posts.map((p) => `<li><a href="/blog/${encodeURIComponent(p.slug)}">${esc(p.title)}</a> – ${esc(p.excerpt || '')}</li>`).join('')}</ul>`);
  }
  if ((m = pathname.match(/^\/blog\/([^/]+)$/))) {
    const p = await Post.findOne({ slug: decodeURIComponent(m[1]), status: 'published', publishedAt: { $lte: new Date() } }).lean();
    if (!p) return '';
    return frame(settings, `<article><h1>${esc(p.title)}</h1><p>${esc(p.author || authorName)} · <time datetime="${new Date(p.publishedAt).toISOString()}">${new Date(p.publishedAt).toISOString().slice(0, 10)}</time></p>${p.content}</article>`);
  }
  if ((m = pathname.match(/^\/books\/([^/]+)$/))) {
    const b = await Book.findOne({ slug: decodeURIComponent(m[1]), published: true }).lean();
    if (!b) return '';
    const ebook = !!(b.ebookFileId && b.ebookPrice > 0);
    return frame(settings, `<article><h1>${esc(b.title)}</h1>${b.subtitle ? `<p>${esc(b.subtitle)}</p>` : ''}<p>By ${esc(authorName)}. Language: ${esc(LANG[b.language] || b.language)}. Publisher: ${esc(settings.siteName)}.${b.isbn ? ` ISBN ${esc(b.isbn)}.` : ''}</p>${para(b.description)}<h2>Buy</h2><ul>${ebook ? `<li>E-book (read online in your browser after payment): ${money(settings, b.ebookPrice)}</li>` : ''}${b.paperbackPrice > 0 ? `<li>Paperback: ${settings.paperbackOpen ? money(settings, b.paperbackPrice) : 'coming soon'}</li>` : ''}${b.amazonUrl ? `<li><a href="${esc(b.amazonUrl)}" rel="nofollow noopener">Also on Amazon</a></li>` : ''}</ul></article>`);
  }
  return '';
}

async function metaFor(pathname) {
  const r = await metaForInner(pathname);
  if (r.status === 200 && !r.redirect) r.body = await bodyFor(pathname).catch(() => '');
  return r;
}

let cachedHtml = null;
function template() {
  const file = path.join(config.clientDist, 'index.html');
  if (!fs.existsSync(file)) return null;
  if (!cachedHtml || process.env.NODE_ENV !== 'production') cachedHtml = fs.readFileSync(file, 'utf8');
  return cachedHtml;
}

async function renderPage(req, res, next) {
  try {
    const html = template();
    if (!html) return res.status(503).send('Client not built yet. Run: npm run build');
    const meta = await metaFor(req.path.replace(/\/+$/, '') || '/');
    if (meta.redirect) return res.redirect(301, meta.redirect);
    const { status, tags } = meta;
    res.status(status).type('html').send(html.replace('<!--SEO_HEAD-->', tags).replace('<div id="root"></div>', `<div id="root">${meta.body || ''}</div>`));
  } catch (e) {
    next(e);
  }
}

async function sitemap(_req, res, next) {
  try {
    const books = await Book.find({ published: true, 'seo.noindex': { $ne: true } }).select('slug updatedAt').lean();
    const pages = await Page.find({ published: true }).select('slug updatedAt').lean();
    const posts = await Post.find({ status: 'published', publishedAt: { $lte: new Date() }, 'seo.noindex': { $ne: true } }).select('slug updatedAt cover').lean();
    const urls = [
      { loc: `${config.siteUrl}/` },
      { loc: `${config.siteUrl}/blog` },
      { loc: `${config.siteUrl}/about` },
      { loc: `${config.siteUrl}/faq` },
      ...pages.map((p) => ({ loc: `${config.siteUrl}/page/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt.toISOString().slice(0, 10) })),
      ...posts.map((p) => ({ loc: `${config.siteUrl}/blog/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt.toISOString().slice(0, 10) })),
      ...books.map((b) => ({ loc: `${config.siteUrl}/books/${encodeURIComponent(b.slug)}`, lastmod: b.updatedAt.toISOString().slice(0, 10) })),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`)
      .join('\n')}\n</urlset>`;
    res.type('application/xml').send(xml);
  } catch (e) {
    next(e);
  }
}

const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'anthropic-ai', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'Bingbot', 'DuckAssistBot', 'MistralAI-User', 'cohere-ai'];

async function robots(_req, res, next) {
  try {
    const s = await getSettings();
    const rules = 'Allow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /read/\nDisallow: /order/\nDisallow: /checkout/';
    res
      .type('text/plain')
      .send(`User-agent: *\n${rules}\n\n# AI search and assistant crawlers are welcome: they help readers find the books.\n${AI_BOTS.map((b) => `User-agent: ${b}\n${rules}\n`).join('\n')}\n${s.robotsExtra ? `${s.robotsExtra}\n\n` : ''}Sitemap: ${config.siteUrl}/sitemap.xml\n`);
  } catch (e) {
    next(e);
  }
}

// /llms.txt: a plain-text guide for AI assistants (what the site is, where the facts are)
async function llms(req, res, next) {
  try {
    const full = req.path.includes('full');
    const settings = (await getSettings()).toObject();
    const author = (await getAuthor()).toObject();
    const name = author.name || settings.siteName;
    const books = await Book.find({ published: true }).sort({ order: 1, createdAt: 1 }).lean();
    const posts = await Post.find({ status: 'published', publishedAt: { $lte: new Date() } }).sort({ publishedAt: -1 }).limit(50).lean();
    const u = (p) => `${config.siteUrl}${p}`;
    const L = [];
    L.push(`# ${settings.siteName}`, '');
    L.push(`> ${settings.siteName} is the publisher of books by ${name}, in English and Tamil. E-books are sold and read online on this website. ${clip(author.bio || author.tagline, 220)}`, '');
    L.push('## Key facts');
    L.push(`- Publisher / website: ${settings.siteName}, ${config.siteUrl}`);
    L.push(`- Author: ${name}${author.qualifications?.length ? ` (${author.qualifications.join(', ')})` : ''}`);
    L.push(`- Titles: ${books.length} (languages: English, Tamil)`);
    L.push('- E-books: read online in the browser after payment; not downloadable. Currency: ' + (settings.currency || 'INR'));
    L.push(`- Paperbacks on this site: ${settings.paperbackOpen ? 'available' : 'coming soon (several titles are also on Amazon)'}`);
    if (settings.supportEmail) L.push(`- Contact: ${settings.supportEmail}${settings.supportPhone ? `, ${settings.supportPhone}` : ''}`);
    L.push('', '## Pages', `- [Home and all books](${u('/')})`, `- [About the author](${u('/about')})`, `- [Frequently asked questions](${u('/faq')})`, `- [Blog](${u('/blog')})`, `- [Sitemap](${u('/sitemap.xml')})`, '');
    L.push('## Books');
    for (const b of books) {
      const ebook = b.ebookFileId && b.ebookPrice > 0;
      L.push(`- [${b.title}](${u(`/books/${encodeURIComponent(b.slug)}`)})${b.subtitle ? `: ${b.subtitle}` : ''} (${LANG[b.language] || b.language}${ebook ? `; e-book ${money(settings, b.ebookPrice)}` : ''})`);
      if (full && b.description) L.push(`  ${clip(b.description, 500)}`);
    }
    if (posts.length) {
      L.push('', '## Blog posts');
      for (const p of posts) L.push(`- [${p.title}](${u(`/blog/${encodeURIComponent(p.slug)}`)})${p.excerpt ? `: ${clip(p.excerpt, 200)}` : ''}`);
    }
    if (full) {
      L.push('', '## Frequently asked questions');
      for (const f of faqList(settings, author)) L.push(`### ${f.q}`, f.a, '');
      if (author.bio) L.push('## About the author', author.bio);
    }
    res.type('text/plain; charset=utf-8').send(`${L.join('\n')}\n`);
  } catch (e) {
    next(e);
  }
}

// used by the Vercel function: the head tags and readable body for any public path, as JSON
async function renderData(req, res, next) {
  try {
    const p = String(req.query.path || '/').split('?')[0].replace(/\/+$/, '') || '/';
    const meta = await metaFor(p.startsWith('/') ? p : `/${p}`);
    if (meta.redirect) return res.json({ redirect: meta.redirect });
    res.json({ status: meta.status, head: meta.tags, body: meta.body || '' });
  } catch (e) {
    next(e);
  }
}

module.exports = { renderPage, sitemap, robots, llms, renderData };
