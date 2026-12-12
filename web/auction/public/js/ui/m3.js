// Small Material 3 component kit built on plain DOM. Screens use only these helpers,
// so the look can be changed here and in css/ without touching screen logic.
import { ICONS, VIEWBOX } from './icons.js';

// h('div.card.filled', { onclick }, child, [children], 'text')
export function h(tag, attrs, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs !== undefined && (attrs === null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value' || (k in el && typeof v !== 'string')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) return c.forEach(add);
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

// Replace an element's children, skipping null/false and flattening arrays.
export function fill(el, ...kids) {
  const out = [];
  const add = (c) => { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) return c.forEach(add); out.push(c instanceof Node ? c : document.createTextNode(String(c))); };
  kids.forEach(add);
  el.replaceChildren(...out);
  return el;
}

export function icon(name, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', VIEWBOX);
  svg.setAttribute('class', `icon ${cls}`);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.info);
  svg.append(p);
  return svg;
}

// variant: filled | tonal | outlined | text | danger | danger-text
export const btn = (label, { variant = 'filled', ic, onclick, disabled, title, type = 'button', cls = '' } = {}) =>
  h(`button.btn.ripple.${variant}${cls ? '.' + cls : ''}`, { type, onclick, disabled, title }, ic && icon(ic), label);

export const iconBtn = (ic, { onclick, title, variant = '', disabled, cls = '' } = {}) =>
  h(`button.icon-btn.ripple${variant ? '.' + variant : ''}${cls ? '.' + cls : ''}`, { type: 'button', onclick, title, 'aria-label': title, disabled }, icon(ic));

export function field(label, input, support) {
  return h('div.field', h('label', label), input, support && h('div.support', support));
}
export const input = (attrs = {}) => h('input', attrs);
export function select(options, value, attrs = {}) {
  const el = h('select', attrs, options.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return h('option', { value: v, selected: String(v) === String(value) }, l);
  }));
  return el;
}

export function chip(label, { selected, onclick, ic, dot, cls = '' } = {}) {
  return h(`button.chip.ripple${selected ? '.selected' : ''}${cls ? '.' + cls : ''}`, { type: 'button', onclick },
    selected ? icon('check') : ic ? icon(ic) : dot ? h('span.dot', { style: { background: dot } }) : null, label);
}

export function switchEl(label, checked, onchange) {
  const inp = h('input', { type: 'checkbox', role: 'switch', checked, onchange: (e) => onchange(e.target.checked) });
  return h('label.switch', inp, h('span', label));
}

export function segmented(options, value, onchange) {
  const wrap = h('div.segmented');
  for (const [v, l, ic] of options) {
    wrap.append(h(`button.ripple${v === value ? '.selected' : ''}`, { type: 'button', onclick: () => onchange(v) }, v === value ? icon('check', 's18') : ic && icon(ic, 's18'), l));
  }
  return wrap;
}

export const badge = (text, variant = '') => h(`span.badge${variant ? '.' + variant : ''}`, text);

// ---- Dialogs ----
export function dialog({ title, body, actions = [], ic, wide = false, full = false, onclose, dismissible = true }) {
  const d = h(`dialog.dialog${wide ? '.wide' : ''}${full ? '.full' : ''}`);
  const close = (v) => { d.close(); d.remove(); onclose && onclose(v); };
  d.addEventListener('cancel', (e) => { if (!dismissible) e.preventDefault(); else { e.preventDefault(); close(null); } });
  d.addEventListener('click', (e) => { if (dismissible && e.target === d) close(null); });
  const acts = h('div.d-actions');
  const render = () => {
    fill(acts, ...actions.map((a) => a instanceof Node ? a : btn(a.label, { variant: a.variant || 'text', ic: a.ic, disabled: a.disabled, onclick: async (ev) => {
      if (!a.onclick) return close(a.value ?? null);
      const b = ev.currentTarget; b.disabled = true;
      try { const r = await a.onclick(close); if (r !== false && a.close !== false) close(a.value ?? r); }
      catch (err) { snack(err.message); }
      finally { b.disabled = false; }
    } })));
  };
  render();
  d.append(h('div.d-head', ic && icon(ic), h('div.d-title', { style: ic ? { textAlign: 'center' } : {} }, title)), h('div.d-body', body), acts);
  document.body.append(d);
  d.showModal();
  return { el: d, close, setActions: (a) => { actions = a; render(); } };
}

export function confirmDialog(title, message, { ok = 'OK', danger = false, ic } = {}) {
  return new Promise((resolve) => {
    dialog({ title, ic, body: h('p.body-m', message), onclose: (v) => resolve(!!v), actions: [{ label: 'Cancel', value: false }, { label: ok, value: true, variant: danger ? 'danger' : 'filled' }] });
  });
}

// ---- Snackbar ----
let snackEl, snackTimer;
export function snack(message, action) {
  if (!snackEl) { snackEl = h('div.snackbar', { role: 'status' }); document.body.append(snackEl); }
  fill(snackEl, h('span', message), action && btn(action.label, { variant: 'text', onclick: () => { snackEl.classList.remove('show'); action.onclick(); } }));
  snackEl.classList.add('show');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => snackEl.classList.remove('show'), action ? 6000 : 3500);
}

// ---- Menu ----
export function menu(anchor, items) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const m = h('div.menu', items.filter(Boolean).map((it) => h('button.ripple', { type: 'button', onclick: () => { m.remove(); it.onclick(); } }, it.ic && icon(it.ic), it.label)));
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, hgt = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
  m.style.top = (r.bottom + hgt > innerHeight - 8 ? Math.max(8, r.top - hgt) : r.bottom) + 'px';
  setTimeout(() => document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', off, true); } }, true));
}

// Multi-select chip filter in a menu-like popover
export function multiPick(anchor, title, options, selected, onchange) {
  const sel = new Set(selected);
  const list = h('div.chip-set', { style: { padding: '8px 0' } });
  const render = () => fill(list, ...options.map((o) => chip(o, { selected: sel.has(o), onclick: () => { sel.has(o) ? sel.delete(o) : sel.add(o); render(); } })));
  render();
  dialog({ title, body: list, actions: [{ label: 'Clear', onclick: () => { sel.clear(); render(); return false; } }, { label: 'Apply', variant: 'filled', onclick: () => onchange([...sel]) }] });
}

export function avatar(text, color) {
  return h('div.avatar', { style: color ? { background: color, color: onText(color) } : {} }, String(text || '?').slice(0, 2).toUpperCase());
}
function onText(hex) {
  const m = String(hex).replace('#', '').match(/../g);
  if (!m) return '#fff';
  const [r, g, b] = m.map((x) => parseInt(x, 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#000' : '#fff';
}

export const empty = (ic, text, action) => h('div.empty', icon(ic), h('div.body-l', text), action && h('div', { style: { marginTop: '16px' } }, action));
export const spinner = () => h('div', { style: { display: 'flex', justifyContent: 'center', padding: '64px' } }, h('div.spinner'));

export function download(filename, text, type = 'text/csv') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  document.body.append(a); a.click(); a.remove();
}

// Elevate sticky bars once the page scrolls.
export function watchScroll() {
  const on = () => document.querySelectorAll('.top-bar, .tabs').forEach((el) => el.classList.toggle('scrolled', scrollY > 4));
  addEventListener('scroll', on, { passive: true });
}
