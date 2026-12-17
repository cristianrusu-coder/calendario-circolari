'use strict';
const $ = (s) => document.querySelector(s);
const K_EV = 'circolari.eventi.v2', K_PROF = 'circolari.profilo.v2';
const MESI = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
const GIORNI = ['domenica','lunedì','martedì','mercoledì','giovedì','venerdì','sabato'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (s) => s.split('-').reverse().join('/');
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };

let events = load(K_EV, []);
let profile = { nome: '', cognome: '', ...load(K_PROF, { role: 'studente', classes: [] }) };
let filter = '', q = '', tipoSel = '', statSel = '';
let pending = null, lastParsed = null;
let view = new Date(); view.setDate(1);
if (events.length) { const [y, m] = events.map((e) => e.date).sort()[0].split('-'); view = new Date(+y, +m - 1, 1); }

/* ---------- Profilo: studente = 1 classe, docente = piu' classi ---------- */
const parseClasses = (txt, role) => {
  const list = [...new Set(txt.toUpperCase().split(/[\s,;]+/).map((c) => c.replace(/-/g, '')).filter(Boolean))];
  return role === 'studente' ? list.slice(0, 1) : list;
};
const mine = () => profile.classes;
// Un evento e' mio se riguarda una delle mie classi, o se non ha classi (impegno personale / generale).
const isMine = (e) => !mine().length || !e.classes.length || e.classes.some((c) => mine().includes(c));
const label = (e) => e.title || e.labels.join(' ');

function renderProfile() {
  const doc = profile.role === 'docente';
  $('#roleS').setAttribute('aria-pressed', !doc);
  $('#roleD').setAttribute('aria-pressed', doc);
  $('#classesLabel').textContent = doc ? 'Le tue classi' : 'La tua classe';
  $('#classes').placeholder = doc ? 'es. 3A, 4C, 5I' : 'es. 5I';
  $('#classes').value = profile.classes.join(', ');
  $('#classesHint').textContent = doc
    ? 'Separa le classi con una virgola. Vengono caricati solo i loro impegni. Vuoto = tutte le classi.'
    : 'Viene caricata solo la tua classe. Vuoto = tutte le classi.';
  $('#nome').value = profile.nome; $('#cognome').value = profile.cognome; renderWho();
}
const fullName = () => `${profile.nome.trim()} ${profile.cognome.trim()}`.trim();
const hasName = () => profile.nome.trim() && profile.cognome.trim();
function renderWho() {
  const parts = [fullName(), profile.role === 'docente' ? 'Docente' : 'Studente', profile.classes.join(' ')].filter(Boolean);
  $('#who').textContent = fullName() || profile.classes.length ? parts.join(' · ') : '';
}
['#nome', '#cognome'].forEach((s) => $(s).addEventListener('input', () => {
  profile = { ...profile, nome: $('#nome').value, cognome: $('#cognome').value };
  store(K_PROF, profile); renderWho();
}));
function setProfile(p) { profile = p; store(K_PROF, profile); filter = ''; renderProfile(); if (lastParsed) showReview(lastParsed.r, lastParsed.name); render(); }
$('#roleS').onclick = () => setProfile({ ...profile, role: 'studente', classes: parseClasses($('#classes').value, 'studente') });
$('#roleD').onclick = () => setProfile({ ...profile, role: 'docente', classes: parseClasses($('#classes').value, 'docente') });
$('#classes').addEventListener('input', () => {
  profile = { ...profile, classes: parseClasses($('#classes').value, profile.role) };
  store(K_PROF, profile); filter = '';
  renderWho();
  if (lastParsed) showReview(lastParsed.r, lastParsed.name);
  render();
});

/* ---------- Lettura file ---------- */
async function readFile(file) {
  const n = file.name.toLowerCase();
  if (n.endsWith('.pdf')) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = '';
    for (let p = 1; p <= pdf.numPages; p++) {
      const c = await (await pdf.getPage(p)).getTextContent();
      text += c.items.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join('') + '\n';
    }
    if (text.replace(/\s/g, '').length < 20) throw new Error('Il PDF non contiene testo selezionabile (scansione). Incolla il testo a mano.');
    return text;
  }
  if (n.endsWith('.docx')) return (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  if (n.endsWith('.txt')) return file.text();
  throw new Error('Formato non supportato. Usa PDF, DOCX o TXT; per le immagini incolla il testo.');
}
const say = (t, err, el = '#msg') => { const m = $(el); m.textContent = t; m.className = 'msg' + (err ? ' err' : ''); };

async function handleFile(file) {
  if (!file) return;
  if (!hasName()) return say('Inserisci nome e cognome nel profilo, poi carica la circolare.', true);
  say('Lettura in corso…');
  try { showReview(CircularParser.parseCircular(await readFile(file)), file.name); }
  catch (e) { say(e.message, true); }
}
$('#file').addEventListener('change', (e) => handleFile(e.target.files[0]));
const drop = $('#drop');
['dragover', 'dragenter'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));
$('#parsePaste').addEventListener('click', () => {
  const t = $('#paste').value.trim();
  if (!hasName()) return say('Inserisci nome e cognome nel profilo, poi carica la circolare.', true);
  if (!t) return say('Incolla prima il testo della circolare.', true);
  showReview(CircularParser.parseCircular(t), 'testo incollato');
});

/* ---------- Revisione: si caricano solo gli eventi delle mie classi ---------- */
function showReview(r, name) {
  lastParsed = { r, name };
  const total = r.events.length;
  const shown = r.events.filter(isMine);
  pending = { ...r, events: shown };
  const who = mine().join(' ');
  $('#review').hidden = false; say('');
  $('#reviewSummary').textContent = !total ? `Nessun evento trovato in ${name}.`
    : !shown.length ? `Nessun evento per ${who} in questa circolare (${total} eventi per altre classi).`
    : `Circolare ${r.number || '(numero non trovato)'}${r.date ? ' del ' + fmt(r.date) : ''}: ` +
      (mine().length ? `${shown.length} eventi per ${who} (su ${total} nella circolare).` : `${total} eventi trovati in ${name}.`);
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#reviewTable').innerHTML = '<tr><th>Data</th><th>Orario</th><th>Classi</th></tr>' +
    shown.map((e) => `<tr><td>${fmt(e.date)}</td><td>${e.start}–${e.end}</td><td>${esc(e.labels.join(', '))}</td></tr>`).join('');
  $('#confirm').disabled = !shown.length;
  $('#saveNote').hidden = total > 0;
}
$('#cancel').onclick = () => { pending = lastParsed = null; $('#review').hidden = true; };
$('#saveNote').onclick = () => {
  if (!lastParsed) return;
  const r = lastParsed.r, num = r.number || 'n.d.', id = `${num}-nota`;
  events = events.filter((e) => e.id !== id).concat({ id, circ: num, title: r.subject || `Circolare ${num}`, subject: r.subject || '', date: '', start: '', end: '', labels: [], classes: [] });
  store(K_EV, events); pending = lastParsed = null; $('#review').hidden = true;
  say('Avviso salvato senza scadenza.'); render();
};
$('#confirm').onclick = () => {
  if (!pending) return;
  const num = pending.number || 'n.d.';
  const old = Object.fromEntries(events.filter((e) => e.circ === num).map((e) => [e.id, e]));
  const fresh = new Map(); // id stabile (circolare+data+ora): ricaricare la stessa circolare non crea doppioni
  pending.events.forEach((e) => { const id = `${num}-${e.date}-${e.start}`; fresh.set(id, { ...e, id, circ: num, subject: pending.subject, done: old[id]?.done, imp: old[id]?.imp }); });
  events = events.filter((e) => e.circ !== num).concat([...fresh.values()]);
  store(K_EV, events);
  const first = pending.events.map((e) => e.date).sort()[0];
  if (first) { const [y, m] = first.split('-'); view = new Date(+y, +m - 1, 1); }
  pending = lastParsed = null; $('#review').hidden = true;
  say('Eventi aggiunti al calendario.');
  render();
};

/* ---------- Impegni manuali ---------- */
$('#mAdd').onclick = () => {
  const title = $('#mTitle').value.trim(), date = $('#mDate').value, start = $('#mStart').value, end = $('#mEnd').value;
  const cls = $('#mClass').value.toUpperCase().replace(/[\s-]/g, '');
  if (!title) return say('Scrivi un titolo.', true, '#mMsg');
  if (date && (!start || !end)) return say('Indica orario di inizio e fine.', true, '#mMsg');
  if (date && start >= end) return say("L'orario di fine deve essere dopo l'inizio.", true, '#mMsg');
  events.push({ id: 'm-' + Date.now(), circ: 'manuale', title, date, start: date ? start : '', end: date ? end : '', labels: cls ? [cls] : [], classes: cls ? [cls] : [], subject: '', tipo: $('#mTipo').value, imp: $('#mImp').checked });
  store(K_EV, events);
  if (date) { const [y, m] = date.split('-'); view = new Date(+y, +m - 1, 1); }
  $('#mTitle').value = ''; $('#mImp').checked = false;
  say(date ? 'Impegno aggiunto.' : 'Avviso senza scadenza aggiunto.', false, '#mMsg'); render();
};

/* ---------- Calendario ---------- */
/* ---------- Tipi di impegno e ricerca (regole sul testo, niente AI) ---------- */
const TIPI = [
  ['verifica', /verific|compit|interrogazion|prova scritta|prova orale/i],
  ['voti', /\bvot[oi]\b|scrutin|pagell|valutazion/i],
  ['uscita', /uscit|gita|visita guidat|viaggio d|trasferta|spettacolo|teatro|cinema/i],
  ['consiglio', /consigl\w* di classe|collegio|dipartiment/i],
];
const TIPO_NOME = { verifica: 'Verifica', voti: 'Voti', uscita: 'Uscita', consiglio: 'Consiglio', altro: 'Altro' };
const CHIPS = [['', 'Tutti'], ['verifica', 'Verifiche'], ['voti', 'Voti'], ['uscita', 'Uscite'], ['consiglio', 'Consigli'], ['altro', 'Altro']];
const tipoOf = (e) => e.tipo || (TIPI.find(([, re]) => re.test(`${e.title || ''} ${e.subject || ''}`)) || ['altro'])[0];
// "verifiche" -> "verific", "uscite" -> "uscit": cosi' plurale e singolare si trovano a vicenda
const stem = (t) => (t.length > 3 ? t.replace(/[aeiou]+$/, '').replace(/h$/, '') : t);
const haystack = (e) => [label(e), e.subject, e.circ, TIPO_NOME[tipoOf(e)], e.classes.join(' '), fmt(e.date), MESI[+e.date.slice(5, 7) - 1], STATO[statoOf(e)]]
  .join(' ').toLowerCase();
const matchesQ = (e) => !q.trim() || q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => haystack(e).includes(stem(t)));
/* ---------- Stato e colori ---------- */
const STATO = { urgente: 'Importante', dafare: 'Da fare', senza: 'Senza scadenza', fatto: 'Fatto' };
const STAT_CHIPS = [['', 'Tutti'], ['urgente', 'Importanti'], ['dafare', 'Da fare'], ['senza', 'Senza scadenza'], ['fatto', 'Fatti']];
function dayDiff(e) {
  if (!e.date) return null;
  const [y, m, d] = e.date.split('-').map(Number), t = new Date();
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5);
}
function statoOf(e) {
  if (e.done) return 'fatto';
  if (!e.date) return 'senza';
  const dd = dayDiff(e);
  return e.imp || ['verifica', 'voti'].includes(tipoOf(e)) || (dd >= 0 && dd <= 2) ? 'urgente' : 'dafare';
}
const visible = () => events.filter(isMine).filter((e) => !filter || e.classes.includes(filter))
  .filter((e) => !tipoSel || tipoOf(e) === tipoSel).filter((e) => !statSel || statoOf(e) === statSel).filter(matchesQ);

function render() {
  $('#tipi').innerHTML = CHIPS.map(([v, n]) => `<button type="button" class="chip-btn" data-t="${v}" aria-pressed="${tipoSel === v}">${n}</button>`).join('');
  $('#stati').innerHTML = STAT_CHIPS.map(([v, n]) => `<button type="button" class="chip-btn st-${v || 'tutti'} s-${v}" data-s="${v}" aria-pressed="${statSel === v}">${n}</button>`).join('');
  $('#monthLabel').textContent = `${MESI[view.getMonth()]} ${view.getFullYear()}`;
  const classes = [...new Set(events.filter(isMine).flatMap((e) => e.classes))].sort();
  $('#filter').innerHTML = `<option value="">${classes.length > 1 ? 'Tutte le mie classi' : 'Tutti gli impegni'}</option>` +
    classes.map((c) => `<option ${c === filter ? 'selected' : ''}>${c}</option>`).join('');

  const byDay = {};
  visible().filter((e) => e.date).forEach((e) => (byDay[e.date] = byDay[e.date] || []).push(e));
  Object.values(byDay).forEach((a) => a.sort((x, y) => x.start.localeCompare(y.start)));

  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  let html = ['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((d) => `<div class="dow">${d}</div>`).join('');
  const todayIso = iso(new Date());
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    if (i >= 35 && d.getMonth() !== view.getMonth()) break;
    const list = byDay[iso(d)] || [];
    html += `<div class="day${d.getMonth() !== view.getMonth() ? ' out' : ''}${iso(d) === todayIso ? ' today' : ''}" role="gridcell"><span class="n">${d.getDate()}</span>` +
      list.slice(0, 3).map((e) => `<span class="chip s-${statoOf(e)}" title="${esc(e.start + ' ' + label(e))}">${e.start} ${esc(label(e))}</span>`).join('') +
      (list.length > 3 ? `<span class="more">+${list.length - 3}</span>` : '') + '</div>';
  }
  $('#grid').innerHTML = html;

  const ym = `${view.getFullYear()}-${pad(view.getMonth() + 1)}`;
  const days = Object.keys(byDay).filter((d) => d.startsWith(ym)).sort();
  const row = (e) => {
    const st = statoOf(e), dd = dayDiff(e), id = esc(e.id);
    return `<div class="e s-${st}${dd !== null && dd < 0 && !e.done ? ' past' : ''}"><span>${e.date ? e.start + '–' + e.end : '—'}</span>` +
      `<span>${esc(label(e))}<br><small><b class="badge s-${st}">${STATO[st]}</b> ${TIPO_NOME[tipoOf(e)]} · ${e.circ === 'manuale' ? 'Impegno personale' : 'Circolare ' + esc(e.circ) + ': ' + esc(e.subject || '')}</small></span>` +
      `<span class="acts"><button type="button" class="link" data-act="done" data-id="${id}">${e.done ? 'Da fare' : 'Segna fatto'}</button>` +
      `<button type="button" class="link" data-act="imp" data-id="${id}">${e.imp ? 'Non importante' : 'Importante'}</button>` +
      `<button type="button" class="link del" data-act="del" data-id="${id}" aria-label="Elimina ${esc(label(e))}">Elimina</button></span></div>`;
  };
  const undated = visible().filter((e) => !e.date);
  const filtered = q || tipoSel || statSel || filter;
  $('#agenda').innerHTML = (days.length ? days.map((d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return `<div class="d">${GIORNI[new Date(y, m - 1, dd).getDay()]} ${dd}</div>` + byDay[d].map(row).join('');
  }).join('') : `<p class="muted">${filtered ? 'Nessun impegno trovato con questi filtri in questo mese.' : 'Nessun impegno in questo mese. Carica una circolare o aggiungi un impegno.'}</p>`) +
    (undated.length ? '<div class="d">Senza scadenza</div>' + undated.map(row).join('') : '');
}
$('#agenda').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-act]'); if (!b) return;
  const e = events.find((x) => x.id === b.dataset.id); if (!e) return;
  if (b.dataset.act === 'del') events = events.filter((x) => x !== e);
  else if (b.dataset.act === 'done') e.done = !e.done;
  else e.imp = !e.imp;
  store(K_EV, events); render();
});
$('#stati').addEventListener('click', (ev) => { const b = ev.target.closest('.chip-btn'); if (b) { statSel = b.dataset.s; render(); } });
$('#prev').onclick = () => { view.setMonth(view.getMonth() - 1); render(); };
$('#next').onclick = () => { view.setMonth(view.getMonth() + 1); render(); };
$('#today').onclick = () => { view = new Date(); view.setDate(1); render(); };
$('#q').addEventListener('input', (e) => { q = e.target.value; render(); });
$('#tipi').addEventListener('click', (e) => { const b = e.target.closest('.chip-btn'); if (b) { tipoSel = b.dataset.t; render(); } });
$('#filter').onchange = (e) => { filter = e.target.value; render(); };
$('#clear').onclick = () => {
  const b = $('#clear');
  if (b.dataset.sure) { events = []; store(K_EV, events); delete b.dataset.sure; b.textContent = 'Cancella tutti gli eventi salvati'; render(); }
  else { b.dataset.sure = 1; b.textContent = 'Sicuro? Tocca di nuovo per cancellare tutto'; }
};

/* ---------- Esportazione .ics (solo gli eventi visibili) ---------- */
$('#ics').onclick = () => {
  const evs = visible().filter((e) => e.date);
  if (!evs.length) return say('Non ci sono eventi da esportare.', true);
  const t = (d, h) => d.replace(/-/g, '') + 'T' + h.replace(':', '') + '00';
  const x = (s) => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Circolari ITT Rimini//IT', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${fullName() || 'Circolari'}`];
  evs.forEach((e) => lines.push('BEGIN:VEVENT', `UID:${e.id}-${e.date}-${e.start}@circolari`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=Europe/Rome:${t(e.date, e.start)}`, `DTEND;TZID=Europe/Rome:${t(e.date, e.end)}`,
    `SUMMARY:${x(e.title || (/consigl\w* di classe/i.test(e.subject || '') ? 'Consiglio di classe ' : 'Impegno ') + e.labels.join(' '))}`,
    `DESCRIPTION:${x(e.circ === 'manuale' ? 'Impegno personale' : 'Circolare ' + e.circ + ': ' + (e.subject || ''))}`, 'END:VEVENT'));
  lines.push('END:VCALENDAR');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  a.download = 'calendario' + (fullName() ? '-' + fullName().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') : '') + '.ics'; a.click(); URL.revokeObjectURL(a.href);
};

/* ---------- Avvisi (solo quando l'app e' aperta) ---------- */
const K_N = 'circolari.avvisi.v1', K_DONE = 'circolari.avvisati.v1';
let avvisi = load(K_N, false);
function renderAvvisi() { $('#notif').textContent = 'Avvisi: ' + (avvisi ? 'sì' : 'no'); $('#notif').setAttribute('aria-pressed', avvisi); }
async function notify(title, body) {
  try { const reg = await navigator.serviceWorker.ready; await reg.showNotification(title, { body, icon: 'icons/icon-192.png' }); }
  catch (_) { new Notification(title, { body, icon: 'icons/icon-192.png' }); }
}
function checkAvvisi() {
  if (!avvisi || !('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date(), today = iso(now), tomorrow = iso(new Date(now.getTime() + 864e5));
  const done = load(K_DONE, []);
  const due = events.filter(isMine).filter((e) => !e.done && [today, tomorrow].includes(e.date) && !done.includes(e.id + e.date));
  due.forEach((e) => { notify(e.date === today ? 'Oggi' : 'Domani', `${e.start} ${label(e)}`); done.push(e.id + e.date); });
  if (due.length) store(K_DONE, done);
}
$('#notif').onclick = async () => {
  if (!('Notification' in window)) return say('Questo browser non supporta le notifiche.', true);
  if (!avvisi && (await Notification.requestPermission()) !== 'granted') return say('Permesso negato: abilita le notifiche nelle impostazioni del browser.', true);
  avvisi = !avvisi; store(K_N, avvisi); renderAvvisi(); checkAvvisi();
};
setInterval(checkAvvisi, 30 * 60 * 1000);

renderProfile(); renderAvvisi(); render(); checkAvvisi();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
