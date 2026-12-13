'use strict';
const crypto = require('crypto');

/** تولید عدد تصادفی قابل‌بازتولید (mulberry32) از seed رشته‌ای. */
function seededRandom(seedString) {
  const h = crypto.createHash('sha256').update(String(seedString)).digest();
  let a = h.readUInt32LE(0);
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

module.exports = { seededRandom, shuffle };
