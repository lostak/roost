'use strict';
// A made-up commission statement on paper, as a camera sees it, for the phone check: drawn in the page and handed back as a
// JPEG (`await page.evaluate(draw)` gives a data: URL); the same lines for a PDF (pdf()).
const LINES = [['Member Name', 'Policy Number', 'Plan', 'Type', 'Commission'], ['SAMPLE, OLIVE', 'W5550101', 'Wellcare Value Script PDP', 'Renewal', '4.58'], ['DEMO, HENRY', 'W5550102', 'Wellcare Value Script PDP', 'Renewal', '11.25'], ['TESTER, IRIS', 'W5550103', 'Wellcare Value Script PDP', 'New', '109.00'], ['EXAMPLE, BOB', 'W5550104', 'Wellcare Value Script PDP', 'Chargeback', '-54.50'], ['Total', '', '', '', '70.33']];
const X = [60, 200, 310, 480, 560];
function draw(o) {
  const c = document.createElement('canvas'); c.width = 2100; c.height = 1500; const g = c.getContext('2d'), s = 3;
  g.fillStyle = '#5b4a3c'; g.fillRect(0, 0, 2100, 1500); g.translate(1050, 750); g.rotate(1.2 * Math.PI / 180); g.translate(-1000, -690); g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, 2000, 1380); g.fillStyle = '#222'; g.textBaseline = 'top';
  g.font = 'bold 48px sans-serif'; g.fillText('WellCare Commission Statement', 60 * s, 90); g.font = '30px sans-serif'; g.fillText('Payment Date: 01/08/2027', 60 * s, 170);
  o.lines.forEach((r, i) => r.forEach((t, j) => { g.font = (i === 0 || i === o.lines.length - 1 ? 'bold ' : '') + '30px sans-serif'; g.fillText(t, o.x[j] * s, 260 + i * 60); }));
  g.setTransform(1, 0, 0, 1, 0, 0); const d = g.createLinearGradient(0, 0, 2100, 700); d.addColorStop(0, 'rgba(20,14,8,.4)'); d.addColorStop(1, 'rgba(20,14,8,0)'); g.fillStyle = d; g.fillRect(0, 0, 2100, 1500);
  return c.toDataURL('image/jpeg', 0.88);
}
const pdf = () => [{ t: 'WellCare Commission Statement', x: 60, y: 730, size: 14 }, { t: 'Payment Date: 12/11/2026', x: 60, y: 708, size: 9 }, ...LINES.flatMap((r, i) => r.map((t, j) => ({ t, x: X[j], y: 680 - i * 18, size: 9 })).filter(c => c.t))];
module.exports = { draw, pdf, of: { lines: LINES, x: X }, total: 70.33 };
