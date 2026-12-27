// h('button.primary', { onclick }, 'Save'). Text is always inserted as text, never as HTML.
export function h(tag, props, ...kids) {
  if (props instanceof Node || typeof props !== 'object' || props === null || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('aria-') && typeof v === 'boolean') { el.setAttribute(k, v); continue; }
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'data') Object.assign(el.dataset, v);
    else if (k in el && !['list', 'form', 'width', 'height'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false && k !== true));
  if (name === 'select' && props.value !== undefined) el.value = props.value;
  return el;
}
export const $ = s => document.querySelector(s);
export const option = (value, label, selected) => h('option', { value, selected }, label);
export const sentences = parts => parts.filter(Boolean).map(p => String(p).replace(/\.$/, '')).join('. ');
export const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';

let toastTimer;
export function toast(text, bad) {
  const t = $('#toast'); t.textContent = text; t.className = bad ? 'show bad' : 'show';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = '', bad ? 6000 : 3500);
}
export function dialog(title, content, { wide } = {}) {
  const d = h('dialog', { class: wide ? 'wide' : '', onclose: () => d.remove(), onclick: e => { if (e.target === d) d.close(); } },
    h('header', h('h2', title), h('button.icon', { 'aria-label': 'Close', onclick: () => d.close() }, '×')), h('div.body', content));
  document.body.append(d); d.showModal(); return d;
}
export const confirmBox = (title, text, action) => new Promise(res => {
  let ok = false;
  const d = dialog(title, [h('p', text), h('div.actions', h('button', { onclick: () => d.close() }, 'Cancel'), h('button.danger', { onclick: () => { ok = true; d.close(); } }, action))]);
  d.addEventListener('close', () => res(ok));
});
export function askText(title, label, value = '', action = 'Save') {
  return new Promise(res => {
    let out = null; const input = h('input', { value, maxLength: 60, required: true });
    const d = dialog(title, h('form', { onsubmit: e => { e.preventDefault(); out = input.value.trim(); d.close(); } }, h('label.field', label, input), h('div.actions', h('button.primary', action))));
    d.addEventListener('close', () => res(out || null)); input.select();
  });
}
// Searchable list. items: [{ title, meta, text, value, link }]
export function picker(title, items, { custom, filters } = {}) {
  return new Promise(res => {
    let out = null, on = filters?.[0]?.id;
    const pick = v => { out = v; d.close(); };
    const list = h('ul.picker'), search = h('input', { type: 'search', placeholder: 'Search by name or trait', 'aria-label': 'Search', oninput: draw });
    const tabs = filters && h('div.tabs', filters.map(f => h('button', { data: { f: f.id }, onclick: () => { on = f.id; draw(); } }, f.label)));
    function draw() {
      const q = search.value.trim().toLowerCase(), f = filters?.find(x => x.id === on);
      tabs?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === on));
      const hit = items.filter(i => (!f?.test || f.test(i)) && (!q || `${i.title} ${i.meta ?? ''} ${i.text ?? ''}`.toLowerCase().includes(q))).sort((a, b) => q ? b.title.toLowerCase().startsWith(q) - a.title.toLowerCase().startsWith(q) : 0);
      list.replaceChildren(...hit.slice(0, 150).map(i => h('li', h('button', { onclick: () => pick(i.value) }, h('strong', i.title), i.meta && h('small', i.meta), i.text && h('span', i.text)), i.link && h('a', { href: i.link, target: '_blank', rel: 'noreferrer', title: `Read the rules for ${i.title}` }, 'Rules'))),
        ...(hit.length > 150 ? [h('li.hint', `${hit.length - 150} more. Keep typing to narrow the list.`)] : []), ...(hit.length ? [] : [h('li.hint', custom ? 'Nothing by that name. You can add it as your own below.' : 'Nothing matches that search.')]));
    }
    const d = dialog(title, [search, tabs, list, custom && h('div.actions', h('button', { onclick: () => search.value.trim() ? pick(custom(search.value.trim())) : search.focus() }, 'Add what I typed as a custom entry'))], { wide: true });
    d.addEventListener('close', () => res(out)); draw(); search.focus();
  });
}
export function saveFile(name, data) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: name.replace(/[^\p{L}\p{N} _.-]/gu, '') });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}
export const openFile = accept => new Promise(res => { const i = h('input', { type: 'file', accept, onchange: () => res(i.files[0] ?? null), oncancel: () => res(null) }); i.click(); });
