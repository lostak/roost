'use strict';
// What a lead says is what Prospects gets: mails from lead companies, web forms, text messages, cards and lists, all made
// up (555-01xx numbers). The same file in Roost and HiStak.
const L = require('../leadread.js');
let n = 0, bad = 0;
const eq = (got, want, what) => { n++; const a = JSON.stringify(got), b = JSON.stringify(want); if (a !== b) { bad++; console.error(`FAIL ${what}\n  got  ${a}\n  want ${b}`); } };
const lead = (name, phone, o) => Object.assign({ name, phone, src: '', via: '', line: '', note: '', dnc: false }, o);
const CASES = [
  ['a lead company\'s mail', `New Lead Alert!\n\nFirst Name: Mary\nLast Name: Sample\nPhone: (303) 555-0142\nEmail: mary.sample@example.com\nCity: Boulder\nState: CO\nZip: 80301\nDate of Birth: 03/14/1962\nInterested In: Medicare Supplement\nSource: Facebook\n\nPlease contact this lead promptly.`,
    [lead('Mary Sample', '3035550142', { src: 'online', via: 'Facebook', line: 'ms', note: 'Boulder, CO 80301 · mary.sample@example.com' })], true],
  ['a web form, answers under their questions', `Your Name *\nbob example\nPhone Number *\n720.555.0117\nMessage\nI want to talk about dental coverage. Mornings are best.`,
    [lead('Bob Example', '7205550117', { line: 'dvh', note: 'I want to talk about dental coverage. Mornings are best.' })]],
  ['all on one line', 'Name: SAMPLE, ANN  Phone: 1-303-555-0188  Best time to call: after 5 PM  Product: Final Expense',
    [lead('Ann Sample', '3035550188', { line: 'life', note: 'Best time: after 5 PM' })]],
  ['two leads in one mail', `Name: Carl Placeholder\nPhone: 303-555-0101\nCampaign: Direct mail October\n\nName: Dora Testperson\nPhone: 303-555-0102\nCampaign: Direct mail October`,
    [lead('Carl Placeholder', '3035550101', { src: 'mail', via: 'Direct mail October' }), lead('Dora Testperson', '3035550102', { src: 'mail', via: 'Direct mail October' })]],
  ['a text message', 'Hi, my name is Ella Sample. My neighbor said you help with Medicare Advantage plans. You can call me at 303 555 0133, thanks!',
    [lead('Ella Sample', '3035550133', { line: 'ma', note: 'My neighbor said you help with Medicare Advantage plans.' })]],
  ['typed in small letters', 'my name is frank example, 303-555-0134', [lead('Frank Example', '3035550134')]],
  ['a signature', `Can you send me a quote for a dental plan?\n\nThanks,\nGrace O'Sample\n(303) 555-0135`, [lead('Grace O\'Sample', '3035550135', { line: 'dvh' })]],
  ['a card', `HENRY J. SAMPLE\nOwner\nSample Plumbing LLC\n12 Example Street\nc: 303.555.0136\nhenry@example.com`, [lead('Henry J. Sample', '3035550136', { note: 'henry@example.com' })]],
  ['a name and a number a line', `Ida Sample 303-555-0151\nJack Example, (303) 555-0152\nSample, Kate - 3035550153 - wants a call Monday`,
    [lead('Ida Sample', '3035550151'), lead('Jack Example', '3035550152'), lead('Kate Sample', '3035550153', { note: 'wants a call Monday' })]],
  ['cards under each other', 'Ann Example\n12 Oak St, Denver, CO 80202\nPhone: 303-555-0181\n\nBob Q. Sample\n9 Pine Ave\nAurora, CO 80010\n(303) 555-0182\n\nLee Tester\n303 555 0183\nlee@example.com',
    [lead('Ann Example', '3035550181', { note: '12 Oak St, Denver, CO 80202' }), lead('Bob Q. Sample', '3035550182', { note: '9 Pine Ave, Aurora, CO 80010' }), lead('Lee Tester', '3035550183', { note: 'lee@example.com' })]],
  ['forms with nothing said', 'Name: Una Sample\nPhone: 303-555-0184\nComments: none\n\nName: Vic Example\nPhone: 303-555-0185\nComments: N/A', [lead('Una Sample', '3035550184'), lead('Vic Example', '3035550185')]],
  ['only names', 'Leo Sample\nMia Example', [lead('Leo Sample', ''), lead('Mia Example', '')]],
  ['a CSV', '\ufefflead_id,first_name,last_name,phone1,phone2,address,city,state,zip,dob,medicare_number,lead_source,do_not_call\r\n1,NINA,SAMPLE,3035550161,3035550162,"5 Main St, Apt 2",Denver,CO,80202-1234,1/2/1961,1EG4-TE5-MK73,Seminar,No\r\n2,Omar,McSample,(303) 555-0163,,,Aurora,CO,80010,,,Google Ads,Yes\r\n',
    [lead('Nina Sample', '3035550161', { src: 'event', via: 'Seminar', note: '5 Main St, Apt 2, Denver, CO 80202 · Also 303-555-0162' }), lead('Omar McSample', '3035550163', { src: 'online', via: 'Google Ads', note: 'Aurora, CO 80010', dnc: true })], true],
  ['tabs, from a spreadsheet', 'Name\tPhone\tNotes\nPat Sample\t303-555-0171\tCall after lunch\nPat Sample\t303-555-0171\tCall after lunch\n\t303-555-0172\t', [lead('Pat Sample', '3035550171', { note: 'Call after lunch' }), lead('', '3035550172')]],
  ['semicolons', 'Name;Phone\n"Sample, Quinn";303-555-0173', [lead('Quinn Sample', '3035550173')]],
  ['a referral', 'Name: Rosa Sample\nPhone: 303-555-0174\nReferred by: referral from IRIS EXAMPLE', [lead('Rosa Sample', '3035550174', { src: 'referral', via: 'Iris Example' })]],
  ['health, age and numbers left out', 'Name: Sam Sample\nPhone: 303-555-0175\nComments: Call in the evening. I have diabetes and take insulin. My number is 1EG4-TE5-MK73. I am 64 years old. Wants to compare plans.',
    [lead('Sam Sample', '3035550175', { note: 'Call in the evening. Wants to compare plans.' })], true],
  ['a number with a wrong length', 'Name: Tess Sample\nPhone: 555-0142', [lead('Tess Sample', '')]],
  ['nothing in it', 'See you at the office tomorrow at 9.', []], ['an order number', 'Your order 1234567890123 shipped. Total $3035550142', []], ['empty', '', []],
];
for (const [what, text, want, priv] of CASES) { const R = L.read(text); eq(R.leads, want, what); eq(R.private, !!priv, `${what}: what was left out is said`); }
for (const [a, b] of [['SAMPLE, MARY A', 'Mary A Sample'], ['mary mcsample', 'Mary McSample'], ['Mrs. Jean O’EXAMPLE', 'Jean O’EXAMPLE'], ['ANNE-MARIE SAMPLE', 'Anne-Marie Sample'], ['John Sample, Jr.', 'John Sample Jr.'], ['123', ''], ['', '']]) eq(L.nameOf(a), b, `name: ${a}`);
// whatever comes in, no birth date, Medicare or Social Security number goes out, and nothing longer than what's kept
const all = JSON.stringify(CASES.map(c => L.read(c[1]).leads)); eq(/1EG4|03\/14|1\/2\/1961|insulin|64/.test(all.replace(/"phone":"\d+"/g, '')), false, 'nothing private in any of them');
const t0 = Date.now(), big = L.read('Name,Phone\n' + Array.from({ length: 5000 }, (_, i) => `Person ${String.fromCharCode(65 + i % 26)}sample,30355${String(10000 + i).slice(-5)}`).join('\n')); eq(big.leads.length > 100, true, 'a long list'); eq(Date.now() - t0 < 4000, true, `quick enough (${Date.now() - t0} ms)`);
for (const s of ['Name: '.repeat(3000), ':'.repeat(5000), 'a, '.repeat(5000), '303-555-01'.repeat(2000), '"'.repeat(3000)]) { const t = Date.now(); L.read(s); eq(Date.now() - t < 3000, true, `odd text doesn't hang it: ${s.slice(0, 10)} (${Date.now() - t} ms)`); }
console.log(`leadread: ${n - bad} checks passed${bad ? `, ${bad} FAILED` : ''}`); if (bad) process.exit(1);
