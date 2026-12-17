/*
 * parser.js - parsing delle circolari basato su regole (nessuna AI).
 * Input: testo grezzo estratto da PDF/DOCX. Output: numero, data, oggetto, eventi, avvisi.
 *
 * Idea chiave: il testo di una tabella PDF perde la struttura (le righe arrivano mescolate),
 * quindi non si ragiona per righe ma per SEQUENZA di token:
 *   DATA -> FASCIA ORARIA -> CLASSI -> FASCIA ORARIA -> CLASSI -> DATA ...
 * Ogni fascia oraria apre un evento e ogni sigla di classe incontrata dopo viene assegnata ad esso.
 */
(function (root) {
  const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const pad = (n) => String(n).padStart(2, '0');
  const fullYear = (y) => (+y < 100 ? 2000 + +y : +y);
  const isoDate = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const valid = (y, m, d) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  };

  // DATA | FASCIA ORARIA | CLASSE (es. 5A, 5C-D, 3D-K; la cifra puo' essere separata dalla lettera da un a capo)
  const TOKEN = new RegExp(
    '(\\d{1,2})\\/(\\d{1,2})\\/(\\d{2,4})' +
      '|(\\d{1,2})[.:](\\d{2})\\s*[-–]\\s*(\\d{1,2})[.:](\\d{2})' +
      '|([1-5])\\s*([A-Z])(?:\\s*[-–]\\s*([A-Z]))?',
    'g'
  );

  // "5C-D" -> ["5C","5D"]; "3D-K" -> ["3D","3K"] (due sezioni abbinate, non un intervallo)
  function expandClass(label) {
    const m = label.match(/^([1-5])([A-Z])(?:-([A-Z]))?$/);
    if (!m) return [label];
    return m[3] ? [m[1] + m[2], m[1] + m[3]] : [m[1] + m[2]];
  }

  function parseSubject(text) {
    const i = text.search(/OGGETTO\s*:/i);
    if (i < 0) return '';
    const lines = text.slice(i).replace(/^OGGETTO\s*:\s*/i, '').split('\n').map((l) => l.trim());
    let out = lines[0] || '';
    for (let k = 1; k < lines.length && k < 4; k++) {
      // l'oggetto continua se la riga dopo inizia in minuscolo o la precedente finisce con - o ,
      if (lines[k] && (/^[a-zàèéìòù]/.test(lines[k]) || /[-,]$/.test(out))) out += ' ' + lines[k];
      else break;
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  const MESI_IT = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];

  // Circolari senza tabella: cerca date e orari scritti nel testo ("il 15 gennaio 2027 ... ore 7.30").
  function parseProse(body, circ, subject, warnings) {
    const cd = Date.UTC(circ.y, circ.m - 1, circ.d);
    const paras = []; let buf = '';
    body.split('\n').forEach((raw) => {            // righe spezzate dal PDF -> paragrafi
      const l = raw.trim();
      if (!l) { if (buf) paras.push(buf); buf = ''; return; }
      if (buf && /^(CIRCOLARE|OGGETTO|Rimini|[-•●])/i.test(l)) { paras.push(buf); buf = ''; }
      buf += (buf ? ' ' : '') + l;
      if (/[.!?:;]$/.test(l)) { paras.push(buf); buf = ''; }
    });
    if (buf) paras.push(buf);
    const mesi = MESI_IT.join('|');
    const out = []; const seen = new Set(); let noTime = false;
    for (const par of paras) {
      const times = [];
      const tre = new RegExp(`(?:\\bore|\\balle|\\bdalle|\\bh)\\s*(\\d{1,2})(?:[.:](\\d{2}))?(?![A-Za-z\\d/])(?!\\s*(?:${mesi}))`, 'gi');
      let t;
      while ((t = tre.exec(par))) { const h = +t[1], mi = t[2] ? +t[2] : 0; if (h < 24 && mi < 60) times.push(`${pad(h)}:${pad(mi)}`); }
      let start = times[0];
      let end = times.length > 1 && times[times.length - 1] > times[0] ? times[times.length - 1] : null;
      if (!start) noTime = true;
      start = start || '08:00';
      if (!end) { const [hh, mm] = start.split(':').map(Number); const tot = Math.min(hh * 60 + mm + 60, 23 * 60 + 59); end = `${pad(Math.floor(tot / 60))}:${pad(tot % 60)}`; }
      const labels = [...new Set(par.match(/\b[1-5][A-Z]\b/g) || [])];
      const dre = new RegExp(`(\\d{1,2})\\/(\\d{1,2})\\/(\\d{2,4})|(\\d{1,2})\\s+(${mesi})(?:\\s+(\\d{4}))?`, 'gi');
      let m;
      while ((m = dre.exec(par))) {
        let d, mo, y;
        if (m[1]) { d = +m[1]; mo = +m[2]; y = fullYear(m[3]); }
        else { d = +m[4]; mo = MESI_IT.indexOf(m[5].toLowerCase()) + 1; y = m[6] ? +m[6] : circ.y; if (!m[6] && Date.UTC(y, mo - 1, d) < cd) y++; }
        if (!valid(y, mo, d) || Date.UTC(y, mo - 1, d) <= cd) continue; // date passate (leggi, ordinanze) o della circolare stessa
        const date = isoDate(y, mo, d);
        if (seen.has(date + start)) continue; seen.add(date + start);
        const dl = /entro|scadenza|termine/i.test(par.slice(Math.max(0, m.index - 40), m.index));
        out.push({ date, start, end, labels, title: (dl ? 'Scadenza: ' : '') + (subject || par.slice(0, 60)), source: 'testo' });
      }
    }
    if (noTime && out.length) warnings.push('Orario non indicato per alcuni eventi: impostato 08:00–09:00. Controllare.');
    return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  }

  function parseCircular(rawText) {
    const text = rawText.replace(/\r/g, '');
    const warnings = [];
    const number = (text.match(/CIRCOLARE\s+N\.?\s*(\d+)/i) || [])[1] || null;
    const subject = parseSubject(text);

    const body = text.split(/\bAllegati\b/)[0]; // dopo "Allegati" non ci sono eventi
    let circDate = null;
    let cur = null; // data corrente
    let slot = null;
    const events = [];

    const flush = () => {
      if (slot && slot.labels.length && slot.date) events.push(slot);
      slot = null;
    };

    let m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(body))) {
      if (m[1]) {
        flush();
        const d = +m[1], mo = +m[2], written = fullYear(m[3]);
        if (!circDate) { // la prima data del documento e' quella della circolare
          if (valid(written, mo, d)) circDate = { y: written, m: mo, d };
          cur = null;
          continue;
        }
        if (!valid(written, mo, d)) { warnings.push(`Data non valida: ${m[0]}`); cur = null; continue; }
        // giorno della settimana scritto subito dopo la data, se presente
        const after = body.slice(TOKEN.lastIndex, TOKEN.lastIndex + 25).toLowerCase();
        const wd = GIORNI.findIndex((g) => after.includes(g));
        let y = written;
        if (wd >= 0 && dow(written, mo, d) !== wd) {
          const fix = [circDate.y, circDate.y + 1].find((c) => valid(c, mo, d) && dow(c, mo, d) === wd);
          if (fix) {
            warnings.push(`Data ${m[0]}: il giorno indicato (${GIORNI[wd]}) corrisponde al ${pad(d)}/${pad(mo)}/${fix}. Corretta automaticamente.`);
            y = fix;
          } else warnings.push(`Data ${m[0]}: non coincide con il giorno indicato (${GIORNI[wd]}).`);
        } else if (wd < 0 && y < circDate.y) {
          warnings.push(`Data ${m[0]}: anno precedente a quello della circolare. Controllare.`);
        }
        cur = { y, m: mo, d };
      } else if (m[4]) {
        flush();
        if (!cur) continue;
        slot = {
          date: isoDate(cur.y, cur.m, cur.d),
          start: `${pad(m[4])}:${m[5]}`,
          end: `${pad(m[6])}:${m[7]}`,
          labels: [],
        };
        if (slot.start >= slot.end) warnings.push(`Fascia oraria incoerente il ${slot.date}: ${slot.start}-${slot.end}`);
      } else if (m[8] && slot) {
        slot.labels.push(m[8] + m[9] + (m[10] ? '-' + m[10] : ''));
      }
    }
    flush();

    let mode = 'tabella';
    if (!events.length && circDate) {
      events.push(...parseProse(body, circDate, subject, warnings));
      if (events.length) { mode = 'testo'; warnings.push('Eventi ricavati dal testo (la circolare non ha una tabella): controllare date e orari.'); }
    }
    events.forEach((e) => {
      e.classes = [...new Set(e.labels.flatMap(expandClass))];
    });

    // Avviso: stessa classe convocata due volte nello stesso giorno
    const seen = {};
    events.forEach((e) => e.classes.forEach((c) => {
      const k = e.date + c;
      if (seen[k]) warnings.push(`La classe ${c} compare due volte il ${e.date}.`);
      seen[k] = 1;
    }));
    if (!events.length) warnings.push('Nessun evento trovato: il testo non contiene tabelle data/orario/classi riconoscibili.');

    return {
      number,
      date: circDate ? isoDate(circDate.y, circDate.m, circDate.d) : null,
      subject,
      mode,
      events,
      warnings,
    };
  }

  const api = { parseCircular, expandClass };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CircularParser = api;
})(typeof self !== 'undefined' ? self : this);
