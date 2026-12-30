const $ = id => document.getElementById(id);
const demo = window.demo, cfg = window.BTE || {};
const STATUS = ['To Do','In Progress','Under Review','Revision Required','Blocked','Completed','Cancelled'];
const MEMBER_STATUS = ['To Do','In Progress','Under Review','Blocked','Completed'];
const BOARD = ['To Do','In Progress','Under Review','Revision Required','Blocked','Completed'];
const PRIORITY = ['Critical','High','Medium','Low'];
const DEPTS = ['Leadership & Organisational Coordination','Research & Development','Workshop Coordination & Training','Creative & Innovation','Content & Documentation','Digital Management','Social Media & Public Communication','Story & Safety','Research & Operations Support','Impact Assessment & Records'];
let db, me, tasks = [], people = [], news = [];
let page = 'Home', mode = 'list', month = new Date();
const filter = { q: '', scope: 'Open', priority: '', department: '', owner: '', sort: 'due' };

// Builds elements with text nodes only, so typed text can never run as code.
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.flat().filter(k => k != null && k !== false));
  return n;
}
const btn = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
const iso = d => d.toLocaleDateString('en-CA');
const today = () => iso(new Date());
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const open = t => !['Completed','Cancelled'].includes(t.status);
const late = t => open(t) && t.due && t.due < today();
const name = id => people.find(p => p.id === id)?.full_name || '';
const day = d => d ? new Date(d + 'T00:00').toLocaleDateString('en-IN', {day:'numeric', month:'short'}) : 'No date';
const items = t => Array.isArray(t.checklist) ? t.checklist : [];
const slug = s => s.toLowerCase().replace(/ /g, '-');

async function load() {
  const { data: { user } } = await db.auth.getUser();
  if (!user) return show(false);
  const [p, t, a] = await Promise.all([
    db.from('profiles').select('*').order('full_name'),
    db.from('tasks').select('*').order('due', { nullsFirst: false }),
    db.from('announcements').select('*').order('created_at', { ascending: false })
  ]);
  show(true);
  const bad = p.error || t.error || a.error;
  if (bad) return fail('Could not load: ' + bad.message);
  people = p.data; tasks = t.data; news = a.data; me = people.find(x => x.id === user.id);
  if (!me) return fail('Your profile is missing. Ask an admin.');
  render();
}
function show(signedIn) { $('login').hidden = signedIn; $('app').hidden = !signedIn; }
const fail = text => { $('appError').textContent = text; };
let toastTimer;
function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 2500);
}
async function change(t, values, message) {
  fail('');
  const { data, error } = await db.from('tasks').update(values).eq('id', t.id).select();
  if (error || !data?.length) return fail('Not saved: ' + (error?.message || 'no permission.'));
  toast(message); await load();
}
const go = (p, scope) => { page = p; if (scope) Object.assign(filter, { q: '', priority: '', department: '', owner: '', scope }); render(); window.scrollTo(0, 0); };

function render() {
  const admin = me.is_admin;
  const pages = ['Home', 'Tasks', 'Calendar', ...(admin ? ['Team'] : []), 'Announcements'];
  if (!pages.includes(page)) page = 'Home';
  $('who').textContent = me.full_name;
  $('role').textContent = admin ? 'Admin' : 'Member';
  $('nav').replaceChildren(...pages.map(p => {
    const b = btn(p, () => go(p));
    if (p === page) b.setAttribute('aria-current', 'page');
    return b;
  }));
  $('heading').textContent = page === 'Home' ? `Hello, ${me.full_name}` : page === 'Tasks' ? (admin ? 'All tasks' : 'My tasks') : page;
  $('newTask').hidden = !admin;
  fail('');
  ({ Home: home, Tasks: taskPage, Calendar: calendar, Team: team, Announcements: announcements })[page]();
}

const SCOPES = {
  Open: open, Overdue: late,
  'Due this week': t => open(t) && t.due >= today() && t.due <= inDays(7),
  'Under review': t => t.status === 'Under Review',
  Blocked: t => t.status === 'Blocked',
  Completed: t => t.status === 'Completed',
  All: () => true
};
function bar(list) {
  const counted = list.filter(t => t.status !== 'Cancelled');
  const done = counted.filter(t => t.status === 'Completed').length;
  const pc = counted.length ? Math.round(done / counted.length * 100) : 0;
  const fill = el('i'); fill.style.width = pc + '%';
  return el('div', { className: 'progress' }, el('div', { className: 'track' }, fill), el('span', { textContent: `${done} of ${counted.length} done (${pc}%)` }));
}

function home() {
  const cards = ['Open', 'Overdue', 'Due this week', 'Under review', 'Blocked', 'Completed'].map(k => {
    const n = tasks.filter(SCOPES[k]).length;
    return el('button', { type: 'button', className: 'stat' + (k === 'Overdue' && n ? ' bad' : ''), onclick: () => go('Tasks', k) },
      el('b', { textContent: n }), el('span', { textContent: k }));
  });
  const next = tasks.filter(open).sort(byDue).slice(0, 5);
  $('view').replaceChildren(
    el('div', { className: 'stats' }, cards),
    bar(tasks),
    el('div', { className: 'two' },
      el('section', {}, el('h2', { textContent: 'Do these next' }), next.length ? next.map(row) : el('p', { className: 'empty', textContent: 'All clear. Nothing open.' })),
      el('section', {}, el('h2', { textContent: 'Announcements' }), news.length ? news.slice(0, 3).map(post) : el('p', { className: 'empty', textContent: 'No announcements yet.' }))));
}

const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
const SORTS = {
  due: byDue,
  priority: (a, b) => PRIORITY.indexOf(a.priority) - PRIORITY.indexOf(b.priority) || byDue(a, b),
  title: (a, b) => a.title.localeCompare(b.title)
};
function matching(ignoreScope) {
  const q = filter.q.toLowerCase();
  return tasks.filter(t => (ignoreScope || SCOPES[filter.scope](t))
    && (!q || `${t.title} ${t.details} ${name(t.owner)}`.toLowerCase().includes(q))
    && (!filter.priority || t.priority === filter.priority)
    && (!filter.department || t.department === filter.department)
    && (!filter.owner || t.owner === filter.owner)).sort(SORTS[filter.sort]);
}
function select(label, key, options, redraw) {
  const s = el('select', { ariaLabel: label }, options.map(([v, text]) => new Option(text, v)));
  s.value = filter[key];
  s.onchange = () => { filter[key] = s.value; redraw(); };
  return s;
}
function taskPage() {
  const results = el('div');
  const draw = () => {
    if (mode === 'board') return results.replaceChildren(board(matching(true)));
    const found = matching(false);
    results.replaceChildren(el('p', { className: 'count', textContent: `${found.length} task${found.length === 1 ? '' : 's'}` }),
      ...(found.length ? found.map(row) : [el('p', { className: 'empty', textContent: 'Nothing matches. Try another filter.' })]));
  };
  const search = el('input', { type: 'search', placeholder: 'Search tasks', ariaLabel: 'Search tasks', value: filter.q });
  search.oninput = () => { filter.q = search.value; draw(); };
  const views = ['list', 'board'].map(m => {
    const b = btn(m === 'list' ? 'List' : 'Board', () => { mode = m; render(); });
    b.setAttribute('aria-pressed', mode === m); return b;
  });
  $('view').replaceChildren(el('div', { className: 'tools' },
    el('div', { className: 'seg' }, views), search,
    mode === 'list' && select('Show', 'scope', Object.keys(SCOPES).map(k => [k, k]), draw),
    select('Priority', 'priority', [['', 'Any priority'], ...PRIORITY.map(p => [p, p])], draw),
    select('Department', 'department', [['', 'Any department'], ...DEPTS.map(d => [d, d])], draw),
    me.is_admin && select('Owner', 'owner', [['', 'Everyone'], ...people.map(p => [p.id, p.full_name])], draw),
    select('Sort', 'sort', [['due', 'Sort: due date'], ['priority', 'Sort: priority'], ['title', 'Sort: name']], draw),
    me.is_admin && !demo && btn('Export CSV', exportCsv)), results);
  draw();
}

function actions(t) {
  if (t.status === 'Cancelled') return [];
  if (t.status === 'Completed') return [btn('Reopen', () => change(t, { status: 'In Progress' }, 'Task reopened'))];
  return [
    t.status === 'To Do' && btn('Start', () => change(t, { status: 'In Progress' }, 'Started')),
    t.status !== 'Under Review' && btn('Send for review', () => change(t, { status: 'Under Review' }, 'Sent for review'), 'quiet'),
    btn('✓ Done', () => change(t, { status: 'Completed' }, 'Nice work. Task completed'), 'primary')
  ].filter(Boolean);
}
function meta(t) {
  const list = items(t);
  return el('p', { className: 'meta' },
    el('span', { className: 'chip s-' + slug(t.status), textContent: t.status }),
    el('span', { className: 'chip p-' + slug(t.priority), textContent: t.priority }),
    el('span', { className: late(t) ? 'late' : '', textContent: day(t.due) + (late(t) ? ' · overdue' : '') }),
    me.is_admin && el('span', { textContent: name(t.owner) }),
    list.length > 0 && el('span', { textContent: `☑ ${list.filter(i => i.done).length}/${list.length}` }));
}
function row(t) {
  return el('article', { className: 'row' + (t.status === 'Completed' ? ' done' : '') },
    el('div', {}, btn(t.title, () => edit(t), 'link'), meta(t)),
    el('div', { className: 'quick' }, actions(t)));
}
function board(list) {
  return el('div', { className: 'board' }, BOARD.map(status => {
    const own = list.filter(t => t.status === status);
    const col = el('section', { className: 'col' }, el('h3', { textContent: `${status} (${own.length})` }), own.map(t => {
      const card = el('article', { className: 'card', draggable: true },
        btn(t.title, () => edit(t), 'link'), meta(t), el('div', { className: 'quick' }, actions(t)));
      card.ondragstart = e => e.dataTransfer.setData('text/plain', t.id);
      return card;
    }));
    col.ondragover = e => e.preventDefault();
    col.ondrop = e => {
      e.preventDefault();
      const t = tasks.find(x => String(x.id) === e.dataTransfer.getData('text/plain'));
      if (!t || t.status === status) return;
      if (!me.is_admin && !MEMBER_STATUS.includes(status)) return fail('Only an admin can set that status.');
      change(t, { status }, 'Moved to ' + status);
    };
    return col;
  }));
}

function calendar() {
  const y = month.getFullYear(), m = month.getMonth();
  const shift = n => { month = new Date(y, m + n, 1); render(); };
  const cells = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => el('div', { className: 'dow', textContent: d }));
  for (let i = (new Date(y, m, 1).getDay() + 6) % 7; i > 0; i--) cells.push(el('div', { className: 'day blank' }));
  for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
    const date = iso(new Date(y, m, d)), due = tasks.filter(t => t.due === date && t.status !== 'Cancelled');
    cells.push(el('div', { className: 'day' + (date === today() ? ' today' : '') + (due.length ? ' has' : '') },
      el('b', { textContent: d }), due.map(t => btn(t.title, () => edit(t), 'ev' + (late(t) ? ' late' : t.status === 'Completed' ? ' ok' : '')))));
  }
  $('view').replaceChildren(el('div', { className: 'tools' },
    btn('‹ Previous', () => shift(-1)), el('h2', { textContent: month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) }),
    btn('Next ›', () => shift(1)), btn('Today', () => { month = new Date(); render(); })),
    el('div', { className: 'cal' }, cells));
}

function team() {
  $('view').replaceChildren(el('div', { className: 'people' }, people.map(p => {
    const own = tasks.filter(t => t.owner === p.id);
    return el('article', { className: 'person' },
      el('div', { className: 'avatar', textContent: p.full_name.slice(0, 1) }),
      el('h3', { textContent: p.full_name + (p.is_admin ? ' · Admin' : '') }),
      el('p', { className: 'meta' }, el('span', { textContent: `${own.filter(open).length} open` }),
        el('span', { className: own.some(late) ? 'late' : '', textContent: `${own.filter(late).length} overdue` })),
      bar(own),
      el('div', { className: 'quick' },
        btn('See tasks', () => { go('Tasks', 'All'); filter.owner = p.id; render(); }),
        btn('Give a task', () => edit(null, p.id))));
  })));
}

function post(a) {
  return el('article', { className: 'post' },
    el('p', { textContent: a.body }),
    el('p', { className: 'meta' }, el('span', { textContent: new Date(a.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) }),
      me.is_admin && sure('Delete', async () => {
        const { error } = await db.from('announcements').delete().eq('id', a.id);
        if (error) return fail('Not deleted: ' + error.message);
        load();
      })));
}
function announcements() {
  const box = el('textarea', { rows: 3, maxLength: 1000, placeholder: 'Write something for the whole team', ariaLabel: 'New announcement' });
  const send = btn('Post', async () => {
    if (!box.value.trim()) return;
    send.disabled = true;
    const { error } = await db.from('announcements').insert({ body: box.value.trim() });
    send.disabled = false;
    if (error) return fail('Not posted: ' + error.message);
    toast('Posted'); load();
  }, 'primary');
  $('view').replaceChildren(el('div', { className: 'narrow' }, me.is_admin && el('div', { className: 'compose' }, box, send),
    news.length ? news.map(post) : el('p', { className: 'empty', textContent: 'No announcements yet.' })));
}

// Two taps to confirm, so nothing is deleted by accident.
function sure(label, action) {
  const b = btn(label, () => {
    if (b.dataset.armed) return action();
    b.dataset.armed = 1; b.textContent = 'Tap again to ' + label.toLowerCase();
  }, 'danger');
  return b;
}
function exportCsv() {
  // A leading quote stops spreadsheet apps from running a cell as a formula.
  const cell = v => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const rows = [['Task','Owner','Department','Priority','Status','Due','Completed','Work link'],
    ...matching(mode === 'board').map(t => [t.title, name(t.owner), t.department, t.priority, t.status, t.due, t.completed_on, t.work_link])];
  const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' })), download: 'bte-tasks.csv' });
  a.click(); URL.revokeObjectURL(a.href);
}

function field(label, key, value, options, type) {
  let input;
  if (options) input = el('select', { name: key }, options.map(o => Array.isArray(o) ? new Option(o[1], o[0]) : new Option(o, o)));
  else if (type === 'area') input = el('textarea', { name: key, rows: 3 });
  else input = el('input', { name: key, type: type || 'text' });
  input.value = value ?? '';
  return el('label', {}, label, input);
}
function edit(t, owner) {
  const admin = me.is_admin, isNew = !t;
  t = t || { status: 'To Do', priority: 'Medium', owner };
  const locked = !admin && t.status === 'Cancelled';
  const form = $('taskForm');
  let list = items(t).map(i => ({ ...i }));
  const checks = el('div', { className: 'checks' });
  const drawChecks = () => checks.replaceChildren(...list.map((item, i) => {
    const box = el('input', { type: 'checkbox', checked: !!item.done, disabled: locked, onchange: () => item.done = box.checked });
    return el('div', { className: 'check' }, el('label', {}, box, el('span', { textContent: item.text })),
      admin && btn('Remove', () => { list.splice(i, 1); drawChecks(); }, 'quiet'));
  }));
  drawChecks();
  const step = el('input', { placeholder: 'Add a step and press Enter', ariaLabel: 'New checklist step', maxLength: 200 });
  const addStep = () => { if (step.value.trim()) { list.push({ text: step.value.trim(), done: false }); step.value = ''; drawChecks(); } };
  step.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addStep(); } };

  const parts = [el('h2', { textContent: isNew ? 'New task' : admin ? 'Edit task' : t.title })];
  if (admin) parts.push(
    field('Task', 'title', t.title), field('What to deliver', 'details', t.details, null, 'area'),
    el('div', { className: 'pair' },
      field('Owner', 'owner', t.owner, [['', 'Choose one person'], ...people.map(p => [p.id, p.full_name])]),
      field('Department', 'department', t.department, [['', 'None'], ...DEPTS.map(d => [d, d])]),
      field('Due date', 'due', t.due, null, 'date'), field('Priority', 'priority', t.priority, PRIORITY)));
  else parts.push(el('p', { textContent: `Due ${day(t.due)} · ${t.priority} priority` }), t.details && el('p', { className: 'note', textContent: t.details }));
  if (t.feedback && !admin) parts.push(el('p', { className: 'note', textContent: 'Feedback: ' + t.feedback }));
  if (admin || list.length) parts.push(el('h3', { textContent: 'Checklist' }), checks, admin && el('div', { className: 'addstep' }, step, btn('Add', addStep)));
  if (locked) parts.push(el('p', { textContent: 'Status: ' + t.status }));
  else parts.push(
    field('Status', 'status', t.status, admin ? STATUS : [...new Set([t.status, ...MEMBER_STATUS])]),
    field('Work link (Drive, Docs, etc.)', 'work_link', t.work_link, null, 'url'),
    field('Progress note', 'note', t.note, null, 'area'));
  if (admin) parts.push(field('Feedback to owner', 'feedback', t.feedback, null, 'area'));
  if (/^https?:\/\//i.test(t.work_link || '')) parts.push(el('p', {}, el('a', { href: t.work_link, target: '_blank', rel: 'noopener noreferrer', textContent: 'Open submitted work' })));
  const error = el('p', { className: 'error' });
  const save = btn('Save', async () => {
    if (admin) addStep();
    const values = Object.fromEntries(new FormData(form));
    if ('due' in values) values.due = values.due || null;
    if (admin && !values.title.trim()) return error.textContent = 'Write the task name.';
    if (admin && !values.owner) return error.textContent = 'Choose who owns it.';
    values.checklist = list;
    save.disabled = true;
    const q = isNew ? db.from('tasks').insert(values) : db.from('tasks').update(values).eq('id', t.id);
    const { data, error: err } = await q.select();
    save.disabled = false;
    if (err || !data?.length) return error.textContent = 'Not saved: ' + (err?.message || 'no permission.');
    $('editor').close(); toast(isNew ? 'Task created' : 'Saved'); load();
  }, 'primary');
  parts.push(error, el('div', { className: 'actions' },
    admin && !isNew && sure('Delete', async () => {
      const { error: err } = await db.from('tasks').delete().eq('id', t.id);
      if (err) return error.textContent = 'Not deleted: ' + err.message;
      $('editor').close(); toast('Task deleted'); load();
    }),
    el('span', { className: 'grow' }), btn('Close', () => $('editor').close()), !locked && save));
  form.replaceChildren(...parts.filter(Boolean));
  form.onsubmit = e => e.preventDefault();
  $('editor').showModal();
}
function password() {
  const form = $('taskForm'), error = el('p', { className: 'error' });
  const input = el('input', { type: 'password', minLength: 8, autocomplete: 'new-password' });
  form.replaceChildren(el('h2', { textContent: 'Change password' }), el('label', {}, 'New password (8 or more characters)', input), error,
    el('div', { className: 'actions' }, btn('Close', () => $('editor').close()), btn('Save', async () => {
      if (input.value.length < 8) return error.textContent = 'Use at least 8 characters.';
      const { error: err } = await db.auth.updateUser({ password: input.value });
      if (err) return error.textContent = err.message;
      $('editor').close(); toast('Password changed');
    }, 'primary')));
  form.onsubmit = e => e.preventDefault();
  $('editor').showModal();
}

function theme(flip) {
  let dark = null;
  try { dark = localStorage.getItem('bte-theme'); } catch {}
  if (flip) dark = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  if (!dark) dark = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = dark;
  if (flip) try { localStorage.setItem('bte-theme', dark); } catch {}
}
theme();
$('theme').onclick = () => theme(true);
$('refresh').onclick = load;
$('newTask').onclick = () => edit();

if (demo) {
  db = demo;
  show(false);
  const form = $('loginForm');
  const signIn = () => {
    if (!demo.login(form.elements.id.value.trim().toLowerCase(), form.elements.pw.value)) return $('loginError').textContent = 'Wrong ID or password.';
    form.reset(); $('loginError').textContent = ''; page = 'Home'; load();
  };
  $('enter').onclick = signIn;
  form.onsubmit = e => { e.preventDefault(); signIn(); };
  form.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); signIn(); } };
  $('resetData').onclick = () => { demo.reset(); load(); toast('Sample data reset'); };
  $('signout').onclick = () => { demo.use(null); $('view').replaceChildren(); show(false); };
} else if (!window.supabase || !cfg.url || cfg.url.startsWith('PASTE')) {
  show(false);
  $('loginError').textContent = window.supabase ? 'Setup needed: add your Supabase details in config.js.' : 'Could not load. Check your internet and reload.';
  $('loginForm').onsubmit = e => e.preventDefault();
} else {
  db = window.supabase.createClient(cfg.url, cfg.key);
  $('loginForm').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, button = f.querySelector('button');
    button.disabled = true; $('loginError').textContent = '';
    const { error } = await db.auth.signInWithPassword({ email: `${f.elements.id.value.trim().toLowerCase()}@${cfg.domain}`, password: f.elements.pw.value });
    button.disabled = false;
    if (error) return $('loginError').textContent = error.status === 400 ? 'Wrong ID or password.' : 'Could not sign in. Try again.';
    f.reset(); load();
  };
  $('password').onclick = password;
  $('signout').onclick = async () => { await db.auth.signOut(); location.reload(); };
  load();
}
