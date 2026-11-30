// Wortkarten: same rules as the iOS version.
const MAX_ATTEMPTS = 5;
// Open chapters per part: 1 = textbook glossary, 2 = extra phrases/sentences.
const OPEN = { 1: 7, 2: 0 };
const isOpen = c => c && c.ch <= (OPEN[c.part] || 0);
const SAVE_KEY = 'wortkarten.state.v1';
const $ = id => document.getElementById(id);

// Only technical differences are ignored: extra spaces, final . ! ? …,
// typographic apostrophes and dashes. German: case, articles, umlauts, ß stay strict.
function normalize(s) {
  let t = s.replace(/[\u2019\u2018\u02BC\u00B4]/g, "'").replace(/[\u2013\u2014]/g, '-').replace(/\u00A0/g, ' ');
  t = t.trim().split(/\s+/).join(' ');
  while (t && '.!?… '.includes(t[t.length - 1])) t = t.slice(0, -1);
  return t.trim();
}

let cards = [], byId = {}, deIndex = {}, ruIndex = {};
const ruKey = (r, hint) => normalize(r).toLowerCase().replace(/ё/g, 'е') + '|' + (hint || '');

// All cards are indexed (so answer checking sees every variant), only open chapters are shown.
function buildDeck(list) {
  cards = list.filter(isOpen);
  for (const c of list) {
    byId[c.id] = c;
    for (const d of c.de) (deIndex[normalize(d)] ||= []).push(c.id);
    for (const r of c.ru) (ruIndex[ruKey(r, c.hint)] ||= []).push(c.id);
  }
}

// Accepted answers: the card's own variants plus variants of every card with the same prompt.
function accepted(card, dir) {
  const ids = new Set(dir === 'ruToDe'
    ? (ruIndex[ruKey(card.ru[0], card.hint)] || []) : (deIndex[normalize(card.de[0])] || []));
  ids.add(card.id);
  const res = new Set();
  for (const id of ids) for (const a of (dir === 'ruToDe' ? byId[id].de : byId[id].ru)) res.add(key(a, dir));
  return res;
}
// Commas are optional. German answers keep case; Russian answers ignore case and treat ё as е.
const key = (s, dir) => {
  const t = normalize(s).replace(/\s*,\s*/g, ' ').trim();
  return dir === 'ruToDe' ? t : t.toLowerCase().replace(/ё/g, 'е');
};
const isCorrect = (input, card, dir) => accepted(card, dir).has(key(input, dir));
const prompt = (card, dir) => dir === 'ruToDe' ? card.ru[0] : card.de[0];
const answer = (card, dir) => dir === 'ruToDe' ? card.de[0] : card.ru[0];

// ---- Progress ----
let state = { progress: {}, pending: [], step: 0 };
try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s) state = s; } catch {}
const save = () => localStorage.setItem(SAVE_KEY, JSON.stringify(state));
const prog = id => state.progress[id] || { seen: 0, streak: 0, mistakes: 0, learned: false };
const learnedCount = () => cards.filter(c => prog(c.id).learned).length;
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
let lastCardId = null, fromPending = false;

function nextCard() {
  state.step += 1;
  const dir = Math.random() < 0.5 ? 'ruToDe' : 'deToRu';
  const pick = (id, pending = false) => { lastCardId = id; fromPending = pending; return [byId[id], dir]; };

  // 1. A card that was answered wrong and is due again.
  const i = state.pending.findIndex(p => p.dueStep <= state.step && p.cardId !== lastCardId && isOpen(byId[p.cardId]));
  if (i >= 0) return pick(state.pending.splice(i, 1)[0].cardId, true);

  const unseen = cards.filter(c => prog(c.id).seen === 0);
  const seen = cards.filter(c => prog(c.id).seen > 0 && c.id !== lastCardId);

  // 2. Mostly new cards, sometimes a repeat.
  if (unseen.length && (!seen.length || Math.random() < 0.75))
    return pick(unseen[Math.floor(Math.random() * unseen.length)].id);

  // 3. Weighted repeat: not yet learned cards come up more often.
  const pool = seen.length ? seen : cards;
  const w = pool.map(c => { const p = prog(c.id); return p.learned ? 1 : 4 + Math.min(p.mistakes, 4); });
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < pool.length; k++) { r -= w[k]; if (r < 0) return pick(pool[k].id); }
  return pick(pool[pool.length - 1].id);
}

// "Learned" button: the card counts as learned (typo case); the answer still has to be typed in.
function markLearned(id) {
  const p = prog(id);
  p.seen += 1; p.streak = Math.max(p.streak, 1); p.learned = true;
  state.pending = state.pending.filter(x => x.cardId !== id);
  state.progress[id] = p;
  save();
}

function record(id, firstTry) {
  const p = prog(id);
  p.seen += 1;
  state.pending = state.pending.filter(x => x.cardId !== id);
  const schedule = n => state.pending.push({ cardId: id, dueStep: state.step + n });
  if (firstTry) {
    p.streak += 1;
    if (p.streak >= 2 || (p.mistakes === 0 && p.streak >= 1)) p.learned = true;
    else schedule(randInt(15, 25));
  } else {
    p.streak = 0; p.mistakes += 1; p.learned = false;
    schedule(randInt(4, 8));
  }
  state.progress[id] = p;
  save();
}

// ---- Screens ----
let card, dir, phase, left, hadMistake, known;
const input = $('answer');

function showHome() {
  $('study').hidden = true; $('home').hidden = false;
  $('learned').textContent = `Выучено: ${learnedCount()} из ${cards.length}`;
}

function showStudy() {
  $('home').hidden = true; $('study').hidden = false;
  next();
}

function setMsg(text, color) {
  $('msg').hidden = !text; $('msg').textContent = text; $('msg').className = 'msg ' + (color || '');
}

function next() {
  [card, dir] = nextCard();
  phase = 'answering'; left = MAX_ATTEMPTS; hadMistake = false; known = false;
  $('dir').textContent = dir === 'ruToDe' ? 'Переведи на немецкий' : 'Переведи на русский';
  $('prompt').textContent = prompt(card, dir);
  const showHint = dir === 'ruToDe' && card.hint;
  $('hint').hidden = !showHint; $('hint').textContent = showHint ? `(${card.hint})` : '';
  input.value = '';
  setMsg('');
  $('action').textContent = 'Проверить'; $('action').classList.remove('ok');
  $('skip').hidden = false; $('known').hidden = false; $('show').hidden = false;
  input.focus();
}

// Skip: go to the next card without changing progress. A due repeat stays in the queue.
function skip() {
  if (fromPending) { state.pending.push({ cardId: card.id, dueStep: state.step + randInt(4, 8) }); save(); }
  next();
}

function submit() {
  if (phase === 'correct') { next(); return; }
  if (!normalize(input.value)) { input.focus(); return; }
  const right = `Правильный ответ:\n${answer(card, dir)}\nВведи его`;
  if (isCorrect(input.value, card, dir)) {
    if (known) markLearned(card.id); else record(card.id, !hadMistake);
    phase = 'correct'; $('known').hidden = true; $('show').hidden = true;
    setMsg('Верно', 'green');
    $('action').textContent = 'Дальше'; $('action').classList.add('ok');
    $('skip').hidden = true;
  } else if (phase === 'answering') {
    hadMistake = true; left -= 1;
    if (left > 0) setMsg(`Неверно. Осталось попыток: ${left}`, 'red');
    else { phase = 'mustRetype'; setMsg(right, 'orange'); $('show').hidden = true; }
    input.value = '';
  } else {
    setMsg('Неверно. ' + right, 'orange');
    input.value = '';
  }
  input.focus();
}

$('form').addEventListener('submit', e => { e.preventDefault(); submit(); });
$('action').addEventListener('pointerdown', e => e.preventDefault()); // keep keyboard open
$('action').addEventListener('click', submit);
$('skip').addEventListener('pointerdown', e => e.preventDefault()); // keep keyboard open
$('skip').addEventListener('click', skip);
$('known').addEventListener('pointerdown', e => e.preventDefault()); // keep keyboard open
$('known').addEventListener('click', () => {
  known = true; phase = 'mustRetype'; $('known').hidden = true; $('show').hidden = true;
  setMsg(`Правильный ответ:\n${answer(card, dir)}\nВведи его`, 'orange');
  input.value = ''; input.focus();
});
// "Show": counts as one wrong answer, shows the answer; it still has to be typed in.
$('show').addEventListener('pointerdown', e => e.preventDefault()); // keep keyboard open
$('show').addEventListener('click', () => {
  hadMistake = true; phase = 'mustRetype'; $('known').hidden = true; $('show').hidden = true;
  setMsg(`Правильный ответ:\n${answer(card, dir)}\nВведи его`, 'orange');
  input.value = ''; input.focus();
});
$('close').addEventListener('click', () => { input.blur(); showHome(); });
$('start').addEventListener('click', showStudy);

fetch('cards.json').then(r => r.json()).then(list => {
  buildDeck(list);
  $('start').disabled = false;
  showHome();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
