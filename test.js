// Esegui con: node test/test.js
const fs = require('fs'), assert = require('assert');
const { parseCircular } = require('../parser.js');
const r = parseCircular(fs.readFileSync(__dirname + '/circolare554.txt', 'utf8'));
console.log(r.number, r.date, '|', r.subject);
console.log('eventi:', r.events.length); r.warnings.forEach(w => console.log('AVVISO:', w));
assert.strictEqual(r.number, '554');
assert.strictEqual(r.date, '2025-04-29');
assert.strictEqual(r.events.length, 21);
assert.deepStrictEqual(r.events[0].labels, ['5A', '5C-D', '5G', '5J']);
assert.deepStrictEqual(r.events[0].classes, ['5A', '5C', '5D', '5G', '5J']);
const ev = (d, s) => r.events.find(e => e.date === d && e.start === s);
assert.deepStrictEqual(ev('2025-05-07', '15:15').labels, ['1B', '3I', '4A']);     // "4\nA" spezzato
assert.deepStrictEqual(ev('2025-05-08', '15:15').classes, ['1F', '2D', '3D', '3K']); // 3D-K
assert.strictEqual(ev('2025-05-08', '18:45').labels[0], '2L');                     // a cavallo di pagina
assert.ok(r.warnings.some(w => w.includes('08/05/24')));                           // anno errato segnalato

// ---- altre circolari (senza tabella) ----
const fx = (n) => parseCircular(fs.readFileSync(__dirname + '/fixtures/' + n, 'utf8'));
const g = fx('gita612.txt');
assert.strictEqual(g.mode, 'testo');
assert.strictEqual(g.events.length, 2);
assert.deepStrictEqual([g.events[0].date, g.events[0].start, g.events[0].end], ['2027-01-08', '08:00', '09:00']); // scadenza autorizzazioni
assert.ok(g.events[0].title.startsWith('Scadenza'));
assert.deepStrictEqual([g.events[1].date, g.events[1].start, g.events[1].end], ['2027-01-15', '07:30', '17:00']);
assert.deepStrictEqual(g.events[1].classes, ['3A', '3B']);                  // il 31 marzo 2025 (ordinanza) viene ignorato
const v = fx('verifica620.txt');
assert.strictEqual(v.events.length, 1);
assert.deepStrictEqual([v.events[0].date, v.events[0].start, v.events[0].end, v.events[0].classes[0]], ['2027-01-19', '09:00', '10:00', '2B']);
const a = fx('avviso630.txt');
assert.strictEqual(a.events.length, 0);
assert.strictEqual(r.mode, 'tabella');
console.log('TUTTI I TEST OK');
