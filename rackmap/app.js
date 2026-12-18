import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { cloud } from './cloud.js';

// ---------- Constants ----------
const STORAGE_KEY = 'rackmap.v1';
const U_M = 0.04445;          // 1U in metres
const RACK_W = 0.6, RACK_D = 1.0, PLATE = 0.05;
const TYPES = {
  'switch':      { label: 'Switch',        color: '#3b82f6' },
  'patch-panel': { label: 'Patch panel',   color: '#64748b' },
  'server':      { label: 'Server',        color: '#10b981' },
  'firewall':    { label: 'Firewall',      color: '#ef4444' },
  'router':      { label: 'Router',        color: '#f59e0b' },
  'storage':     { label: 'Storage / NAS', color: '#14b8a6' },
  'ups':         { label: 'UPS',           color: '#8b5cf6' },
  'pdu':         { label: 'PDU',           color: '#a16207' },
  'wireless':    { label: 'Wireless ctrl', color: '#ec4899' },
  'shelf':       { label: 'Shelf',         color: '#94a3b8' },
  'cable-mgmt':  { label: 'Cable manager', color: '#475569' },
  'blank':       { label: 'Blank panel',   color: '#1f2937' },
  'other':       { label: 'Other',         color: '#a855f7' },
};
const STATUSES = ['active', 'planned', 'spare', 'faulty', 'decommissioned'];
const FACES = { front: 'Front', rear: 'Rear', full: 'Full depth' };

// ---------- State ----------
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
let state = cloud.enabled ? { sites: [], currentSiteId: null } : load();
const ui = { tab: 'view3d', rackId: null, deviceId: null };

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (s && Array.isArray(s.sites)) return s;
  } catch { /* fall through */ }
  return sampleData();
}
function save() {
  if (!cloud.enabled) { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); return; }
  if (cloud.team) localStorage.setItem('rackmap.site.' + cloud.team.id, state.currentSiteId || '');
  cloud.sync(state.sites);
}
const canEdit = () => !cloud.enabled || (cloud.team && cloud.role !== 'viewer');
function readOnly() {
  if (canEdit()) return false;
  toast('You have view-only access to this team.'); return true;
}
let toastTimer;
function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
}
// Give every record a fresh id (used when importing into a shared team).
function remapIds(data) {
  const m = new Map(), nid = (old) => { if (!m.has(old)) m.set(old, uid()); return m.get(old); };
  for (const st of data.sites) {
    st.id = nid(st.id);
    st.racks.forEach((r) => { r.id = nid(r.id); });
    st.devices.forEach((d) => { d.id = nid(d.id); d.rackId = nid(d.rackId); });
    st.connections.forEach((c) => { c.id = nid(c.id); c.a.deviceId = nid(c.a.deviceId); c.b.deviceId = nid(c.b.deviceId); });
  }
  data.currentSiteId = data.currentSiteId && m.get(data.currentSiteId);
  return data;
}
function commit() { save(); render(); }

function sampleData() {
  const r1 = uid(), r2 = uid();
  const d = (rack, name, type, u, size, extra = {}) => ({ id: uid(), name, type, u, size, face: 'front', manufacturer: '', model: '', serial: '', ip: '', assetTag: '', ports: 0, watts: 0, status: 'active', notes: '', rackId: rack, ...extra });
  const devices = [
    d(r1, 'PP-A', 'patch-panel', 42, 1, { ports: 24 }),
    d(r1, 'CM-1', 'cable-mgmt', 41, 1),
    d(r1, 'SW-CORE-01', 'switch', 40, 1, { manufacturer: 'Generic', model: '48p PoE', ip: '10.0.0.2', ports: 52, watts: 180 }),
    d(r1, 'FW-01', 'firewall', 38, 1, { ip: '10.0.0.1', ports: 8, watts: 60 }),
    d(r1, 'SRV-HV-01', 'server', 30, 2, { face: 'full', ip: '10.0.10.11', watts: 450 }),
    d(r1, 'NAS-01', 'storage', 26, 2, { face: 'full', ip: '10.0.10.20', watts: 120 }),
    d(r1, 'PDU-A', 'pdu', 20, 1, { face: 'rear' }),
    d(r1, 'UPS-01', 'ups', 1, 2, { face: 'full', watts: 0 }),
    d(r2, 'PP-B', 'patch-panel', 24, 1, { ports: 24 }),
    d(r2, 'SW-IDF-01', 'switch', 23, 1, { ip: '10.0.0.3', ports: 28, watts: 90 }),
    d(r2, 'Shelf', 'shelf', 20, 1),
  ];
  const sw = devices[2], fw = devices[3], idf = devices[9], srv = devices[4];
  return {
    sites: [{
      id: uid(), name: 'Main Office', address: '123 Example St', notes: 'Sample site — edit or delete it.',
      racks: [
        { id: r1, name: 'MDF Rack 1', room: 'Server room', heightU: 42, x: 0, z: 0, rot: 0, notes: '' },
        { id: r2, name: 'IDF 2nd floor', room: 'Closet 2A', heightU: 24, x: 1.2, z: 0, rot: 0, notes: 'Wall-mount' },
      ],
      devices,
      connections: [
        { id: uid(), a: { deviceId: fw.id, port: '1' }, b: { deviceId: sw.id, port: '48' }, cable: 'C-001', color: '#3b82f6', length: '1m', notes: 'LAN uplink' },
        { id: uid(), a: { deviceId: sw.id, port: '49' }, b: { deviceId: idf.id, port: '25' }, cable: 'F-010', color: '#f59e0b', length: '30m', notes: 'Fiber trunk' },
        { id: uid(), a: { deviceId: sw.id, port: '1' }, b: { deviceId: srv.id, port: 'eth0' }, cable: 'C-002', color: '#10b981', length: '2m', notes: '' },
      ],
    }],
    currentSiteId: null,
  };
}

// ---------- Helpers ----------
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const site = () => state.sites.find((s) => s.id === state.currentSiteId) || state.sites[0] || null;
const rackById = (id, s = site()) => s?.racks.find((r) => r.id === id);
const devById = (id, s = site()) => s?.devices.find((d) => d.id === id);
const rackDevices = (rackId, s = site()) => (s?.devices || []).filter((d) => d.rackId === rackId);
const typeColor = (t) => (TYPES[t] || TYPES.other).color;

function facesOf(face) { return face === 'full' ? ['front', 'rear'] : [face]; }
function conflict(rack, dev, u, size, face, s = site()) {
  if (u < 1 || u + size - 1 > rack.heightU) return `Must fit within U1–U${rack.heightU}.`;
  const want = facesOf(face);
  for (const o of rackDevices(rack.id, s)) {
    if (o.id === dev?.id) continue;
    if (!facesOf(o.face).some((f) => want.includes(f))) continue;
    if (u <= o.u + o.size - 1 && o.u <= u + size - 1) return `Overlaps ${o.name} (U${o.u}${o.size > 1 ? '–' + (o.u + o.size - 1) : ''}).`;
  }
  return null;
}
function rackUsage(rack) {
  const used = new Set();
  for (const d of rackDevices(rack.id)) for (let i = 0; i < d.size; i++) used.add(d.u + i);
  return used.size;
}
function connsFor(devId, s = site()) { return (s?.connections || []).filter((c) => c.a.deviceId === devId || c.b.deviceId === devId); }
function devLabel(id) { const d = devById(id); if (!d) return '(deleted)'; const r = rackById(d.rackId); return `${d.name}${r ? ' · ' + r.name : ''}`; }

// ---------- Modal form ----------
function openForm(title, fields, values, onSave) {
  if (readOnly()) return;
  const dlg = $('#modal'), body = $('#modalBody');
  $('#modalTitle').textContent = title;
  $('#modalError').textContent = '';
  body.innerHTML = fields.map((f) => {
    const v = values[f.name] ?? f.default ?? '';
    const cls = f.full ? 'full' : '';
    let input;
    if (f.type === 'select') {
      input = `<select name="${f.name}">${f.options.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    } else if (f.type === 'textarea') {
      input = `<textarea name="${f.name}">${esc(v)}</textarea>`;
    } else {
      input = `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" ${f.required ? 'required' : ''} ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.step ? `step="${f.step}"` : ''}>`;
    }
    return `<label class="${cls}">${esc(f.label)}${input}</label>`;
  }).join('');
  const form = $('#modalForm');
  form.onsubmit = (e) => {
    e.preventDefault();
    const out = {};
    for (const f of fields) {
      const el = form.elements[f.name];
      out[f.name] = f.type === 'number' ? Number(el.value) : el.value.trim();
    }
    const err = onSave(out);
    if (err) { $('#modalError').textContent = err; return; }
    dlg.close();
  };
  $('#modalCancel').onclick = () => dlg.close();
  dlg.showModal();
  body.querySelector('input,select,textarea')?.focus();
}

// ---------- Sites ----------
function siteForm(existing) {
  openForm(existing ? 'Edit site' : 'New site', [
    { name: 'name', label: 'Site name', required: true, full: true },
    { name: 'address', label: 'Address', full: true },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ], existing || {}, (v) => {
    if (!v.name) return 'Name is required.';
    if (existing) Object.assign(existing, v);
    else {
      const s = { id: uid(), ...v, racks: [], devices: [], connections: [] };
      state.sites.push(s); state.currentSiteId = s.id; ui.rackId = null; ui.deviceId = null;
    }
    commit(); fit3d = true;
  });
}
function deleteSite(s) {
  if (readOnly()) return;
  if (!confirm(`Delete site "${s.name}" and everything in it?`)) return;
  state.sites = state.sites.filter((x) => x.id !== s.id);
  state.currentSiteId = state.sites[0]?.id || null; ui.rackId = null; ui.deviceId = null;
  fit3d = true; commit();
}

// ---------- Racks ----------
function rackForm(existing) {
  const s = site(); if (!s) return siteForm();
  const nextX = s.racks.length ? Math.max(...s.racks.map((r) => r.x)) + 0.8 : 0;
  openForm(existing ? 'Edit rack' : 'New rack', [
    { name: 'name', label: 'Rack name', required: true },
    { name: 'room', label: 'Room / closet' },
    { name: 'heightU', label: 'Height (U)', type: 'number', min: 1, default: 42 },
    { name: 'rot', label: 'Facing (degrees)', type: 'select', options: [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']], default: 0 },
    { name: 'x', label: 'Floor position X (m)', type: 'number', step: 0.1, default: nextX },
    { name: 'z', label: 'Floor position Y (m)', type: 'number', step: 0.1, default: 0 },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ], existing || {}, (v) => {
    if (!v.name) return 'Name is required.';
    if (!(v.heightU >= 1 && v.heightU <= 60)) return 'Height must be 1–60U.';
    v.rot = Number(v.rot);
    if (existing) {
      const tooHigh = rackDevices(existing.id).find((d) => d.u + d.size - 1 > v.heightU);
      if (tooHigh) return `${tooHigh.name} would no longer fit. Move it first.`;
      Object.assign(existing, v);
    } else {
      const r = { id: uid(), ...v }; s.racks.push(r); ui.rackId = r.id; ui.deviceId = null;
    }
    commit();
  });
}
function deleteRack(r) {
  if (readOnly()) return;
  const s = site();
  if (!confirm(`Delete rack "${r.name}" and its ${rackDevices(r.id).length} device(s)?`)) return;
  const ids = new Set(rackDevices(r.id).map((d) => d.id));
  s.devices = s.devices.filter((d) => !ids.has(d.id));
  s.connections = s.connections.filter((c) => !ids.has(c.a.deviceId) && !ids.has(c.b.deviceId));
  s.racks = s.racks.filter((x) => x.id !== r.id);
  ui.rackId = s.racks[0]?.id || null; ui.deviceId = null; commit();
}

// ---------- Devices ----------
function deviceForm(existing, preset = {}) {
  const s = site(); const rack = rackById(existing?.rackId || preset.rackId || ui.rackId);
  if (!rack) { alert('Add a rack first.'); return; }
  openForm(existing ? 'Edit device' : `New device in ${rack.name}`, [
    { name: 'name', label: 'Name / hostname', required: true },
    { name: 'type', label: 'Type', type: 'select', options: Object.entries(TYPES).map(([k, t]) => [k, t.label]), default: 'switch' },
    { name: 'u', label: 'Bottom U position', type: 'number', min: 1, default: 1 },
    { name: 'size', label: 'Height (U)', type: 'number', min: 1, default: 1 },
    { name: 'face', label: 'Mounted on', type: 'select', options: Object.entries(FACES), default: 'front' },
    { name: 'status', label: 'Status', type: 'select', options: STATUSES.map((x) => [x, x[0].toUpperCase() + x.slice(1)]), default: 'active' },
    { name: 'manufacturer', label: 'Manufacturer' },
    { name: 'model', label: 'Model' },
    { name: 'serial', label: 'Serial number' },
    { name: 'assetTag', label: 'Asset tag' },
    { name: 'ip', label: 'Management IP' },
    { name: 'ports', label: 'Port count', type: 'number', min: 0, default: 0 },
    { name: 'watts', label: 'Power draw (W)', type: 'number', min: 0, default: 0 },
    { name: 'rackId', label: 'Rack', type: 'select', options: s.racks.map((r) => [r.id, r.name]), default: rack.id },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ], { ...preset, ...(existing || {}) }, (v) => {
    if (!v.name) return 'Name is required.';
    if (!(v.size >= 1)) return 'Height must be at least 1U.';
    const target = rackById(v.rackId);
    const err = conflict(target, existing, v.u, v.size, v.face);
    if (err) return err;
    if (existing) Object.assign(existing, v);
    else { const d = { id: uid(), ...v }; s.devices.push(d); ui.deviceId = d.id; }
    ui.rackId = v.rackId; commit();
  });
}
function duplicateDevice(d) {
  if (readOnly()) return;
  const rack = rackById(d.rackId);
  for (let u = d.u + d.size; u + d.size - 1 <= rack.heightU; u++) {
    if (!conflict(rack, null, u, d.size, d.face)) {
      const copy = { ...d, id: uid(), u, name: d.name + ' (copy)', serial: '', assetTag: '', ip: '' };
      site().devices.push(copy); ui.deviceId = copy.id; commit(); return;
    }
  }
  alert('No free space above this device to place a copy.');
}
function deleteDevice(d) {
  if (readOnly()) return;
  if (!confirm(`Delete ${d.name}? Its connections are removed too.`)) return;
  const s = site();
  s.devices = s.devices.filter((x) => x.id !== d.id);
  s.connections = s.connections.filter((c) => c.a.deviceId !== d.id && c.b.deviceId !== d.id);
  ui.deviceId = null; commit();
}

// ---------- Connections ----------
function connForm(existing, preset = {}) {
  const s = site();
  if (s.devices.length < 1) { alert('Add devices first.'); return; }
  const opts = s.racks.flatMap((r) => rackDevices(r.id).sort((a, b) => b.u - a.u).map((d) => [d.id, `${r.name} · U${d.u} · ${d.name}`]));
  const flat = existing ? { aDev: existing.a.deviceId, aPort: existing.a.port, bDev: existing.b.deviceId, bPort: existing.b.port, ...existing } : preset;
  openForm(existing ? 'Edit connection' : 'New connection', [
    { name: 'aDev', label: 'From device', type: 'select', options: opts },
    { name: 'aPort', label: 'From port', required: true },
    { name: 'bDev', label: 'To device', type: 'select', options: opts },
    { name: 'bPort', label: 'To port', required: true },
    { name: 'cable', label: 'Cable label / ID' },
    { name: 'length', label: 'Length' },
    { name: 'color', label: 'Cable colour', type: 'color', default: '#3b82f6' },
    { name: 'notes', label: 'Notes / VLAN', full: false },
  ], flat, (v) => {
    if (!v.aPort || !v.bPort) return 'Both ports are required.';
    if (v.aDev === v.bDev && v.aPort === v.bPort) return 'A port cannot connect to itself.';
    const used = s.connections.find((c) => c.id !== existing?.id && [c.a, c.b].some((e) => (e.deviceId === v.aDev && e.port === v.aPort) || (e.deviceId === v.bDev && e.port === v.bPort)));
    if (used) return `Port already used by cable ${used.cable || '(unlabelled)'}: ${devLabel(used.a.deviceId)} ${used.a.port} ↔ ${devLabel(used.b.deviceId)} ${used.b.port}`;
    const c = { a: { deviceId: v.aDev, port: v.aPort }, b: { deviceId: v.bDev, port: v.bPort }, cable: v.cable, length: v.length, color: v.color, notes: v.notes };
    if (existing) Object.assign(existing, c); else s.connections.push({ id: uid(), ...c });
    commit();
  });
}

// ---------- Render: chrome ----------
function render() {
  if (!site() && state.sites.length) state.currentSiteId = state.sites[0].id;
  const s = site();
  if (s) state.currentSiteId = s.id;
  if (s && !rackById(ui.rackId)) ui.rackId = s.racks[0]?.id || null;
  if (s && ui.deviceId && !devById(ui.deviceId)) ui.deviceId = null;

  $('#siteSelect').innerHTML = state.sites.map((x) => `<option value="${x.id}" ${x.id === s?.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') || '<option>No sites</option>';
  $('#editSiteBtn').disabled = !s;

  $('#rackList').innerHTML = s ? s.racks.map((r) => {
    const used = rackUsage(r), devs = rackDevices(r.id).length;
    return `<li data-id="${r.id}" class="${r.id === ui.rackId ? 'active' : ''}">
      <strong>${esc(r.name)}</strong><small>${esc(r.room || '—')} · ${r.heightU}U · ${devs} device${devs === 1 ? '' : 's'}</small>
      <div class="bar"><span style="width:${(used / r.heightU) * 100}%"></span></div></li>`;
  }).join('') || '<li class="empty" style="padding:12px">No racks yet</li>' : '';
  $('#siteInfo').textContent = s ? [s.address, s.notes].filter(Boolean).join('\n') : 'Create a site to get started.';

  renderDetails();
  if (ui.tab === 'elevation') renderElevation();
  if (ui.tab === 'inventory') renderInventory();
  if (ui.tab === 'connections') renderConnections();
  build3d();
}

function renderDetails() {
  const el = $('#details'), s = site();
  const d = ui.deviceId && devById(ui.deviceId);
  if (d) {
    const r = rackById(d.rackId), t = TYPES[d.type] || TYPES.other;
    const rows = [['Type', `<span class="swatch" style="background:${t.color}"></span>${esc(t.label)}`], ['Rack', esc(r?.name)],
      ['Position', `U${d.u}${d.size > 1 ? '–' + (d.u + d.size - 1) : ''} · ${FACES[d.face]}`], ['Status', esc(d.status)],
      ['Manufacturer', esc(d.manufacturer)], ['Model', esc(d.model)], ['Serial', esc(d.serial)], ['Asset tag', esc(d.assetTag)],
      ['Mgmt IP', d.ip ? `<a href="http://${esc(d.ip)}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(d.ip)}</a>` : ''],
      ['Ports', d.ports || ''], ['Power', d.watts ? d.watts + ' W' : '']].filter(([, v]) => v !== '' && v !== undefined);
    const conns = connsFor(d.id);
    el.innerHTML = `<h3>${esc(d.name)}</h3><div class="sub">${esc([d.manufacturer, d.model].filter(Boolean).join(' ') || t.label)}</div>
      <dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      ${d.notes ? `<h4>Notes</h4><div style="white-space:pre-wrap;font-size:13px">${esc(d.notes)}</div>` : ''}
      <div class="btn-row"><button data-act="edit-dev">Edit</button><button data-act="dup-dev">Duplicate</button><button data-act="conn-dev">+ Connection</button><button data-act="del-dev" class="danger">Delete</button></div>
      <h4>Connections (${conns.length})</h4>
      ${conns.map((c) => { const [me, other] = c.a.deviceId === d.id ? [c.a, c.b] : [c.b, c.a];
        return `<div class="conn-item" data-conn="${c.id}"><span class="swatch" style="background:${esc(c.color)}"></span>Port <b>${esc(me.port)}</b> → ${esc(devLabel(other.deviceId))} port <b>${esc(other.port)}</b>${c.cable ? ` <small>(${esc(c.cable)})</small>` : ''}</div>`; }).join('') || '<div class="sub">None documented.</div>'}`;
    return;
  }
  const r = ui.rackId && rackById(ui.rackId);
  if (r) {
    const devs = rackDevices(r.id), used = rackUsage(r);
    const watts = devs.reduce((a, x) => a + (Number(x.watts) || 0), 0);
    const byType = {}; devs.forEach((x) => { byType[x.type] = (byType[x.type] || 0) + 1; });
    el.innerHTML = `<h3>${esc(r.name)}</h3><div class="sub">${esc(r.room || 'No room set')}</div>
      <div class="stat"><span>Height</span><span>${r.heightU}U</span></div>
      <div class="stat"><span>Used / free</span><span>${used}U / ${r.heightU - used}U</span></div>
      <div class="stat"><span>Devices</span><span>${devs.length}</span></div>
      <div class="stat"><span>Est. power draw</span><span>${watts} W</span></div>
      ${Object.entries(byType).map(([k, n]) => `<div class="stat"><span><span class="swatch" style="background:${typeColor(k)}"></span>${esc(TYPES[k]?.label || k)}</span><span>${n}</span></div>`).join('')}
      ${r.notes ? `<h4>Notes</h4><div style="white-space:pre-wrap;font-size:13px">${esc(r.notes)}</div>` : ''}
      <div class="btn-row"><button data-act="add-dev" class="primary">+ Device</button><button data-act="edit-rack">Edit rack</button><button data-act="del-rack" class="danger">Delete</button></div>`;
    return;
  }
  el.innerHTML = s
    ? `<h3>${esc(s.name)}</h3><div class="sub">${esc(s.address || '')}</div><p class="sub">Add a rack to start documenting this site.</p>
       <div class="btn-row"><button data-act="add-rack" class="primary">+ Rack</button><button data-act="del-site" class="danger">Delete site</button></div>`
    : `<h3>Welcome</h3><p class="sub">Create your first site.</p><div class="btn-row"><button data-act="add-site" class="primary">+ Site</button></div>`;
}

// ---------- Render: elevation ----------
function renderElevation() {
  const r = rackById(ui.rackId), host = $('#elevation');
  $('#elevTitle').textContent = r ? `${r.name} — ${r.room || ''}` : '';
  $('#addDeviceBtn').disabled = !r;
  if (!r) { host.innerHTML = '<div class="empty">Select or add a rack.</div>'; return; }
  const uPx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 22;
  const nums = Array.from({ length: r.heightU }, (_, i) => `<div>${r.heightU - i}</div>`).join('');
  const col = (face) => {
    const slots = Array.from({ length: r.heightU }, (_, i) => `<div class="u-slot" data-u="${i + 1}" data-face="${face}" style="bottom:${i * uPx}px" title="U${i + 1} — click to add"></div>`).join('');
    const devs = rackDevices(r.id).filter((d) => facesOf(d.face).includes(face)).map((d) => {
      const ghost = d.face === 'full' && face === 'rear';
      return `<div class="dev ${ghost ? 'ghost' : ''} ${d.id === ui.deviceId ? 'selected' : ''}" data-id="${d.id}" style="bottom:${(d.u - 1) * uPx}px;height:${d.size * uPx}px;background:${typeColor(d.type)}" title="${esc(d.name)}">
        <span class="dname">${esc(d.name)}</span><span class="dmeta">${esc(d.ip || d.model || '')}</span></div>`;
    }).join('');
    return `<div class="elev-col"><h4>${FACES[face]}</h4><div class="rack-frame"><div class="u-nums">${nums}</div>
      <div class="u-slots" style="height:${r.heightU * uPx}px">${slots}${devs}</div><div class="u-nums">${nums}</div></div></div>`;
  };
  host.innerHTML = col('front') + col('rear');
  host.dataset.upx = uPx;
}

// Drag devices vertically in the elevation view
let drag = null;
$('#elevation').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.dev'); if (!el) return;
  const d = devById(el.dataset.id); if (!d) return;
  if (!canEdit()) { ui.deviceId = d.id; render(); return; }
  drag = { el, d, startY: e.clientY, startU: d.u, newU: d.u, moved: false, uPx: Number($('#elevation').dataset.upx) };
  el.setPointerCapture(e.pointerId);
});
$('#elevation').addEventListener('pointermove', (e) => {
  if (!drag) return;
  const delta = Math.round((drag.startY - e.clientY) / drag.uPx);
  if (Math.abs(drag.startY - e.clientY) > 4) drag.moved = true;
  if (!drag.moved) return;
  const r = rackById(drag.d.rackId);
  drag.newU = Math.max(1, Math.min(r.heightU - drag.d.size + 1, drag.startU + delta));
  drag.el.classList.add('dragging');
  drag.el.style.bottom = (drag.newU - 1) * drag.uPx + 'px';
  drag.el.classList.toggle('invalid', !!conflict(r, drag.d, drag.newU, drag.d.size, drag.d.face));
});
$('#elevation').addEventListener('pointerup', () => {
  if (!drag) return;
  const { d, moved, newU } = drag; drag = null;
  if (!moved) { ui.deviceId = d.id; render(); return; }
  if (!conflict(rackById(d.rackId), d, newU, d.size, d.face)) d.u = newU;
  ui.deviceId = d.id; commit();
});
$('#elevation').addEventListener('click', (e) => {
  const slot = e.target.closest('.u-slot');
  if (slot) deviceForm(null, { u: Number(slot.dataset.u), face: slot.dataset.face, rackId: ui.rackId });
});

// ---------- Render: inventory ----------
let invSort = { key: 'rack', dir: 1 };
const INV_COLS = [['name', 'Name'], ['type', 'Type'], ['rack', 'Rack'], ['u', 'U'], ['face', 'Face'], ['status', 'Status'], ['manufacturer', 'Make'], ['model', 'Model'], ['serial', 'Serial'], ['assetTag', 'Asset'], ['ip', 'IP'], ['watts', 'W']];
function inventoryRows() {
  const s = site(); if (!s) return [];
  const q = $('#invFilter').value.toLowerCase(), t = $('#invType').value;
  return s.devices.map((d) => ({ ...d, rack: rackById(d.rackId)?.name || '' }))
    .filter((d) => (!t || d.type === t) && (!q || INV_COLS.some(([k]) => String(d[k] ?? '').toLowerCase().includes(q)) || (d.notes || '').toLowerCase().includes(q)))
    .sort((a, b) => {
      const k = invSort.key, av = a[k], bv = b[k];
      const c = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true });
      return (c || (b.u - a.u)) * invSort.dir;
    });
}
function renderInventory() {
  const rows = inventoryRows();
  $('#invTable').innerHTML = `<thead><tr>${INV_COLS.map(([k, l]) => `<th data-sort="${k}">${l}${invSort.key === k ? (invSort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((d) => `<tr data-id="${d.id}">${INV_COLS.map(([k]) => `<td>${k === 'type' ? `<span class="swatch" style="background:${typeColor(d.type)}"></span>${esc(TYPES[d.type]?.label || d.type)}` : k === 'face' ? FACES[d.face] : esc(d[k] || (k === 'u' ? d.u : ''))}</td>`).join('')}</tr>`).join('')}</tbody>`;
  if (!rows.length) $('#invTable').innerHTML += '<tbody><tr><td colspan="12" class="empty">No devices.</td></tr></tbody>';
}
function exportCsv() {
  const rows = inventoryRows();
  const cols = [...INV_COLS.map(([k]) => k), 'size', 'ports', 'notes'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(','), ...rows.map((d) => cols.map((k) => q(d[k])).join(','))].join('\n');
  download(`${site().name}-inventory.csv`, csv, 'text/csv');
}

// ---------- Render: connections ----------
function renderConnections() {
  const s = site(); const q = $('#connFilter').value.toLowerCase();
  const rows = (s?.connections || []).map((c) => ({ c, a: devLabel(c.a.deviceId), b: devLabel(c.b.deviceId) }))
    .filter(({ c, a, b }) => !q || [a, b, c.a.port, c.b.port, c.cable, c.notes, c.length].join(' ').toLowerCase().includes(q));
  $('#connTable').innerHTML = `<thead><tr><th>Cable</th><th>From</th><th>Port</th><th>To</th><th>Port</th><th>Length</th><th>Notes</th><th></th></tr></thead>
    <tbody>${rows.map(({ c, a, b }) => `<tr data-conn="${c.id}"><td><span class="swatch" style="background:${esc(c.color)}"></span>${esc(c.cable || '—')}</td><td>${esc(a)}</td><td>${esc(c.a.port)}</td><td>${esc(b)}</td><td>${esc(c.b.port)}</td><td>${esc(c.length)}</td><td>${esc(c.notes)}</td><td><button class="danger" data-del-conn="${c.id}">Delete</button></td></tr>`).join('')
    || '<tr><td colspan="8" class="empty">No connections documented.</td></tr>'}</tbody>`;
}

// ---------- 3D view ----------
const viewer = $('#viewer');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
viewer.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0f1419');
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
camera.position.set(3, 2.5, 4);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 1, 0);
scene.add(new THREE.HemisphereLight('#ffffff', '#334155', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(4, 8, 6); scene.add(sun);
const grid = new THREE.GridHelper(40, 80, '#2a3441', '#1c2430'); scene.add(grid);
const world = new THREE.Group(); scene.add(world);
let pickables = [], fit3d = true;

function labelTexture(text, bg, w, h, fontPx) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (bg !== 'transparent') { g.fillStyle = '#0003'; g.fillRect(0, h - 3, w, 3); }
  g.fillStyle = '#fff'; g.font = `600 ${fontPx}px system-ui, sans-serif`; g.textBaseline = 'middle';
  g.fillText(text, 14, h / 2, w - 28);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function disposeTree(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    mats.forEach((m) => { m.map?.dispose(); m.dispose(); });
  });
}

function build3d() {
  disposeTree(world); world.clear(); pickables = [];
  const s = site(); if (!s) return;
  const frameMat = new THREE.MeshStandardMaterial({ color: '#2b313b', metalness: 0.6, roughness: 0.5 });
  const selMat = new THREE.MeshStandardMaterial({ color: '#3b82f6', metalness: 0.3, roughness: 0.5 });
  for (const r of s.racks) {
    const g = new THREE.Group();
    g.position.set(r.x || 0, 0, r.z || 0);
    g.rotation.y = THREE.MathUtils.degToRad(r.rot || 0);
    const H = r.heightU * U_M + PLATE * 2;
    const mat = r.id === ui.rackId ? selMat : frameMat;
    const post = new THREE.BoxGeometry(0.04, H, 0.04);
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const m = new THREE.Mesh(post, mat); m.position.set(px * (RACK_W / 2 - 0.02), H / 2, pz * (RACK_D / 2 - 0.02));
      m.userData = { rackId: r.id }; g.add(m); pickables.push(m);
    }
    for (const y of [PLATE / 2, H - PLATE / 2]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(RACK_W, PLATE, RACK_D), frameMat);
      p.position.y = y; p.userData = { rackId: r.id }; g.add(p); pickables.push(p);
    }
    for (const d of rackDevices(r.id)) {
      const h = d.size * U_M - 0.002, w = 0.48;
      const depth = d.face === 'full' ? RACK_D - 0.1 : ['patch-panel', 'cable-mgmt', 'blank'].includes(d.type) ? 0.12 : 0.45;
      const z = d.face === 'full' ? 0 : d.face === 'front' ? RACK_D / 2 - 0.04 - depth / 2 : -RACK_D / 2 + 0.04 + depth / 2;
      const color = new THREE.Color(typeColor(d.type));
      const base = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.55), metalness: 0.4, roughness: 0.6 });
      const tex = labelTexture(d.name, typeColor(d.type), 512, Math.max(40, 40 * d.size), Math.min(26, 18 + d.size * 4));
      const face = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.2, roughness: 0.6 });
      const mats = [base, base, base, base, d.face === 'rear' ? base : face, d.face === 'rear' ? face : base];
      if (d.id === ui.deviceId) mats.forEach((m) => { m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = 0.25; });
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), mats);
      m.position.set(0, PLATE + (d.u - 1) * U_M + (d.size * U_M) / 2, z);
      m.userData = { deviceId: d.id, rackId: r.id };
      g.add(m); pickables.push(m);
    }
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(r.name, '#1c2430', 512, 64, 30), depthTest: false }));
    sprite.scale.set(0.8, 0.1, 1); sprite.position.set(0, H + 0.12, 0); sprite.renderOrder = 10;
    g.add(sprite);
    world.add(g);
  }
  if (fit3d && s.racks.length) {
    fit3d = false;
    const box = new THREE.Box3().setFromObject(world), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const dist = Math.max(size.x, size.y, size.z) * 1.6 + 1.5;
    controls.target.copy(c); camera.position.set(c.x + dist * 0.55, c.y + dist * 0.35, c.z + dist);
  }
}
function focusRack(id) {
  const g = world.children[site().racks.findIndex((r) => r.id === id)]; if (!g) return;
  const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
  const off = camera.position.clone().sub(controls.target);
  controls.target.copy(c); camera.position.copy(c).add(off);
}

function resize() {
  const w = viewer.clientWidth, h = viewer.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewer);
renderer.setAnimationLoop(() => { if (ui.tab === 'view3d') { controls.update(); renderer.render(scene, camera); } });

const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4 || e.button !== 0) return;
  const rect = renderer.domElement.getBoundingClientRect();
  ptr.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(pickables)[0];
  if (hit) { ui.rackId = hit.object.userData.rackId; ui.deviceId = hit.object.userData.deviceId || null; }
  else ui.deviceId = null;
  render();
});
renderer.domElement.addEventListener('dblclick', () => { if (ui.deviceId) deviceForm(devById(ui.deviceId)); });

// ---------- Search ----------
function runSearch(q) {
  const box = $('#searchResults');
  q = q.trim().toLowerCase();
  if (!q) { box.classList.add('hidden'); return; }
  const hits = [];
  for (const s of state.sites) {
    for (const r of s.racks) if ([r.name, r.room].join(' ').toLowerCase().includes(q)) hits.push({ s, r, label: r.name, sub: `Rack · ${s.name}` });
    for (const d of s.devices) {
      const hay = [d.name, d.ip, d.serial, d.model, d.manufacturer, d.assetTag, d.notes].join(' ').toLowerCase();
      if (hay.includes(q)) { const r = rackById(d.rackId, s); hits.push({ s, r, d, label: d.name, sub: `${[d.ip, d.model].filter(Boolean).join(' · ')} — ${s.name} / ${r?.name} U${d.u}` }); }
    }
  }
  box.innerHTML = hits.slice(0, 30).map((h, i) => `<div data-i="${i}">${esc(h.label)}<small>${esc(h.sub)}</small></div>`).join('') || '<div><small>No matches</small></div>';
  box.classList.remove('hidden');
  box.onclick = (e) => {
    const h = hits[e.target.closest('[data-i]')?.dataset.i]; if (!h) return;
    if (state.currentSiteId !== h.s.id) fit3d = true;
    state.currentSiteId = h.s.id; ui.rackId = h.r?.id; ui.deviceId = h.d?.id || null;
    box.classList.add('hidden'); $('#searchInput').value = '';
    save(); render(); focusRack(ui.rackId);
  };
}

// ---------- Import / export ----------
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name.replace(/[^\w.-]+/g, '_');
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Events ----------
function setTab(t) {
  ui.tab = t;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.id === 'tab-' + t));
  render(); if (t === 'view3d') resize();
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
$('#siteSelect').addEventListener('change', (e) => { state.currentSiteId = e.target.value; ui.rackId = null; ui.deviceId = null; fit3d = true; commit(); });
$('#addSiteBtn').addEventListener('click', () => siteForm());
$('#editSiteBtn').addEventListener('click', () => site() && siteForm(site()));
$('#addRackBtn').addEventListener('click', () => rackForm());
$('#addDeviceBtn').addEventListener('click', () => deviceForm(null, { rackId: ui.rackId }));
$('#addConnBtn').addEventListener('click', () => connForm());
$('#printBtn').addEventListener('click', () => window.print());
$('#csvBtn').addEventListener('click', exportCsv);
$('#invFilter').addEventListener('input', renderInventory);
$('#invType').innerHTML += Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('');
$('#invType').addEventListener('change', renderInventory);
$('#connFilter').addEventListener('input', renderConnections);
$('#searchInput').addEventListener('input', (e) => runSearch(e.target.value));
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) $('#searchResults').classList.add('hidden'); });

$('#rackList').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  ui.rackId = li.dataset.id; ui.deviceId = null; render(); focusRack(ui.rackId);
});
$('#rackList').addEventListener('dblclick', (e) => { const li = e.target.closest('li[data-id]'); if (li) rackForm(rackById(li.dataset.id)); });
$('#invTable').addEventListener('click', (e) => {
  const th = e.target.closest('th[data-sort]');
  if (th) { invSort = { key: th.dataset.sort, dir: invSort.key === th.dataset.sort ? -invSort.dir : 1 }; renderInventory(); return; }
  const tr = e.target.closest('tr[data-id]'); if (!tr) return;
  const d = devById(tr.dataset.id); ui.deviceId = d.id; ui.rackId = d.rackId; render();
});
$('#invTable').addEventListener('dblclick', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) deviceForm(devById(tr.dataset.id)); });
$('#connTable').addEventListener('click', (e) => {
  const del = e.target.closest('[data-del-conn]');
  if (del) { if (confirm('Delete this connection?')) { site().connections = site().connections.filter((c) => c.id !== del.dataset.delConn); commit(); } return; }
  const tr = e.target.closest('tr[data-conn]'); if (tr) connForm(site().connections.find((c) => c.id === tr.dataset.conn));
});
$('#details').addEventListener('click', (e) => {
  const ci = e.target.closest('[data-conn]');
  if (ci) { connForm(site().connections.find((c) => c.id === ci.dataset.conn)); return; }
  const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
  const d = devById(ui.deviceId), r = rackById(ui.rackId);
  ({
    'edit-dev': () => deviceForm(d), 'dup-dev': () => duplicateDevice(d), 'del-dev': () => deleteDevice(d),
    'conn-dev': () => connForm(null, { aDev: d.id }),
    'add-dev': () => deviceForm(null, { rackId: r.id }), 'edit-rack': () => rackForm(r), 'del-rack': () => deleteRack(r),
    'add-rack': () => rackForm(), 'add-site': () => siteForm(), 'del-site': () => deleteSite(site()),
  })[act]?.();
});
$('#exportBtn').addEventListener('click', () => download(`rackmap-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 2), 'application/json'));
$('#importBtn').addEventListener('click', () => { if (!readOnly()) $('#importFile').click(); });
$('#importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.sites)) throw new Error('Not a RackMap backup file.');
    if (!confirm(`Replace all ${cloud.enabled ? 'of this team’s' : 'current'} data with ${data.sites.length} site(s) from ${f.name}?`)) return;
    state = cloud.enabled ? remapIds(data) : data; ui.rackId = null; ui.deviceId = null; fit3d = true; commit();
  } catch (err) { alert('Import failed: ' + err.message); }
  e.target.value = '';
});
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select,dialog')) return;
  if (e.key === 'Escape') { ui.deviceId = null; render(); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && ui.deviceId) deleteDevice(devById(ui.deviceId));
});

$('#modal').addEventListener('close', () => cloud.enabled && cloud.flushPending());

if (cloud.enabled) {
  render();
  cloud.start({
    onError: toast,
    onData(sites, teamId, switched) {
      state.sites = sites;
      if (switched) {
        state.currentSiteId = localStorage.getItem('rackmap.site.' + teamId) || null;
        ui.rackId = null; ui.deviceId = null; fit3d = true;
        offerLocalCopy(teamId);
      }
      render();
    },
  }).catch((e) => toast(e.message));
} else {
  render();
}
resize();

// First time in an empty team: offer to copy data saved in this browser before sign-in existed.
function offerLocalCopy(teamId) {
  if (state.sites.length || !canEdit() || localStorage.getItem('rackmap.offered.' + teamId)) return;
  let local; try { local = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { return; }
  if (!local?.sites?.length) return;
  localStorage.setItem('rackmap.offered.' + teamId, '1');
  if (!confirm(`This browser has ${local.sites.length} site(s) saved locally. Copy them into "${cloud.team.name}" so your team can see them?`)) return;
  state = remapIds(local); commit();
}
