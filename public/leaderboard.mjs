import { etDate } from './rules.mjs';

const el = id => document.getElementById('scores-' + id);
const dialog = el('dialog');
const form = el('form');
const board = el('view');
const mode = el('mode');
const date = el('date');
const archive = el('edition');
const format = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
let page = 0, version = 0, posting = false;
let editions = [], today = etDate();
const empty = 'No scores yet. Be the first to post!';

async function request(path, data) {
  const response = await fetch('/api/leaderboard'+path, {
    cache:'no-store', signal:AbortSignal.timeout(15000),
    ...(data ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)} : {})
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Leaderboard unavailable. Try again.');
  return result;
}

function render(list, rows, offset, highlight) {
  list.replaceChildren();
  rows.forEach(({id,name,score,mode,edition}, i) => {
    const item = document.createElement('li');
    const rank = offset+i+1;
    item.classList.toggle('score-highlight', id===highlight);
    if (rank<=3) item.dataset.medal = rank;
    const type = mode==='daily' ? 'Daily' : 'Historical';
    for (const [tag, value] of [['span','#'+rank],['bdi',name],['strong',score],['small',type+' · '+format.format(new Date(edition))]]) {
      const cell = document.createElement(tag);
      cell.textContent = value;
      item.append(cell);
    }
    list.append(item);
  });
}

let firstPage, loadedAt = 0, refreshing;
function updateTop(result) {
  firstPage = result;
  loadedAt = Date.now();
  today = result.today;
  editions = result.editions;
  render(el('top'), result.entries.slice(0,5), 0);
  el('info').textContent = result.entries.length ? '' : empty;
}

async function refreshTop() {
  if (!refreshing) {
    refreshing = request('?page=0').then(updateTop).catch(() => {
      el('info').textContent = 'Scores unavailable. Open the list to retry.';
    }).finally(() => { refreshing = null; });
  }
  return refreshing;
}

function show(formOpen) {
  el('title').textContent = formOpen ? 'Post a score' : 'Leaderboard';
  form.hidden = !formOpen;
  board.hidden = formOpen;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

async function showList(index=0, posted=null) {
  const token = ++version;
  show(false);
  el('pages').hidden = true;
  el('list').replaceChildren();
  const status = el('status');
  const note = posted ? 'Score posted! You placed #'+posted.rank+'. ' : '';
  status.textContent = note+'Loading scores…';
  try {
    // The compact board and full list share the same first page.
    const recent = !posted && !index && firstPage && Date.now()-loadedAt < 30000;
    const result = recent ? firstPage : await request('?page='+index);
    if (token!==version) return;
    page = index;
    status.textContent = note+(result.entries.length ? '' : empty);
    render(el('list'), result.entries, result.offset, posted?.id);
    el('page').textContent = 'Page '+(page+1);
    el('prev').disabled = page===0;
    el('next').disabled = !result.more;
    el('pages').hidden = !page && !result.more;
    if (!page && !recent) updateTop(result);
  } catch {
    if (token===version) status.textContent = note+'Could not load scores. Reopen to retry.';
  }
}

function updateMode() {
  const historical = mode.value==='historical';
  date.disabled = el('day-label').hidden = historical;
  archive.disabled = el('archive-label').hidden = !historical;
}

async function openForm(result) {
  if (posting) return;
  const token = ++version;
  form.reset();
  el('error').textContent = '';
  el('points').value = result?.score ?? '';
  mode.value = result?.mode || 'daily';
  date.max = today;
  date.value = mode.value==='daily' && result ? result.edition : today;
  archive.replaceChildren(new Option('Choose an edition', ''));
  updateMode();
  show(true);
  el('name').focus();
  if (!editions.length || today!==etDate()) await refreshTop();
  if (version!==token) return;
  date.max = today;
  if (!result && !date.matches(':focus')) date.value = today;
  if (editions.length) {
    date.min = editions[0];
    for (const day of [...editions].reverse()) {
      const n = 1 + (Date.parse(day)-Date.parse(editions[0]))/86400000;
      archive.add(new Option('Dive #'+n+' · '+format.format(new Date(day)), day));
    }
    const selected = result?.edition || document.getElementById('archive-edition')?.value;
    if (editions.includes(selected)) archive.value = selected;
  } else {
    archive.options[0].textContent = 'Archive unavailable. Reopen to retry.';
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (posting) return;
  const name = el('name').value.trim();
  if (!name) {
    el('error').textContent = 'Enter a name or nickname.';
    el('name').focus();
    return;
  }
  posting = true;
  const token = ++version;
  el('submit').disabled = el('back').disabled = true;
  el('error').textContent = '';
  el('submit').textContent = 'POSTING…';
  try {
    const posted = await request('', {name, score:el('points').valueAsNumber,
      mode:mode.value, edition:date.disabled ? archive.value : date.value});
    if (token===version && dialog.open) {
      if (posted.page) void refreshTop();
      void showList(posted.page,posted);
    } else void refreshTop();
  } catch (error) {
    el('error').textContent = error instanceof TypeError || error.name==='TimeoutError' ?
      'Connection lost. Check the board before trying again.' : error.message;
  } finally {
    posting = false;
    el('submit').disabled = el('back').disabled = false;
    el('submit').textContent = 'POST SCORE';
  }
});

mode.addEventListener('change', updateMode);
for (const id of ['more','toggle','back']) el(id).onclick = () => showList();
for (const id of ['new','add']) el(id).onclick = () => openForm();
el('prev').onclick = () => showList(page-1);
el('next').onclick = () => showList(page+1);
document.addEventListener('click', event => {
  const result = event.target.closest('#post-result');
  if (result) openForm(result.dataset);
});
dialog.addEventListener('close', () => { version++; });
void refreshTop();
setInterval(() => {
  if (!document.hidden && document.body.dataset.phase==='intro' && !dialog.open && el('card').offsetWidth) {
    void refreshTop();
  }
}, 60000);
