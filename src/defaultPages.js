// Starting text for the policy pages. The owner edits these in Admin -> Pages.
// {{siteName}}, {{supportPhone}} and {{supportEmail}} are filled in automatically.
const pages = [
  {
    slug: 'terms-and-conditions',
    title: 'Terms & Conditions',
    body: `These terms apply when you use the {{siteName}} website and buy books from us. By placing an order you agree to them.

## About us
{{siteName}} publishes books by Dr. S. Davidraj. Contact: {{supportPhone}} {{supportEmail}}

## Orders and prices
- All prices are shown in Indian Rupees (INR) and include applicable taxes unless stated otherwise.
- Courier charges for paperbacks are shown at checkout before you pay.
- We may cancel an order if a book is unavailable or a price was shown by mistake. You will get a full refund.

## E-books
- An e-book is a licence to read the book for your own personal use. It is not a transfer of ownership or copyright.
- E-books can be read only inside this website after payment. They cannot be downloaded.
- Each purchase can be opened on a limited number of devices. You must not share your reading link, copy, photograph, record, resell or distribute the book or any part of it.
- Each page carries your email address as a watermark. If we find a book has been shared, we may withdraw access without refund.

## Paperbacks
Paperbacks are sent by courier to the address you give us. Please check that your address and phone number are correct. See our Shipping & Delivery page.

## Payments
Payments are taken through secure payment partners, by UPI or bank transfer, or as cash on delivery where offered. We do not store your card details.

## Intellectual property
All books, covers, text and images on this website belong to the author or {{siteName}} and are protected by copyright law.

## Limitation of liability
We try to keep this website available and accurate but cannot promise it will always be error free. Our liability for any order is limited to the amount you paid for it.

## Governing law
These terms are governed by the laws of India. Courts in Tamil Nadu have jurisdiction over any dispute.

## Changes
We may update these terms from time to time. The version on this page is the one that applies.`,
  },
  {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    body: `Your privacy matters to us. This page explains what information {{siteName}} collects and how we use it.

## What we collect
- **Order details:** your name, email address, phone number and, for paperbacks, your delivery address.
- **Payment details:** online payments are handled by our payment partner. We never see or store your card or bank details. For UPI or bank transfers we keep the transaction reference you send us.
- **Messages:** what you write in the contact form.
- **Technical data:** basic information such as your browser type, used to keep the site secure and working.

## How we use it
- To process and deliver your order and to give you access to your e-book.
- To contact you about your order, and to send order updates as notifications if you allow them.
- To prevent fraud and misuse, for example sharing of e-books.
- To meet legal and accounting requirements.

## Notifications
If you tap "Notify me" we send order updates to your browser. You can switch them off at any time in your browser settings.

## Sharing
We share your details only with those who need them to complete your order: our payment partner and the courier company that delivers your paperback. We do not sell your information.

## Keeping data
We keep order records for as long as the law requires for accounting and tax, and delete other information when it is no longer needed.

## Your rights
You can ask to see, correct or delete your personal information by contacting us at {{supportEmail}} {{supportPhone}}.

## Cookies and storage
We store small items in your browser, such as a device ID for the e-book reader and a list of your recent orders, so the site works without a login. We may use Google Analytics to understand how the site is used.

## Changes
We may update this policy. The version on this page is the current one.`,
  },
  {
    slug: 'refund-and-cancellation',
    title: 'Refund & Cancellation Policy',
    body: `We want you to be happy with your purchase. Please read how cancellations and refunds work.

## E-books
- An e-book becomes available to read as soon as your payment is confirmed. Because it is a digital product that cannot be returned, e-books are **not refundable** once opened.
- If you were charged but could not open your e-book, or paid twice by mistake, contact us and we will fix it or refund you in full.

## Paperbacks
- You can cancel an order before it is shipped and get a full refund. After it has shipped it cannot be cancelled.
- If your paperback arrives damaged or is not the book you ordered, tell us within 7 days of delivery with a photo. We will send a replacement or refund you.
- Please refuse delivery or contact us at once if the parcel looks tampered with.

## How refunds are paid
- Online payments are refunded to the original payment method. Refunds usually reach your account in 5 to 7 working days after we approve them.
- UPI or bank transfer payments are refunded to the account you paid from.
- Cash on delivery orders that are refused at the door are not charged.

## How to ask for a refund
Contact us with your order number at {{supportPhone}} {{supportEmail}}. We reply within 2 working days.`,
  },
  {
    slug: 'shipping-and-delivery',
    title: 'Shipping & Delivery',
    body: `This page applies to paperback orders. E-books are delivered instantly online.

## Where we deliver
We ship paperbacks by courier within India. If you would like a book sent abroad, contact us first.

## Delivery time
- Orders are packed within 1 to 3 working days after payment is confirmed (or after we confirm a cash on delivery order).
- Delivery usually takes 3 to 7 working days after dispatch, depending on your location.
- Remote areas can take a little longer.

## Courier charges
Courier charges, if any, are shown at checkout before you pay. Orders above the free-delivery amount shown at checkout are sent free.

## Tracking
When your order ships we add the courier name and tracking number to your order page and, if you allowed notifications, send you an alert. Use "My orders" with your email and order number to see it any time.

## Wrong address or missed delivery
Please give a complete address, pincode and a phone number that is always reachable. If the courier cannot deliver, contact us and we will arrange a second attempt. Extra courier charges may apply for a wrong address.

## Cash on delivery
Where cash on delivery is offered, please keep the exact amount ready for the courier.

## Questions
Call or WhatsApp {{supportPhone}} or write to {{supportEmail}}.`,
  },
  {
    slug: 'contact-us',
    title: 'Contact Us',
    body: `We would love to hear from you, whether it is a question about a book, an order, or a bulk purchase.

## Reach us
- **Phone / WhatsApp:** {{supportPhone}}
- **Email:** {{supportEmail}}
- **Publisher:** {{siteName}}

## Order help
Have your order number ready. You can see the status of any order under "My orders" using your email and order number.

You can also send us a message from the contact form on the About the Author page.`,
  },
];
module.exports = pages;
