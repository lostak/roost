'use strict';
// A made-up 1099-NEC (the layout of 2025) lying on a table, as a camera sees it: drawn in the page, handed back as a JPEG.
// For the phone check: `await page.evaluate(draw, ['DEMO INSURANCE COMPANY', '4,321.09', 2025])` gives a data: URL.
function draw([payer, amount, year]) {
  const c = document.createElement('canvas'); c.width = 2000; c.height = 1500; const g = c.getContext('2d');
  g.fillStyle = '#5b4a3c'; g.fillRect(0, 0, 2000, 1500); g.translate(1000, 750); g.rotate(1.5 * Math.PI / 180); g.scale(2.3, 2.3); g.translate(-375, -200);
  g.fillStyle = '#fbfbf8'; g.fillRect(-30, -30, 810, 460); g.fillStyle = '#222'; g.strokeStyle = '#333'; g.textBaseline = 'top';
  const box = (x, y, w, h, label, value) => { g.strokeRect(x, y, w, h); g.font = '11px sans-serif'; label.split('\n').forEach((t, i) => g.fillText(t, x + 5, y + 4 + i * 13)); g.font = '16px monospace'; (value || '').split('\n').forEach((t, i) => g.fillText(t, x + 5, y + 8 + (label.split('\n').length) * 13 + i * 18)); };
  box(0, 0, 380, 120, 'PAYER’S name, street address, city or town, state or province, country, ZIP\nor foreign postal code, and telephone no.', payer + '\n100 TEST STREET\nDENVER CO 80202');
  box(380, 0, 130, 120, 'OMB No. 1545-0116\n\nForm 1099-NEC\n(Rev. January 2024)\n\nFor calendar year', String(year)); g.font = 'bold 22px sans-serif'; g.fillText('Nonemployee', 530, 20); g.fillText('Compensation', 530, 46);
  box(0, 120, 190, 50, 'PAYER’S TIN', '00-0000000'); box(190, 120, 190, 50, 'RECIPIENT’S TIN', 'XXX-XX-0000'); box(380, 120, 260, 50, '1 Nonemployee compensation', '$   ' + amount); box(640, 120, 110, 260, 'Copy B\nFor Recipient');
  box(0, 170, 380, 60, 'RECIPIENT’S name', 'PAT SAMPLE'); box(380, 170, 260, 60, '2 Payer made direct sales totaling $5,000 or\nmore of consumer products to recipient'); box(0, 230, 380, 75, 'Street address (including apt. no.)', '200 SAMPLE AVE'); box(380, 230, 260, 75, '4 Federal income tax withheld', '$');
  box(0, 305, 380, 75, 'City or town, state or province, country, and ZIP or foreign postal code', 'DENVER CO 80203'); box(380, 305, 130, 75, '5 State tax withheld', '$'); box(510, 305, 130, 75, '7 State income', '$ ' + amount);
  return c.toDataURL('image/jpeg', 0.85);
}
module.exports = { draw };
