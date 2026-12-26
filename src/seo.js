// Server-side SEO: the React app is a single page, so search engines and WhatsApp/Facebook
// previews would see an empty page. This injects real <title>, meta, Open Graph and JSON-LD
// into index.html for every public URL before it is sent.
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { Book, Page, Post } = require('./models');
const { getSettings, getAuthor } = require('./routes/public');
const { esc } = require('./util');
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

async function metaFor(pathname) {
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
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Book',
          name: book.title,
          alternativeHeadline: book.subtitle || undefined,
          description: clip(book.description || book.subtitle, 300),
          image: img || undefined,
          inLanguage: book.language,
          isbn: book.isbn || undefined,
          author: { '@type': 'Person', name: authorName },
          url: base.url,
          offers: { '@type': 'Offer', url: book.amazonUrl || base.url, availability: 'https://schema.org/InStock' },
        },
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

  if (pathname.startsWith('/admin')) {
    return { status: 200, tags: headTags({ ...base, title: 'Admin', noindex: true }) };
  }
  return { status: 404, tags: headTags({ ...base, title: `Page not found | ${settings.siteName}`, noindex: true }) };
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
    res.status(status).type('html').send(html.replace('<!--SEO_HEAD-->', tags));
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

async function robots(_req, res, next) {
  try {
    const s = await getSettings();
    res
      .type('text/plain')
      .send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n${s.robotsExtra ? `${s.robotsExtra}\n` : ''}\nSitemap: ${config.siteUrl}/sitemap.xml\n`);
  } catch (e) {
    next(e);
  }
}

module.exports = { renderPage, sitemap, robots };
