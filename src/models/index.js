const mongoose = require('mongoose');
const { Schema } = mongoose;

const seo = {
  metaTitle: { type: String, default: '', trim: true, maxlength: 120 },
  metaDescription: { type: String, default: '', trim: true, maxlength: 320 },
  keywords: { type: String, default: '', trim: true, maxlength: 400 },
  ogImage: { type: String, default: '', trim: true },
  noindex: { type: Boolean, default: false },
  focusKeyword: { type: String, default: '', trim: true, maxlength: 80 },
  hashtags: { type: String, default: '', trim: true, maxlength: 400 }, // "#books #tamil" shown on share previews and posts
  canonicalUrl: { type: String, default: '', trim: true, maxlength: 500 },
  ogTitle: { type: String, default: '', trim: true, maxlength: 120 },
  ogDescription: { type: String, default: '', trim: true, maxlength: 320 },
  twitterCard: { type: String, default: '', trim: true, maxlength: 30 }, // '' = automatic
  nofollow: { type: Boolean, default: false },
};

const bookSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 400 },
    slug: { type: String, required: true, unique: true, index: true },
    language: { type: String, default: 'en', trim: true, lowercase: true }, // en, ta, ...
    description: { type: String, default: '', maxlength: 8000 },
    cover: { type: String, default: '' }, // /uploads/xyz.jpg
    amazonUrl: { type: String, default: '', trim: true }, // empty = not on Amazon
    isbn: { type: String, default: '', trim: true },
    order: { type: Number, default: 0, index: true },
    published: { type: Boolean, default: true },
    clicks: { type: Number, default: 0 }, // taps on Buy on Amazon
    ebookPrice: { type: Number, default: 0, min: 0 }, // 0 = no e-book for sale
    paperbackPrice: { type: Number, default: 0, min: 0 }, // 0 = no paperback for sale
    ebookFileId: { type: Schema.Types.ObjectId, default: null }, // PDF stored in MongoDB GridFS, never public
    ebookFileName: { type: String, default: '' },
    ebookPages: { type: Number, default: 0 },
    oldSlugs: { type: [String], default: [], index: true }, // old web addresses redirect to the new one
    seo,
  },
  { timestamps: true }
);

const authorSchema = new Schema(
  {
    key: { type: String, default: 'main', unique: true },
    name: { type: String, default: '' },
    coAuthors: { type: String, default: '' },
    tagline: { type: String, default: '' },
    photo: { type: String, default: '' },
    bio: { type: String, default: '' }, // plain text, blank line = new paragraph
    qualifications: { type: [String], default: [] },
    highlights: { type: [{ label: String, value: String }], default: [] },
    email: { type: String, default: '' },
    socials: {
      website: { type: String, default: '' },
      amazon: { type: String, default: '' },
      facebook: { type: String, default: '' },
      instagram: { type: String, default: '' },
      youtube: { type: String, default: '' },
      twitter: { type: String, default: '' },
      linkedin: { type: String, default: '' },
    },
    seo,
  },
  { timestamps: true }
);

const settingsSchema = new Schema(
  {
    key: { type: String, default: 'main', unique: true },
    siteName: { type: String, default: 'Davidraj International Publications' },
    homeHeading: { type: String, default: 'Better thinking, brighter living.' },
    homeSubheading: { type: String, default: 'Tap a cover to read more and buy it on Amazon.' },
    footerText: { type: String, default: '' },
    authorAmazonUrl: { type: String, default: '' },
    defaultOgImage: { type: String, default: '' },
    twitterHandle: { type: String, default: '' },
    googleVerification: { type: String, default: '' },
    bingVerification: { type: String, default: '' },
    gaId: { type: String, default: '' }, // G-XXXXXXX
    robotsExtra: { type: String, default: '' },
    titleSuffix: { type: String, default: '' }, // e.g. " | Davidraj Publications", added to titles that have none of their own
    defaultKeywords: { type: String, default: '' },
    defaultHashtags: { type: String, default: '' },
    orgLogo: { type: String, default: '' },
    orgLocality: { type: String, default: '' },
    orgCountry: { type: String, default: 'IN' },
    social: {
      facebook: { type: String, default: '' }, instagram: { type: String, default: '' }, youtube: { type: String, default: '' },
      linkedin: { type: String, default: '' }, x: { type: String, default: '' }, whatsapp: { type: String, default: '' }, amazon: { type: String, default: '' },
    },
    faqs: { type: [{ q: { type: String, maxlength: 300 }, a: { type: String, maxlength: 3000 }, _id: false }], default: [] },
    blogTitle: { type: String, default: 'Blog' },
    blogIntro: { type: String, default: '' },
    blogSeo: seo,
    homeSeo: seo,
    // ---- store ----
    storeOpen: { type: Boolean, default: true },
    paperbackOpen: { type: Boolean, default: false }, // false = paperbacks show "coming soon" and cannot be ordered
    currency: { type: String, default: 'INR' },
    currencySymbol: { type: String, default: '₹' },
    shippingFee: { type: Number, default: 0, min: 0 }, // flat courier charge per paperback order
    freeShippingAbove: { type: Number, default: 0, min: 0 }, // 0 = never free
    supportPhone: { type: String, default: '+91 9994401291' },
    supportEmail: { type: String, default: '' },
    adminEmail: { type: String, default: '' }, // gets an email for every new order and every payment waiting for approval (empty = support email)
    maxReaderDevices: { type: Number, default: 2, min: 1 },
    vapidPublic: { type: String, default: '' },
    vapidPrivate: { type: String, default: '' }, // never sent to any browser
    cloudName: { type: String, default: '' },
    cloudApiKey: { type: String, default: '' },
    cloudApiSecret: { type: String, default: '' }, // never sent to any browser
    // ---- email (nodemailer) ----
    smtpHost: { type: String, default: '' },
    smtpPort: { type: Number, default: 587 },
    smtpSecure: { type: Boolean, default: false }, // true for port 465
    smtpUser: { type: String, default: '' },
    smtpPass: { type: String, default: '' }, // never sent to any browser
    smtpFrom: { type: String, default: '' },
  },
  { timestamps: true }
);

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true }
);

const contactSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 4000 },
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// buyers sign in with their email and a one-time code (no password to remember)
const customerSchema = new Schema({ email: { type: String, required: true, unique: true, lowercase: true, trim: true }, lastLogin: Date }, { timestamps: true });
const loginCodeSchema = new Schema({ email: { type: String, required: true, index: true }, codeHash: String, tries: { type: Number, default: 0 }, expiresAt: { type: Date, expires: 0 } });

const postSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, unique: true, index: true },
    excerpt: { type: String, default: '', maxlength: 500 },
    content: { type: String, default: '' }, // sanitised HTML
    cover: { type: String, default: '' },
    coverAlt: { type: String, default: '', maxlength: 200 },
    category: { type: String, default: '', trim: true, maxlength: 60 },
    tags: { type: [String], default: [] },
    author: { type: String, default: '', maxlength: 100 },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
    publishedAt: { type: Date, default: null },
    readMinutes: { type: Number, default: 1 },
    oldSlugs: { type: [String], default: [], index: true },
    seo,
  },
  { timestamps: true }
);

module.exports = {
  Post: mongoose.model('Post', postSchema),
  ...require('./store'),
  Customer: mongoose.model('Customer', customerSchema),
  LoginCode: mongoose.model('LoginCode', loginCodeSchema),
  Contact: mongoose.model('Contact', contactSchema),
  Book: mongoose.model('Book', bookSchema),
  Author: mongoose.model('Author', authorSchema),
  Settings: mongoose.model('Settings', settingsSchema),
  User: mongoose.model('User', userSchema),
};
