'use strict';
// A made-up receipt lying on a table, as a camera sees it (a little turned, one side in the shade): drawn in the page,
// handed back as a JPEG. For the phone check: `await page.evaluate(draw, '12/23/2026')` gives a data: URL.
function draw(day) {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 1600; const g = c.getContext('2d');
  g.fillStyle = '#5b4a3c'; g.fillRect(0, 0, 1200, 1600); g.translate(600, 800); g.rotate(2 * Math.PI / 180);
  g.fillStyle = '#fbfaf6'; g.fillRect(-380, -640, 760, 1240); g.fillStyle = '#2b2b2b'; g.font = '30px monospace'; g.textBaseline = 'top';
  const row = (a, b) => (a + ' '.repeat(36)).slice(0, 36 - b.length) + b;
  ['        BLUE SPRUCE CAFE', '   1200 Test Ave, Denver CO', '', row('Server: Kim', 'Table 4'), row(day, '12:41 PM'), '', row('2 Turkey Sandwich', '21.90'), row('1 Iced Tea', '3.25'), row('1 Latte', '4.75'), '',
    row('Subtotal', '29.90'), row('Tax', '2.64'), row('TOTAL', '$32.54'), '', row('VISA ****4242', '32.54'), '', '      Thank you, come again'].forEach((t, i) => g.fillText(t, -325, -560 + i * 58));
  g.setTransform(1, 0, 0, 1, 0, 0); const s = g.createLinearGradient(0, 0, 1200, 500); s.addColorStop(0, 'rgba(20,14,8,.5)'); s.addColorStop(1, 'rgba(20,14,8,0)'); g.fillStyle = s; g.fillRect(0, 0, 1200, 1600);
  return c.toDataURL('image/jpeg', 0.85);
}
module.exports = { draw, says: ['Lunch at Blue Spruce Cafe', '32.54', 'meals'] };
