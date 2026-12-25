import * as M from './model.js';
import { scan, warmUp } from './scanner.js';

// Storage

const KEY = 'class-inventory';
let rooms = [];
let saveBlocked = false;

function load() {
  let text = null;
  try {
    text = localStorage.getItem(KEY);
    rooms = text ? M.parseData(text) : [];
  } catch {
    rooms = [];
    try {
      // Keep the unreadable data so nothing is lost.
      if (text) localStorage.setItem(`${KEY}.corrupt-${Date.now()}`, text);
      else saveBlocked = true;
    } catch {
      saveBlocked = true;
    }
    return saveBlocked
      ? 'The browser does not let this page save data. Turn off private mode or allow site data.'
      : 'The saved data was not readable. The app kept a copy and started with an empty list.';
  }
  return null;
}

function save() {
  render();
  try {
    if (saveBlocked) throw new Error('Storage is not available');
    localStorage.setItem(KEY, M.toJson(rooms));
  } catch (e) {
    notice('Not Saved', `The browser did not save the last change. Make a backup now. (${e.message})`);
  }
}

// DOM helpers

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const ICONS = {
  add: 'M12 5v14M5 12h14',
  share: 'M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  fields: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  edit: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
  scan: 'M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4M7 8v8M10 8v8M13 8v8M17 8v8',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  remove: 'M6 12h12',
};
function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
  return t.content.firstChild;
}
const iconButton = (name, label, onclick, disabled = false) =>
  h('button', { class: 'icon', 'aria-label': label, title: label, onclick, disabled }, icon(name));

// Dialogs

const openDialogs = new Set();

/** Shows a dialog. build(close) returns its content. Resolves to the close value. */
function dialog(build, className = '') {
  return new Promise((resolve) => {
    let value = null;
    const d = h('dialog', { class: className });
    const close = (v = null) => {
      value = v;
      d.close();
    };
    d.append(build(close));
    d.addEventListener('close', () => {
      openDialogs.delete(close);
      d.remove();
      resolve(value);
    });
    d.addEventListener('click', (e) => e.target === d && className === 'sheet' && close());
    openDialogs.add(close);
    document.body.append(d);
    d.showModal();
    d.querySelector('[data-focus]')?.select();
  });
}

const notice = (title, message) =>
  dialog((close) => h('div', {}, h('h2', {}, title), h('p', {}, message), h('footer', {}, h('button', { onclick: () => close() }, 'OK'))));

const confirmAction = (title, message, action = 'Delete') =>
  dialog((close) =>
    h('div', {}, h('h2', {}, title), h('p', {}, message),
      h('footer', {}, h('button', { onclick: () => close(false) }, 'Cancel'), h('button', { class: 'danger', onclick: () => close(true) }, action))));

/** Asks for one or more texts. Returns null on cancel. */
function prompt({ title, message, action = 'Save', fields, extra }) {
  return dialog((close) => {
    const inputs = fields.map((f, i) =>
      h('input', {
        value: f.initial ?? '', placeholder: f.placeholder, 'aria-label': f.placeholder, autocomplete: 'off',
        autocapitalize: f.code ? 'off' : 'sentences', autocorrect: f.code && 'off', spellcheck: f.code && 'false', 'data-focus': i === 0,
      }));
    const ok = h('button', { type: 'submit', class: 'primary' }, action);
    const check = () => (ok.disabled = fields.some((f, i) => f.required !== false && !inputs[i].value.trim()));
    const form = h('form', {
      oninput: check,
      onsubmit: (e) => {
        e.preventDefault();
        close(inputs.map((i) => i.value.trim()));
      },
    }, h('h2', {}, title), message && h('p', {}, message), inputs, extra?.(inputs, check),
    h('footer', {}, h('button', { type: 'button', onclick: () => close() }, 'Cancel'), ok));
    check();
    return form;
  });
}

async function actions(title, list) {
  const run = await dialog((close) =>
    h('div', {}, h('p', {}, title),
      list.map((a) => h('button', { class: a.danger && 'danger', onclick: () => close(a.run) }, a.label)),
      h('button', { class: 'cancel', onclick: () => close() }, 'Cancel')), 'sheet');
  run?.();
}

// Files

const fileDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function sendFiles(files) {
  // Phones get the share sheet. Computers get a download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const a = h('a', { href: url, download: file.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    await new Promise((r) => setTimeout(r, 300));
  }
}

function exportCsv(list) {
  // The byte order mark lets Excel show non-Latin text correctly.
  return sendFiles(list.map((r) => {
    const name = r.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'room';
    return new File(['\ufeff' + M.roomToCsv(r)], `${name}_${fileDate()}.csv`, { type: 'text/csv' });
  }));
}

function backup() {
  const url = URL.createObjectURL(new Blob([M.toJson(rooms)], { type: 'application/json' }));
  const a = h('a', { href: url, download: `inventory_${fileDate()}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function restore() {
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.remove();
    if (!file) return;
    let loaded;
    try {
      loaded = M.parseData(await file.text());
    } catch {
      return notice('Cannot Read File', 'Select a backup file (.json) from this app.');
    }
    const same = loaded.filter((r) => rooms.some((x) => x.id === r.id));
    if (same.length && !(await confirmAction('Replace classrooms?', `The backup replaces: ${same.map((r) => r.name).join(', ')}. Other classrooms stay.`, 'Replace'))) return;
    for (const r of loaded) {
      const i = rooms.findIndex((x) => x.id === r.id);
      if (i < 0) rooms.push(r);
      else rooms[i] = r;
    }
    save();
  });
  document.body.append(input);
  input.click();
}

// Navigation: #/room/item/unit, #/room/item/new, #/room/item/fields

const parts = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
const hash = (...p) => '#/' + p.join('/');
const trail = [location.hash || '#/'];
const scrolls = new Map();

function go(target) {
  scrolls.set(trail.at(-1), scrollY);
  location.hash = target;
}
function replace(target) {
  trail[trail.length - 1] = target;
  location.replace(target);
}
function back(parent) {
  if (trail.at(-2) === parent) history.back();
  else replace(parent);
}

window.addEventListener('hashchange', () => {
  const now = location.hash || '#/';
  let y = 0;
  if (trail.at(-2) === now) {
    trail.pop();
    y = scrolls.get(now) ?? 0;
  } else if (trail.at(-1) !== now) trail.push(now);
  for (const close of [...openDialogs]) close();
  render();
  scrollTo(0, y);
});

window.addEventListener('storage', (e) => {
  if (e.key !== KEY && e.key !== null) return;
  for (const close of [...openDialogs]) close();
  load();
  render();
});

function find([roomId, itemId, number]) {
  const room = rooms.find((r) => r.id === roomId);
  const item = room?.items.find((i) => i.id === itemId);
  const unit = item?.units.find((u) => String(u.number) === number);
  return { room, item, unit };
}

// Screens

const page = ({ title, parent, parentTitle, buttons = [], small }, ...body) => [
  h('header', { class: 'bar' },
    parent ? h('button', { class: 'back', onclick: () => back(parent) }, icon('back'), h('span', {}, parentTitle)) : h('span'),
    small && h('strong', {}, title),
    h('div', {}, buttons)),
  h('main', {}, !small && h('h1', {}, title), body),
];

const empty = (title, message, label, run) =>
  h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, message), h('button', { class: 'filled', onclick: run }, label));

const row = ({ title, subtitle, info, status, open, more }) =>
  h('li', {},
    h('button', { class: 'row', onclick: open },
      status && h('i', { class: `dot ${status}` }),
      h('span', { class: 'text' }, h('b', {}, title), subtitle && h('small', {}, subtitle)),
      info && h('span', { class: `info ${info.done ? 'done' : ''}` }, info.text)),
    iconButton('more', `Actions for ${title}`, more));

const DELETE = (run) => ({ label: 'Delete', danger: true, run });

function roomsScreen() {
  const add = async () => {
    const v = await prompt({ title: 'New Classroom', action: 'Create', fields: [{ placeholder: 'e.g. Computer Class 204' }] });
    if (v) {
      rooms.push(M.newRoom(v[0]));
      save();
      navigator.storage?.persist?.().catch(() => {});
    }
  };
  const more = (room) => actions(room.name, [
    { label: 'Rename', run: async () => {
      const v = await prompt({ title: 'Rename Classroom', fields: [{ initial: room.name, placeholder: 'Name' }] });
      if (v) {
        room.name = v[0];
        save();
      }
    } },
    { label: 'Export CSV', run: () => exportCsv([room]) },
    DELETE(async () => {
      if (await confirmAction(`Delete "${room.name}"?`, 'All items and scanned data in this classroom will be deleted.')) {
        rooms = rooms.filter((r) => r.id !== room.id);
        save();
      }
    }),
  ]);
  const data = () => actions('All data', [
    ...(rooms.length ? [{ label: 'Export CSV', run: () => exportCsv(rooms) }, { label: 'Save Backup', run: backup }] : []),
    { label: 'Restore Backup', run: restore },
  ]);
  return page({ title: 'Classrooms', buttons: [iconButton('share', 'Export and backup', data), iconButton('add', 'New classroom', add)] },
    rooms.length
      ? [h('ul', { class: 'list' }, rooms.map((r) => row({
          title: r.name, subtitle: `${r.items.length} items · ${M.unitCount(r)} units`, open: () => go(hash(r.id)), more: () => more(r),
        }))), h('p', { class: 'note' }, 'This browser keeps the data on this device only. Save a backup regularly.')]
      : empty('No Classrooms', 'Create a classroom to start the inventory.', 'New Classroom', add));
}

async function askNewItem() {
  let kind = null;
  const v = await prompt({
    title: 'New Item', action: 'Create',
    fields: [{ placeholder: 'Title' }, { placeholder: 'Description (optional)', required: false }],
    extra: ([title], check) => {
      const buttons = Object.entries(M.KINDS).map(([key, k]) =>
        h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => {
          // Keep a title that the user typed.
          const typed = title.value.trim();
          const own = typed && typed !== M.KINDS[kind]?.title;
          kind = kind === key ? null : key;
          if (!own) title.value = M.KINDS[kind]?.title ?? '';
          buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(M.KINDS)[i] === kind)));
          check();
        } }, k.title));
      return h('div', { class: 'kinds' }, buttons);
    },
  });
  return v && M.newItem(v[0], v[1], kind);
}

function roomScreen(room) {
  const add = async () => {
    const item = await askNewItem();
    if (item) {
      room.items.push(item);
      save();
    }
  };
  const more = (item) => actions(item.title, [
    { label: 'Edit', run: async () => {
      const v = await prompt({ title: 'Edit Item', fields: [
        { initial: item.title, placeholder: 'Title' }, { initial: item.description, placeholder: 'Description (optional)', required: false }] });
      if (v) {
        [item.title, item.description] = v;
        save();
      }
    } },
    DELETE(async () => {
      if (await confirmAction(`Delete "${item.title}"?`, `All ${item.units.length} units and their data will be deleted.`)) {
        room.items = room.items.filter((i) => i.id !== item.id);
        save();
      }
    }),
  ]);
  return page({
    title: room.name, parent: '#/', parentTitle: 'Classrooms',
    buttons: [iconButton('share', 'Export CSV', () => exportCsv([room]), !room.items.length), iconButton('add', 'New item', add)],
  }, room.items.length
    ? h('ul', { class: 'list' }, room.items.map((i) => {
        const done = M.completeCount(i);
        return row({
          title: i.title, subtitle: i.description, open: () => go(hash(room.id, i.id)), more: () => more(i),
          info: i.units.length && { text: `${done}/${i.units.length}`, done: done === i.units.length },
        });
      }))
    : empty('No Items', 'Add an item type, for example "Computer Block" or "Monitor".', 'New Item', add));
}

function itemScreen(room, item) {
  const units = M.sortedUnits(item);
  const add = () => go(hash(room.id, item.id, 'new'));
  const more = (unit) => actions(`${item.title} #${unit.number}`, [DELETE(async () => {
    if (await confirmAction(`Delete #${unit.number}?`, 'The values of this unit will be deleted.')) {
      item.units = item.units.filter((u) => u.number !== unit.number);
      save();
    }
  })]);
  return page({
    title: item.title, parent: hash(room.id), parentTitle: room.name,
    buttons: [
      iconButton('fields', 'Fields', () => go(hash(room.id, item.id, 'fields')), !item.fields.length),
      iconButton('add', 'New units', add),
    ],
  }, units.length
    ? [h('h3', {}, `${item.description ? item.description + ' · ' : ''}${M.completeCount(item)} of ${units.length} complete`),
       h('ul', { class: 'list' }, units.map((u) => {
         const n = M.filled(item, u);
         const total = item.fields.length;
         return row({
           title: `${item.title} #${u.number}`,
           subtitle: item.fields.map((f) => M.valueOf(u, f)).filter(Boolean).join(' · ') || 'Not filled',
           info: { text: `${n}/${total}`, done: n === total }, status: n === 0 ? 'none' : n === total ? 'full' : 'part',
           open: () => go(hash(room.id, item.id, u.number)), more: () => more(u),
         });
       }))]
    : empty('No Units', `Create numbered units of "${item.title}". Each unit gets its own fields to fill in or scan.`, 'Create Units', add));
}

function setupScreen(room, item, fieldsOnly) {
  const parent = hash(room.id, item.id);
  const editFields = fieldsOnly || !item.fields.length;
  const fields = item.fields.length ? item.fields.map((f) => ({ ...f })) : M.DEFAULT_FIELDS.map(M.newField);
  const start = M.nextNumber(item);
  const count = h('input', { value: '20', inputmode: 'numeric', 'aria-label': 'Quantity', oninput: check });
  const range = h('p', { class: 'note' });
  const list = h('ul', { class: 'list' });
  const ok = h('button', { class: 'primary', onclick: submit }, fieldsOnly ? 'Save' : 'Create');
  const named = () => fields.map((f) => ({ ...f, name: f.name.trim() })).filter((f) => f.name);
  const quantity = () => (/^\d+$/.test(count.value.trim()) && +count.value >= 1 && +count.value <= 1000 ? +count.value : null);

  function check() {
    const n = quantity();
    range.textContent = n ? `Units #${start} to #${start + n - 1} will be created.` : 'Enter a number from 1 to 1000.';
    ok.disabled = (!fieldsOnly && !n) || (editFields && !named().length);
  }
  function submit() {
    if (fieldsOnly) M.setFields(item, named());
    else M.addUnits(item, quantity(), named().map((f) => f.name));
    save();
    back(parent);
  }
  function draw() {
    list.replaceChildren(...fields.map((f) => {
      const locked = M.isRequired(item, f.name) && item.fields.some((x) => x.id === f.id && x.name === f.name);
      return h('li', { class: 'field' },
        locked
          ? h('span', { class: 'icon muted', title: 'Required field' }, icon('lock'))
          : h('button', { class: 'icon danger', 'aria-label': `Remove ${f.name}`, onclick: () => {
              fields.splice(fields.indexOf(f), 1);
              draw();
            } }, icon('remove')),
        h('input', { value: f.name, placeholder: 'Field name', 'aria-label': 'Field name', readonly: locked, oninput: (e) => {
          f.name = e.target.value;
          check();
        } }));
    }), h('li', {}, h('button', { class: 'row link', onclick: () => {
      fields.push(M.newField(''));
      draw();
      list.querySelector('li:nth-last-child(2) input').focus();
    } }, 'Add Field')));
    check();
  }
  draw();
  return page({ title: fieldsOnly ? 'Fields' : 'New Units', small: true, parent, parentTitle: 'Cancel', buttons: [ok] },
    !fieldsOnly && [h('h3', {}, 'How many'), h('ul', { class: 'list' }, h('li', { class: 'field' }, h('span', {}, 'Quantity'), count)), range],
    editFields
      ? [h('h3', {}, 'Fields for each unit'), list,
         h('p', { class: 'note' }, fieldsOnly ? 'Renamed fields keep their values. Deleted fields lose their values.' : 'You can change the fields later.')]
      : [h('h3', {}, 'Fields'), h('ul', { class: 'list' }, item.fields.map((f) => h('li', { class: 'field' }, h('span', {}, f.name))))]);
}

function unitScreen(room, item, unit) {
  const path = [room.id, item.id, String(unit.number)];
  const label = `${item.title} #${unit.number}`;
  // Another tab can change the data during a scan, so find the unit again.
  const write = (field, value) => {
    const now = find(path);
    if (!now.unit) return notice('Not Saved', 'Another tab deleted this unit.');
    M.setValue(now.unit, field, value);
    save();
  };

  const edit = async (field) => {
    const v = await prompt({ title: field.name, message: label, fields: [{ initial: M.valueOf(unit, field), placeholder: 'Enter value', required: false, code: true }] });
    if (v) write(field, v[0]);
  };

  async function fillPc(data) {
    if (!data) return notice('Unknown QR Code', 'Scan the QR code of GPU_QR_Scanner with "все данные" selected.');
    if (!Object.keys(data).length) return notice('No Hardware Data', 'The program did not find a motherboard or GPU on this PC.');
    let now = find(path);
    if (!now.unit) return notice('Not Saved', 'Another tab deleted this unit.');
    const changed = Object.entries(data).flatMap(([name, value]) => {
      const field = M.fieldNamed(now.item, name);
      const old = field && M.valueOf(now.unit, field);
      return old && old !== value ? [`${name}: ${old} → ${value}`] : [];
    });
    if (changed.length && !(await confirmAction(`Replace values of #${unit.number}?`, changed.join('\n'), 'Replace'))) return;
    now = find(path);
    if (!now.unit) return;
    M.fillUnit(now.item, now.unit, data);
    save();
  }

  const scanField = async (field) => {
    const code = await scan({ title: field.name, subtitle: label });
    if (!code) return;
    const data = M.parsePcQr(code);
    if (data) fillPc(data);
    else write(field, code);
  };
  const scanPc = async () => {
    const code = await scan({ title: 'PC QR Code', subtitle: label, qrOnly: true });
    if (code) fillPc(M.parsePcQr(code));
  };

  const fieldActions = (field) => {
    const value = M.valueOf(unit, field);
    if (!value) return edit(field);
    actions(`${field.name}\n${value}`, [
      { label: 'Copy', run: () => (navigator.clipboard?.writeText(value) ?? Promise.reject()).catch(() => notice('Not Copied', 'The browser did not allow the copy.')) },
      { label: 'Edit', run: () => edit(field) },
      { label: 'Clear', danger: true, run: () => write(field, '') },
    ]);
  };

  const units = M.sortedUnits(item);
  const at = units.indexOf(unit);
  const move = (u, text, name) => h('button', { disabled: !u, onclick: () => replace(hash(room.id, item.id, u.number)) },
    name === 'back' && icon(name), u ? `#${u.number}` : text, name === 'next' && icon(name));

  return [
    ...page({ title: label, small: true, parent: hash(room.id, item.id), parentTitle: item.title },
      M.canScanPc(item) && h('ul', { class: 'list' }, h('li', {}, h('button', { class: 'row link', onclick: scanPc },
        icon('scan'), h('span', { class: 'text' }, h('b', {}, 'Scan PC QR Code'), h('small', {}, 'Fills motherboard and GPU data'))))),
      h('h3', {}, item.description || 'Fields'),
      h('ul', { class: 'list' }, item.fields.map((f) => h('li', {},
        h('button', { class: 'row value', onclick: () => fieldActions(f) },
          h('span', { class: 'text' }, h('small', {}, f.name), h('b', {}, M.valueOf(unit, f) || '—'))),
        iconButton('edit', `Edit ${f.name}`, () => edit(f)),
        iconButton('scan', `Scan ${f.name}`, () => scanField(f))))),
      h('p', { class: 'note' }, 'Touch a value to copy, edit or clear it.')),
    h('nav', { class: 'pager' }, move(units[at - 1], 'Previous', 'back'), move(units[at + 1], 'Next', 'next')),
  ];
}

function render() {
  const p = parts();
  const { room, item, unit } = find(p);
  let view;
  if (unit) view = unitScreen(room, item, unit);
  else if (item && (p[2] === 'new' || (p[2] === 'fields' && item.fields.length))) view = setupScreen(room, item, p[2] === 'fields');
  else if (item) view = itemScreen(room, item);
  else if (room) view = roomScreen(room);
  else view = roomsScreen();
  document.getElementById('app').replaceChildren(...view);
}

const problem = load();
render();
if (problem) notice('Data Problem', problem);
// Load the decoder early, so the first scan is fast.
setTimeout(warmUp, 300);
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
