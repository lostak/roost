// What time it is where somebody lives, before they are called: a sales call may be made from 8 AM to 9 PM on their clock, not
// on the agent's (47 CFR 64.1200(c)(1)), and a client is glad of the same. Worked out from the ZIP code of their address, else
// from the area code of their phone number, which a cell phone keeps when it moves: the words say which of the two it was.
// Nothing is looked up online. The same file in Roost and HiStak (test/theirtime.test.js checks it).
//
//   TheirTime.zones({ addr, phone })  '' (not known), or a key such as 'h:P' (home, Pacific) or 'n:CM' (their number: Central or
//                                     Mountain, where one area code or ZIP code lies in two)
//   TheirTime.look(key, now, here)    null, or { ok, state, times, line, zone, by }: state early | late | latish | off | same
//         here  the agent's own time zone (the device's when left out); same: their clock says what the agent's says
//
// Made from two public lists of ZIP codes and Google's list of area codes, held against each other county by county (Jan 2027).
// A new area code is in the same zone as the one it was laid over: until it is added here nothing is said for it.
(function (factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else window.TheirTime = api;
})(function () {
  'use strict';

  const ZONE = { E: 'America/New_York', C: 'America/Chicago', M: 'America/Denver', Z: 'America/Phoenix', P: 'America/Los_Angeles', A: 'America/Anchorage', H: 'Pacific/Honolulu', R: 'America/Puerto_Rico' };
  const NAME = { E: 'Eastern', C: 'Central', M: 'Mountain', Z: 'Arizona', P: 'Pacific', A: 'Alaska', H: 'Hawaii', R: 'Atlantic' };
  const OPEN = 8 * 60, CLOSE = 21 * 60, LATISH = 20 * 60;   // minutes of the day: 8 AM, 9 PM, and 8 PM, where some states stop
  // The first three digits of a ZIP code, each run up to the next one
  const ZIP3 = '005E 006R 010E 324C 326E 350C 373E 375C 376E 380C 398E 420C 425E 427C 430E 463C 465E 476C 478E 500C 569E 570C 576M 580C 586M 587C 590M 600C 691M 692C ' +
    '693M 700C 799M 835P 836M 838P 840M 850Z 865M 889P 967H 970P 979M 980P 995A';
  // ZIP codes in another zone than the rest of their three digits
  const ZIP5 = '32456-57E 37301C 37305-06C 37313C 37318C 37324C 37327-28C 37330C 37334-35C 37338-40C 37342C 37345-49C 37352C 37355-60C 37365-67C 37374-76C 37378C ' +
    '37380C 37382-83C 37387-89C 37394-98C 37723C 40111-15C 40119C 40140C 40143-46C 40152-53C 40170-71C 40176C 40178C 42602-29C 42642C 42701-02E 42716E ' +
    '42718-19E 42724E 42732-40E 42748E 42758E 42776E 42784-88E 46531-34C 46968C 47514-15C 47520C 47523C 47525C 47531C 47536-37C 47550-52C 47556C 47574C ' +
    '47576-77C 47579C 47586-88C 47922C 47943C 47948C 47951C 47963-64C 47977-78C 49801-02C 49812C 49815C 49821C 49831C 49834C 49845-48C 49852C 49858C 49863C ' +
    '49870C 49873-77C 49881C 49886-87C 49892-93C 49896C 49902-03C 49911C 49915C 49920C 49927C 49935-38C 49947C 49959C 49964C 49968-69C 57521M 57537M 57543M ' +
    '57547M 57551-53M 57567M 57574M 57577M 57601C 57631-32C 57646-48C 58528CM 58529M 58533M 58538CM 58562M 58564M 58568CM 58569M 58631C 58638C 67733M ' +
    '67735M 67741M 67758-62M 67836M 67857M 67878-79M 69021M 69023M 69027M 69030M 69033M 69037M 69041M 69045M 69101-20C 69123C 69130C 69132C 69135-38C ' +
    '69142-43C 69151C 69157C 69161C 69163-67C 69169-71C 69211M 69216M 69218-19M 79821M 79835-39M 79847M 79849-51M 79853M 79942C 83522M 83547M 83549M 86003M ' +
    '86016M 86020M 86031M 86033M 86035M 86040M 86044M 86053-54M 86502Z 86512Z 86555Z 97904-05P 97907P 99546-47H';
  const AREAS = {
    E: '201 202 203 207 212 215 216 220 223 226 227 229 231 234 239 240 242 248 249 252 260 263 267 269 272 273 276 283 289 301 302 304 305 313 315 317 321 ' +
      '324 326 329 330 332 336 339 343 347 351 352 354 363 364 365 367 380 382 386 401 404 407 410 412 413 416 419 434 437 438 440 443 445 448 450 463 468 ' +
      '470 472 475 478 484 502 508 513 514 516 517 518 519 540 548 551 561 567 570 571 579 581 582 585 586 603 607 609 610 613 614 616 617 631 640 645 646 ' +
      '647 649 656 667 678 680 681 683 686 703 704 705 706 716 717 718 724 727 728 732 734 740 742 743 753 754 757 762 765 770 771 772 774 781 786 802 803 ' +
      '804 810 813 814 819 821 826 828 835 838 839 843 845 848 854 856 857 859 860 862 863 864 865 873 878 904 905 908 910 912 914 917 919 929 930 934 937 ' +
      '941 942 943 947 948 954 959 973 978 980 984 989',
    C: '205 210 214 217 218 224 225 228 235 251 254 256 262 274 281 309 312 314 316 318 319 320 325 327 331 334 337 346 353 361 402 405 409 414 417 430 432 ' +
      '447 464 469 479 501 504 507 512 515 531 534 539 557 563 572 573 580 601 608 612 615 618 629 630 636 641 651 659 660 662 682 689 708 712 713 715 726 ' +
      '730 731 737 763 769 773 779 806 815 816 817 830 832 847 870 872 901 903 913 918 920 931 936 938 940 945 952 956 972 975 979 985',
    P: '206 209 213 253 279 310 323 341 350 360 369 408 415 424 425 442 458 503 509 510 530 559 562 564 619 626 628 650 657 661 669 702 707 714 725 738 747 ' +
      '760 805 818 820 831 840 858 909 916 925 949 951 971',
    R: '246 264 268 284 340 473 664 721 758 767 784 787 809 829 849 868 869 939',
    M: '303 307 385 406 435 505 575 719 720 748 801 915 970 983',
    Z: '236 257 480 520 602 604 623 672 778',
    CE: '219 270 423 574 606 812 850 906',
    CM: '308 605 620 701 785',
    MP: '208 541 775 986',
    H: '808',
    A: '907',
    MZ: '928' };

  const starts = ZIP3.split(' ').map(x => [+x.slice(0, 3), x.slice(3)]), odd = new Map(), area = new Map();
  for (const x of ZIP5.split(' ')) { const m = /^(\d{5})(?:-(\d{2}))?([A-Z]+)$/.exec(x), a = +m[1], b = m[2] ? Math.floor(a / 100) * 100 + +m[2] : a; for (let z = a; z <= b; z++) odd.set(z, m[3]); }
  for (const k of Object.keys(AREAS)) for (const a of AREAS[k].split(' ')) area.set(a, k);

  function byZip(zip) {
    const z = String(zip || ''); if (!/^\d{5}$/.test(z)) return ''; const n = +z, p = Math.floor(n / 100);
    if (p < 5 || p === 969 || p === 888 || n === 96799 || (p >= 90 && p <= 98) || p === 340 || (p >= 962 && p <= 966)) return '';   // not in use, Guam, Samoa, the forces abroad
    if (odd.has(n)) return odd.get(n); let k = ''; for (const s of starts) { if (s[0] > p) break; k = s[1]; } return k;
  }
  function byPhone(phone) { const d = String(phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? area.get(d.slice(0, 3)) || '' : ''; }
  function zones(who) {
    const w = who || {}, m = /\b(\d{5})(?:-\d{4})?\s*$/.exec(String(w.addr || '')), h = m ? byZip(m[1]) : ''; if (h) return 'h:' + h;
    const n = byPhone(w.phone); return n ? 'n:' + n : '';
  }

  // The states by name or by their two letters, with the zone most of each is in first; where a second one is more than a few towns, both
  const STATES = { Alabama: 'AL C', Alaska: 'AK A', Arizona: 'AZ Z', Arkansas: 'AR C', California: 'CA P', Colorado: 'CO M', Connecticut: 'CT E', Delaware: 'DE E', 'District of Columbia': 'DC E', Florida: 'FL EC', Georgia: 'GA E', Hawaii: 'HI H',
    Idaho: 'ID MP', Illinois: 'IL C', Indiana: 'IN EC', Iowa: 'IA C', Kansas: 'KS CM', Kentucky: 'KY EC', Louisiana: 'LA C', Maine: 'ME E', Maryland: 'MD E', Massachusetts: 'MA E', Michigan: 'MI EC', Minnesota: 'MN C', Mississippi: 'MS C',
    Missouri: 'MO C', Montana: 'MT M', Nebraska: 'NE CM', Nevada: 'NV P', 'New Hampshire': 'NH E', 'New Jersey': 'NJ E', 'New Mexico': 'NM M', 'New York': 'NY E', 'North Carolina': 'NC E', 'North Dakota': 'ND CM', Ohio: 'OH E', Oklahoma: 'OK C',
    Oregon: 'OR PM', Pennsylvania: 'PA E', 'Puerto Rico': 'PR R', 'Rhode Island': 'RI E', 'South Carolina': 'SC E', 'South Dakota': 'SD CM', Tennessee: 'TN CE', Texas: 'TX CM', Utah: 'UT M', Vermont: 'VT E', Virginia: 'VA E', Washington: 'WA P', 'West Virginia': 'WV E', Wisconsin: 'WI C', Wyoming: 'WY M' };
  // what a state is called and where its clock stands now; the two letters only when typed as such a word ("TX", not "or", "in", "me")
  function inState(name, now) {
    const w = String(name || '').trim().toLowerCase().replace(/^(?:the )?state of /, '').replace(/ state$/, ''), n = Object.keys(STATES).find(k => k.toLowerCase() === w) || (/^[a-z]{2}$/.test(w) && !/^(?:in|or|me|hi|ok|oh|ma|pa|la|al|id|de|co)$/.test(w) ? Object.keys(STATES).find(k => STATES[k].slice(0, 2).toLowerCase() === w) : null); if (!n) return null;
    const r = look('h:' + STATES[n].slice(3), now); return r && { ...r, name: n };
  }

  const fmts = new Map();
  function minutes(tz, now) {   // the minutes of the day it is there
    let f = fmts.get(tz); if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }); fmts.set(tz, f); }
    const o = {}; for (const p of f.formatToParts(now)) o[p.type] = +p.value; return (o.hour % 24) * 60 + o.minute;
  }
  const clock = (m, bare) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')}${bare ? '' : m < 720 ? ' AM' : ' PM'}`;
  function look(key, now, here) {
    const k = /^([hn]):([A-Z]+)$/.exec(String(key || '')); if (!k) return null; const t = now || new Date();
    const at = [...new Set(k[2].split('').filter(z => ZONE[z]).map(z => minutes(ZONE[z], t)))].sort((a, b) => a - b); if (!at.length) return null;
    if (at.length > 1 && at[at.length - 1] - at[0] > 720) at.push(at.shift());   // either side of midnight: 11:30 PM or 12:30 AM
    // where it may be one of two times, the one that says "do not call" decides
    const early = at.some(m => m < OPEN), late = at.some(m => m >= CLOSE), latish = at.some(m => m >= LATISH), mine = minutes(here || '', t);
    const state = late ? 'late' : early ? (at.every(m => m < 300) ? 'late' : 'early') : latish ? 'latish' : at.length === 1 && at[0] === mine ? 'same' : 'off';
    const half = at.map(m => (m < 720 ? 'AM' : 'PM')), times = at.map(m => clock(m)), say = at.map((m, i) => clock(m, i < at.length - 1 && half[i] === half[i + 1])).join(' or ');
    const where = k[1] === 'h' ? 'where they live' : 'where their number is from';
    return { ok: state !== 'late' && state !== 'early', state, times, zone: k[2].split('').map(z => NAME[z]).join(' or '), by: k[1] === 'h' ? 'address' : 'phone number', line: `${say} ${where}${state === 'early' ? ': too early to call' : state === 'late' ? ': too late to call' : state === 'latish' ? ': some states stop sales calls at 8' : ''}` };
  }

  return { zones, look, byZip, byPhone, inState, STATES, ZONE };
});
