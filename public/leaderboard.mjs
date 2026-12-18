const el = id => document.getElementById('scores-' + id);
const dialog = el('dialog');
const form = el('form');
const board = el('view');
const labels = {daily:'Daily', historical:'Historical', practice:'Daily practice'};
let activeResult;
const format = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
let shame = false;
let page = 0, version = 0, posting = false;
const empty = 'No scores yet. Finish a dive to post yours.';

async function request(path, data) {
  const response = await fetch('/api/leaderboard'+path, {
    cache:'no-store', signal:AbortSignal.timeout(15000),
    ...(data ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)} : {})
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'Leaderboard unavailable. Try again.'), {status:response.status});
  return result;
}

function render(list, rows, offset, highlight, unranked=false) {
  list.replaceChildren();
  rows.forEach(({id,name,score,mode,edition}, i) => {
    const item = document.createElement('li');
    const rank = offset+i+1;
    item.classList.toggle('score-highlight', id===highlight);
    if (!unranked && rank<=3) item.dataset.medal = rank;
    const type = labels[mode];
    for (const [tag, value] of [['span',unranked ? '🐟' : '#'+rank],['bdi',name],['strong',score],['small',type+' · '+format.format(new Date(edition))]]) {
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

async function showList(index=0, posted=null, hall=posted?.shame ?? false) {
  const token = ++version;
  show(false);
  shame = hall;
  if (hall) el('title').textContent = 'Hall of Shame';
  el('switch').textContent = hall ? '← Back to rankings' : 'Hall of Shame →';
  el('taunt').hidden = !hall;
  el('pages').hidden = true;
  el('list').replaceChildren();
  const status = el('status');
  const note = posted && hall ? 'Score posted! ' : posted ? 'Score posted! You placed #'+posted.rank+'. ' : '';
  status.textContent = note+'Loading scores…';
  try {
    // The compact board and full list share the same first page.
    const recent = !hall && !posted && !index && firstPage && Date.now()-loadedAt < 30000;
    const result = recent ? firstPage : await request('?page='+index+(hall ? '&section=shame' : ''));
    if (token!==version) return;
    page = index;
    status.textContent = note+(result.entries.length ? '' : hall ? 'No fishy scores yet.' : empty);
    render(el('list'), result.entries, result.offset, posted?.id, hall);
    el('page').textContent = 'Page '+(page+1);
    el('prev').disabled = page===0;
    el('next').disabled = !result.more;
    el('pages').hidden = !page && !result.more;
    if (!hall && !page && !recent) updateTop(result);
  } catch {
    if (token===version) status.textContent = note+'Could not load scores. Reopen to retry.';
  }
}

function openForm(button) {
  if (posting || document.body.dataset.phase!=='done' || !button.dataset.runId || button.disabled) return;
  ++version;
  activeResult = button;
  const {score,mode,edition} = button.dataset;
  form.reset();
  el('error').textContent = '';
  el('summary').textContent = score+' pts · '+labels[mode]+' · '+format.format(new Date(edition));
  el('submit').disabled = false;
  show(true);
  el('name').focus();
}

function markPosted(button) {
  button.disabled = true;
  button.textContent = 'Score posted ✓';
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = activeResult;
  if (posting || !button?.isConnected || button.disabled || !dialog.open || form.hidden || document.body.dataset.phase!=='done') return;
  const name = el('name').value.trim();
  if (!name) {
    el('error').textContent = 'Enter a name or nickname.';
    el('name').focus();
    return;
  }
  posting = true;
  const token = ++version;
  el('submit').disabled = true;
  el('error').textContent = '';
  el('submit').textContent = 'POSTING…';
  try {
    const posted = await request('', {name, runId:button.dataset.runId});
    window.okMetric?.('Feature:Posted');
    markPosted(button);
    if (token===version && dialog.open) {
      if (posted.page) void refreshTop();
      void showList(posted.page,posted);
    } else void refreshTop();
  } catch (error) {
    if (error.status===409) markPosted(button);
    el('error').textContent = error instanceof TypeError || error.name==='TimeoutError' ?
      'Connection lost. Check the board before trying again.' : error.message;
  } finally {
    posting = false;
    el('submit').disabled = button.disabled;
    el('submit').textContent = 'POST SCORE';
  }
});

for (const id of ['more','toggle']) el(id).onclick = () => showList();
el('switch').onclick = () => showList(0,null,!shame);
el('prev').onclick = () => showList(page-1,null,shame);
el('next').onclick = () => showList(page+1,null,shame);
document.addEventListener('click', event => {
  const result = event.target.closest('#post-result');
  if (result) openForm(result);
});
dialog.addEventListener('close', () => { version++; activeResult=null; });
void refreshTop();
setInterval(() => {
  if (!document.hidden && document.body.dataset.phase==='intro' && !dialog.open && el('card').offsetWidth) {
    void refreshTop();
  }
}, 60000);
