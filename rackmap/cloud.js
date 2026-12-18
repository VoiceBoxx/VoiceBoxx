// Shared database, sign-in and teams, backed by Supabase.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const TABLES = ['sites', 'racks', 'devices', 'connections'];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
const s = (v) => (v === undefined || v === null ? '' : String(v));

// ---------- Mapping between app state and table rows ----------
export function toRows(sites, teamId) {
  const out = { sites: [], racks: [], devices: [], connections: [] };
  for (const site of sites) {
    out.sites.push({ id: site.id, team_id: teamId, name: s(site.name), address: s(site.address), notes: s(site.notes) });
    for (const r of site.racks) out.racks.push({ id: r.id, team_id: teamId, site_id: site.id, name: s(r.name), room: s(r.room), height_u: n(r.heightU) || 42, x: n(r.x), z: n(r.z), rot: n(r.rot), notes: s(r.notes) });
    for (const d of site.devices) out.devices.push({
      id: d.id, team_id: teamId, site_id: site.id, rack_id: d.rackId, name: s(d.name), type: s(d.type), u: n(d.u), size: n(d.size) || 1,
      face: d.face || 'front', status: s(d.status), manufacturer: s(d.manufacturer), model: s(d.model), serial: s(d.serial),
      asset_tag: s(d.assetTag), ip: s(d.ip), ports: n(d.ports), watts: n(d.watts), notes: s(d.notes),
    });
    for (const c of site.connections) out.connections.push({
      id: c.id, team_id: teamId, site_id: site.id, a_device_id: c.a.deviceId, a_port: s(c.a.port), b_device_id: c.b.deviceId, b_port: s(c.b.port),
      cable: s(c.cable), length: s(c.length), color: s(c.color), notes: s(c.notes),
    });
  }
  return out;
}
function fromRows(t) {
  const sites = t.sites.map((x) => ({ id: x.id, name: s(x.name), address: s(x.address), notes: s(x.notes), racks: [], devices: [], connections: [] }));
  const byId = new Map(sites.map((x) => [x.id, x]));
  for (const r of t.racks) byId.get(r.site_id)?.racks.push({ id: r.id, name: s(r.name), room: s(r.room), heightU: r.height_u, x: r.x, z: r.z, rot: r.rot, notes: s(r.notes) });
  for (const d of t.devices) byId.get(d.site_id)?.devices.push({
    id: d.id, rackId: d.rack_id, name: s(d.name), type: s(d.type), u: d.u, size: d.size, face: d.face, status: s(d.status),
    manufacturer: s(d.manufacturer), model: s(d.model), serial: s(d.serial), assetTag: s(d.asset_tag), ip: s(d.ip), ports: n(d.ports), watts: n(d.watts), notes: s(d.notes),
  });
  for (const c of t.connections) byId.get(c.site_id)?.connections.push({
    id: c.id, a: { deviceId: c.a_device_id, port: s(c.a_port) }, b: { deviceId: c.b_device_id, port: s(c.b_port) },
    cable: s(c.cable), length: s(c.length), color: s(c.color), notes: s(c.notes),
  });
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  sites.sort(byName); sites.forEach((x) => x.racks.sort((a, b) => a.x - b.x || byName(a, b)));
  return sites;
}

// ---------- Cloud controller ----------
export const cloud = {
  enabled: !!(SUPABASE_URL && SUPABASE_KEY && window.supabase),
  client: null, user: null, teams: [], team: null, role: null,
  snapshot: null, channel: null, queue: Promise.resolve(), syncing: 0, pendingReload: false, reloadTimer: null,
  cb: {},

  async start(cb) {
    this.cb = cb;
    this.client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    buildAuthUi(); buildTopbar(); buildTeamDialog();
    this.client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') showAuth('reset');
      if (event === 'SIGNED_OUT') location.reload();
    });
    const { data: { session } } = await this.client.auth.getSession();
    if (session && !location.hash.includes('type=recovery')) await this.afterSignIn(session.user);
    else if (!session) showAuth('signin');
  },

  async afterSignIn(user) {
    this.user = user;
    setMsg('Loading…', true);
    $('#cloudUser').textContent = user.email;
    await this.client.rpc('accept_invites');
    await this.loadTeams();
    if (!this.teams.length) { showAuth('team'); return; }
    const saved = localStorage.getItem('rackmap.team');
    await this.selectTeam(this.teams.find((t) => t.id === saved)?.id || this.teams[0].id);
    hideAuth();
  },

  async loadTeams() {
    const { data, error } = await this.client.from('team_members').select('role, teams(id, name)').eq('user_id', this.user.id);
    if (error) throw error;
    this.teams = data.filter((m) => m.teams).map((m) => ({ id: m.teams.id, name: m.teams.name, role: m.role })).sort((a, b) => a.name.localeCompare(b.name));
    $('#teamSelect').innerHTML = this.teams.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
    if (this.team) $('#teamSelect').value = this.team.id;
  },

  async selectTeam(id) {
    document.body.classList.add('loading');
    try { await this._selectTeam(id); } finally { document.body.classList.remove('loading'); }
  },
  async _selectTeam(id) {
    this.team = this.teams.find((t) => t.id === id); this.role = this.team.role;
    localStorage.setItem('rackmap.team', id);
    $('#teamSelect').value = id;
    $('#roleBadge').textContent = this.role === 'viewer' ? 'View only' : this.role;
    if (this.channel) await this.client.removeChannel(this.channel);
    const sites = await this.fetchAll();
    this.subscribe();
    this.cb.onData(sites, id, true);
  },

  async fetchTable(table) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.client.from(table).select('*').eq('team_id', this.team.id).order('id').range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  },
  async fetchAll() {
    const [sites, racks, devices, connections] = await Promise.all(TABLES.map((t) => this.fetchTable(t)));
    const result = fromRows({ sites, racks, devices, connections });
    this.snapshot = snap(toRows(result, this.team.id));
    return result;
  },

  // Push the difference between app state and the last known server state.
  sync(sites) {
    if (!this.team || this.role === 'viewer') return;
    const rows = toRows(sites, this.team.id);
    this.syncing++;
    this.queue = this.queue.then(async () => {
      const next = snap(rows);
      for (const t of [...TABLES].reverse()) {
        const gone = [...this.snapshot[t].keys()].filter((id) => !next[t].has(id));
        for (let i = 0; i < gone.length; i += 200) {
          const { error } = await this.client.from(t).delete().in('id', gone.slice(i, i + 200));
          if (error) throw error;
        }
      }
      for (const t of TABLES) {
        const changed = rows[t].filter((r) => this.snapshot[t].get(r.id) !== next[t].get(r.id));
        for (let i = 0; i < changed.length; i += 500) {
          const { error } = await this.client.from(t).upsert(changed.slice(i, i + 500));
          if (error) throw error;
        }
      }
      this.snapshot = next;
    }).catch(async (err) => {
      this.cb.onError?.(`Couldn't save: ${err.message}. Reloading the latest data.`);
      await this.reload();
    }).finally(() => { this.syncing--; });
    return this.queue;
  },

  subscribe() {
    const ch = this.client.channel('team-' + this.team.id);
    const filter = `team_id=eq.${this.team.id}`;
    for (const table of TABLES) {
      const own = (p) => p.new?.updated_by === this.user.id;
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, (p) => { if (!own(p)) this.scheduleReload(); });
      ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, (p) => { if (!own(p)) this.scheduleReload(); });
      // DELETE events cannot be filtered; react only if the deleted row was one of ours that we still hold.
      ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, (p) => { if (this.snapshot?.[table].has(p.old?.id)) this.scheduleReload(); });
    }
    ch.subscribe();
    this.channel = ch;
  },
  scheduleReload() {
    clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      if (this.syncing || document.querySelector('dialog[open]')) { this.pendingReload = true; return; }
      this.reload();
    }, 400);
  },
  async reload() {
    this.pendingReload = false;
    try { this.cb.onData(await this.fetchAll(), this.team.id, false); } catch (e) { this.cb.onError?.(e.message); }
  },
  flushPending() { if (this.pendingReload) this.scheduleReload(); },
};
const snap = (rows) => Object.fromEntries(TABLES.map((t) => [t, new Map(rows[t].map((r) => [r.id, JSON.stringify(r)]))]));
const $ = (q) => document.querySelector(q);

// ---------- Sign-in screen ----------
let authMode = 'signin';
function buildAuthUi() {
  const el = document.createElement('div');
  el.id = 'authScreen'; el.className = 'auth hidden';
  el.innerHTML = `<form class="auth-card" id="authForm" novalidate>
    <div class="brand"><span class="logo">▦</span> RackMap</div>
    <h2 id="authTitle"></h2>
    <p id="authSub" class="sub"></p>
    <label id="authEmailRow">Work email<input id="authEmail" type="email" autocomplete="email"></label>
    <label id="authPassRow">Password<input id="authPass" type="password" autocomplete="current-password" minlength="8"></label>
    <label id="authTeamRow">Team name<input id="authTeam" type="text" placeholder="e.g. Acme IT"></label>
    <p id="authMsg" class="auth-msg"></p>
    <button type="submit" class="primary" id="authSubmit"></button>
    <div class="auth-links" id="authLinks"></div>
  </form>`;
  document.body.appendChild(el);
  $('#authForm').addEventListener('submit', onAuthSubmit);
  $('#authLinks').addEventListener('click', (e) => { const m = e.target.dataset.mode; if (m) { e.preventDefault(); showAuth(m); } });
}
function showAuth(mode) {
  if (mode === 'signout') { cloud.client.auth.signOut(); return; }
  if (mode === 'cancel') { hideAuth(); return; }
  authMode = mode;
  const cfg = {
    signin: ['Sign in', 'Document your network closets with your team.', 'Sign in', true, true, false, '<a href="#" data-mode="signup">Create an account</a> · <a href="#" data-mode="forgot">Forgot password?</a>'],
    signup: ['Create an account', 'Use your work email. If a teammate invited you, use the address they invited.', 'Create account', true, true, false, '<a href="#" data-mode="signin">I already have an account</a>'],
    forgot: ['Reset password', 'We’ll email you a link to choose a new password.', 'Send reset link', true, false, false, '<a href="#" data-mode="signin">Back to sign in</a>'],
    reset: ['Choose a new password', 'At least 8 characters.', 'Save password', false, true, false, ''],
    team: ['Create your team', 'You aren’t a member of any team yet. Create one, or ask a teammate to invite your email address and then sign in again.', 'Create team', false, false, true, '<a href="#" data-mode="signout">Sign out</a>'],
  }[mode];
  const [title, sub, btn, email, pass, team, links] = cfg;
  $('#authTitle').textContent = title; $('#authSub').textContent = sub; $('#authSubmit').textContent = btn;
  $('#authEmailRow').classList.toggle('hidden', !email); $('#authPassRow').classList.toggle('hidden', !pass); $('#authTeamRow').classList.toggle('hidden', !team);
  $('#authPass').autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
  $('#authLinks').innerHTML = links; setMsg('');
  $('#authScreen').classList.remove('hidden');
  ($(email ? '#authEmail' : pass ? '#authPass' : '#authTeam')).focus();
}
function hideAuth() { $('#authScreen').classList.add('hidden'); }
function setMsg(t, ok) { const m = $('#authMsg'); m.textContent = t; m.classList.toggle('ok', !!ok); }

async function onAuthSubmit(e) {
  e.preventDefault();
  const email = $('#authEmail').value.trim().toLowerCase(), password = $('#authPass').value;
  const btn = $('#authSubmit'); btn.disabled = true; setMsg('');
  const redirect = location.origin + location.pathname;
  try {
    if ((authMode === 'signin' || authMode === 'signup' || authMode === 'forgot') && !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
    if ((authMode === 'signup' || authMode === 'reset') && password.length < 8) throw new Error('Password must be at least 8 characters.');
    if (authMode === 'signin') {
      const { data, error } = await cloud.client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await cloud.afterSignIn(data.user);
    } else if (authMode === 'signup') {
      const { data, error } = await cloud.client.auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
      if (error) throw error;
      if (data.session) await cloud.afterSignIn(data.user);
      else setMsg('Check your email for a confirmation link, then sign in.', true);
    } else if (authMode === 'forgot') {
      const { error } = await cloud.client.auth.resetPasswordForEmail(email, { redirectTo: redirect });
      if (error) throw error;
      setMsg('If that address has an account, a reset link is on its way.', true);
    } else if (authMode === 'reset') {
      const { data, error } = await cloud.client.auth.updateUser({ password });
      if (error) throw error;
      history.replaceState(null, '', redirect);
      await cloud.afterSignIn(data.user);
    } else if (authMode === 'team') {
      const name = $('#authTeam').value.trim();
      if (!name) throw new Error('Enter a team name.');
      const { data, error } = await cloud.client.rpc('create_team', { team_name: name });
      if (error) throw error;
      setMsg('Loading…', true); await cloud.loadTeams(); await cloud.selectTeam(data); hideAuth();
    }
  } catch (err) { setMsg(err.message); } finally { btn.disabled = false; }
}

// ---------- Top bar: team switcher and account ----------
function buildTopbar() {
  const box = document.createElement('div');
  box.className = 'cloud-bar';
  box.innerHTML = `<select id="teamSelect" aria-label="Team"></select><span id="roleBadge" class="badge"></span>
    <button id="teamBtn">Team</button><span id="cloudUser" class="muted-small"></span><button id="signOutBtn">Sign out</button>`;
  $('.top-actions').prepend(box);
  $('#teamSelect').addEventListener('change', (e) => cloud.selectTeam(e.target.value));
  $('#teamBtn').addEventListener('click', openTeamDialog);
  $('#signOutBtn').addEventListener('click', () => cloud.client.auth.signOut());
}

// ---------- Team members dialog ----------
function buildTeamDialog() {
  const d = document.createElement('dialog');
  d.id = 'teamDlg';
  d.innerHTML = `<div class="team-dlg"><h3>Team</h3><div id="teamBody"></div>
    <p id="teamErr" class="error"></p><div class="modal-actions"><button type="button" id="teamClose">Close</button></div></div>`;
  document.body.appendChild(d);
  $('#teamClose').addEventListener('click', () => d.close());
  d.addEventListener('close', () => cloud.flushPending());
  d.addEventListener('click', onTeamClick);
  d.addEventListener('change', onTeamChange);
  d.addEventListener('submit', onTeamSubmit);
}
const ROLE_OPTS = (sel) => ['owner', 'editor', 'viewer'].map((r) => `<option value="${r}" ${r === sel ? 'selected' : ''}>${r[0].toUpperCase() + r.slice(1)}</option>`).join('');
async function openTeamDialog() { $('#teamErr').textContent = ''; await renderTeam(); if (!$('#teamDlg').open) $('#teamDlg').showModal(); }
async function renderTeam() {
  const owner = cloud.role === 'owner', tid = cloud.team.id;
  const [{ data: members, error: e1 }, { data: invites }] = await Promise.all([
    cloud.client.from('team_members').select('user_id, email, role').eq('team_id', tid).order('email'),
    owner ? cloud.client.from('team_invites').select('email, role').eq('team_id', tid).order('email') : Promise.resolve({ data: [] }),
  ]);
  if (e1) { $('#teamErr').textContent = e1.message; return; }
  $('#teamBody').innerHTML = `
    ${owner ? `<form id="renameForm" class="row"><input name="name" value="${esc(cloud.team.name)}" aria-label="Team name"><button>Rename</button></form>` : `<p><strong>${esc(cloud.team.name)}</strong></p>`}
    <h4>Members</h4>
    <table class="table"><tbody>${members.map((m) => `<tr><td>${esc(m.email || m.user_id)}${m.user_id === cloud.user.id ? ' <span class="badge">you</span>' : ''}</td>
      <td>${owner && m.user_id !== cloud.user.id ? `<select data-role-user="${m.user_id}">${ROLE_OPTS(m.role)}</select>` : esc(m.role)}</td>
      <td>${owner && m.user_id !== cloud.user.id ? `<button class="danger" data-remove="${m.user_id}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table>
    ${owner ? `<h4>Pending invites</h4>
      ${invites.length ? `<table class="table"><tbody>${invites.map((i) => `<tr><td>${esc(i.email)}</td><td>${esc(i.role)}</td><td><button class="danger" data-uninvite="${esc(i.email)}">Cancel</button></td></tr>`).join('')}</tbody></table>` : '<p class="sub">None.</p>'}
      <form id="inviteForm" class="row"><input name="email" type="email" placeholder="colleague@company.com" required><select name="role">${ROLE_OPTS('editor')}</select><button class="primary">Invite</button></form>
      <p class="sub">They sign up (or sign in) with this email address and join automatically. Editors can change documentation; viewers can only look; owners also manage members.</p>` : ''}
    <h4>Other</h4>
    <div class="btn-row"><button data-act="new-team">Create another team</button>
      <button data-act="leave" class="danger">Leave team</button>${owner ? '<button data-act="delete-team" class="danger">Delete team</button>' : ''}</div>`;
}
async function run(p) { const { error } = await p; if (error) { $('#teamErr').textContent = error.message; return false; } $('#teamErr').textContent = ''; return true; }
async function onTeamClick(e) {
  const t = e.target, tid = cloud.team.id;
  if (t.dataset.remove && confirm('Remove this member from the team?')) { await run(cloud.client.from('team_members').delete().eq('team_id', tid).eq('user_id', t.dataset.remove)); renderTeam(); }
  if (t.dataset.uninvite) { await run(cloud.client.from('team_invites').delete().eq('team_id', tid).eq('email', t.dataset.uninvite)); renderTeam(); }
  const act = t.dataset.act;
  if (act === 'new-team') { $('#teamDlg').close(); showAuth('team'); $('#authSub').textContent = 'Each team has its own sites and members.'; $('#authLinks').innerHTML = '<a href="#" data-mode="cancel">Cancel</a>'; }
  if (act === 'leave') {
    const { data } = await cloud.client.from('team_members').select('user_id').eq('team_id', tid).eq('role', 'owner');
    if (cloud.role === 'owner' && data?.length <= 1) { $('#teamErr').textContent = 'You are the only owner. Make someone else an owner first, or delete the team.'; return; }
    if (!confirm(`Leave ${cloud.team.name}?`)) return;
    if (await run(cloud.client.from('team_members').delete().eq('team_id', tid).eq('user_id', cloud.user.id))) location.reload();
  }
  if (act === 'delete-team') {
    const typed = prompt(`This permanently deletes "${cloud.team.name}" and all of its documentation for everyone.\nType the team name to confirm:`);
    if (typed !== cloud.team.name) return;
    if (await run(cloud.client.from('teams').delete().eq('id', tid))) { localStorage.removeItem('rackmap.team'); location.reload(); }
  }
}
async function onTeamChange(e) {
  const uidv = e.target.dataset.roleUser; if (!uidv) return;
  await run(cloud.client.from('team_members').update({ role: e.target.value }).eq('team_id', cloud.team.id).eq('user_id', uidv));
  renderTeam();
}
async function onTeamSubmit(e) {
  e.preventDefault();
  const f = e.target, tid = cloud.team.id;
  if (f.id === 'inviteForm') {
    const email = f.email.value.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) { $('#teamErr').textContent = 'Enter a valid email.'; return; }
    if (await run(cloud.client.from('team_invites').insert({ team_id: tid, email, role: f.role.value }))) renderTeam();
  }
  if (f.id === 'renameForm') {
    const name = f.name.value.trim(); if (!name) return;
    if (await run(cloud.client.from('teams').update({ name }).eq('id', tid))) { await cloud.loadTeams(); cloud.team.name = name; renderTeam(); }
  }
}
