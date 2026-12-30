// Questions shown on /faq and in the FAQ structured data (AI assistants and Google quote these).
// The owner can edit them in the admin panel; until then these defaults, built from the live settings, are used.
function faqList(s, author = {}) {
  const custom = (s.faqs || []).filter((f) => f.q && f.a);
  if (custom.length) return custom.map((f) => ({ q: f.q, a: f.a }));
  const name = author.name || 'Dr. S. Davidraj';
  const contact = [s.supportEmail && `email ${s.supportEmail}`, s.supportPhone && `phone ${s.supportPhone}`].filter(Boolean).join(' or ');
  return [
    { q: `Who publishes these books?`, a: `${s.siteName} publishes the books of ${name}, in English and Tamil. Every title has its own page with a description, language and price.` },
    { q: 'How do I read an e-book after buying it?', a: 'After your payment is confirmed, the e-book opens in your web browser on this website, on phone, tablet or computer. Login with your email under “My library” to read it again on any device. The e-book is for reading online only: it cannot be downloaded, copied or shared.' },
    { q: 'How can I pay?', a: 'The payment methods that are available are shown at checkout, for example UPI. Pay, then enter the payment (UTR) number from your payment app if asked. Your e-book opens as soon as the payment is confirmed.' },
    { q: 'Can I buy a paperback?', a: s.paperbackOpen ? 'Yes. Choose “Buy paperback” on the book page, enter your delivery address and pay. The paperback is sent by courier and you can follow its status on your order page.' : 'Paperback ordering on this website is coming soon. Many titles are also available as paperbacks on Amazon; the book page shows an Amazon link where it applies.' },
    { q: 'How do I contact the publisher?', a: contact ? `You can reach us by ${contact}. You can also use the contact form on the website.` : 'Use the contact form on the website and we will reply by email.' },
    { q: 'What is your refund policy?', a: 'Please read the Refund and Cancellation page in the footer of the website. If you were charged but could not open your e-book, contact us with your order number and we will help.' },
  ];
}
module.exports = { faqList };
