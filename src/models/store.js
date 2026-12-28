const mongoose = require('mongoose');
const crypto = require('crypto');
const { Schema } = mongoose;

// Payment methods are data, not code: the admin adds / edits / switches them off in the panel.
//  razorpay = online UPI / cards / netbanking, confirmed automatically
//  manual   = UPI / bank transfer / wallet: buyer pays, enters the reference, admin approves
//  cod      = cash on delivery (paperback only)
const paymentMethodSchema = new Schema(
  {
    type: { type: String, enum: ['razorpay', 'manual', 'cod'], required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    enabled: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    forEbook: { type: Boolean, default: true },
    forPaperback: { type: Boolean, default: true },
    instructions: { type: String, default: '', maxlength: 3000 }, // shown to the buyer (UPI id, bank details…)
    qrImage: { type: String, default: '' },
    upiId: { type: String, default: '', trim: true, maxlength: 80 }, // when set, the order page draws a QR with the exact amount
    upiName: { type: String, default: '', trim: true, maxlength: 60 },
    keyId: { type: String, default: '', trim: true },
    keySecret: { type: String, default: '' }, // never sent back to a browser
    webhookSecret: { type: String, default: '' }, // never sent back to a browser
  },
  { timestamps: true }
);

const orderSchema = new Schema(
  {
    number: { type: Number, unique: true, index: true },
    publicKey: { type: String, default: () => crypto.randomBytes(16).toString('hex') }, // lets the buyer open their order page
    type: { type: String, enum: ['ebook', 'paperback'], required: true },
    book: { type: Schema.Types.ObjectId, ref: 'Book', required: true },
    bookTitle: String,
    bookSlug: String,
    bookCover: String,
    quantity: { type: Number, default: 1, min: 1, max: 20 },
    unitPrice: Number,
    shipping: { type: Number, default: 0 },
    total: Number,
    currency: { type: String, default: 'INR' },
    customer: { name: String, email: String, phone: String },
    address: { line1: String, line2: String, city: String, state: String, pincode: String, country: String, landmark: String },
    method: { type: Schema.Types.ObjectId, ref: 'PaymentMethod' },
    methodName: String,
    methodType: String,
    // pending -> awaiting_verification (manual, reference sent) -> paid | cod_pending | failed
    paymentStatus: { type: String, enum: ['pending', 'awaiting_verification', 'paid', 'cod_pending', 'failed'], default: 'pending' },
    paymentRef: { type: String, default: '' },
    rzpOrderId: { type: String, default: '' },
    rzpPaymentId: { type: String, default: '' },
    paidAt: Date,
    // paperback fulfilment
    status: { type: String, enum: ['new', 'processing', 'shipped', 'delivered', 'cancelled'], default: 'new' },
    courier: { type: String, default: '' },
    trackingNo: { type: String, default: '' },
    trackingUrl: { type: String, default: '' },
    adminNote: { type: String, default: '' },
    // e-book reading access
    accessToken: { type: String, default: () => crypto.randomBytes(24).toString('hex'), index: true },
    devices: { type: [String], default: [] },
    // the buyer's own browser push subscriptions for this order
    pushSubs: { type: [Schema.Types.Mixed], default: [] },
  },
  { timestamps: true }
);

const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 1000 } });
const Counter = mongoose.model('Counter', counterSchema);

const pushSubSchema = new Schema(
  { endpoint: { type: String, unique: true, required: true }, keys: Schema.Types.Mixed, role: { type: String, default: 'admin' }, ua: String },
  { timestamps: true }
);

orderSchema.pre('validate', async function setNumber(next) {
  if (this.number) return next();
  const c = await Counter.findOneAndUpdate({ _id: 'order' }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  this.number = c.seq;
  next();
});

const pageSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, default: '', maxlength: 40000 },
    published: { type: Boolean, default: true },
    inFooter: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = {
  Page: mongoose.model('Page', pageSchema),
  PaymentMethod: mongoose.model('PaymentMethod', paymentMethodSchema),
  Order: mongoose.model('Order', orderSchema),
  PushSub: mongoose.model('PushSub', pushSubSchema),
};
