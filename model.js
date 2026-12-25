// Data rules. Same JSON format as inventory.json of the Flutter app.

export const MB = 'Motherboard Serial Number';
export const GPU = 'GPU Serial Number';
export const DEFAULT_FIELDS = ['Inventarization blue', 'Inventarization small (old)', 'Inventarization big (old)'];

export const KINDS = {
  computerBlock: { title: 'Computer Block', fields: ['Inventarization blue', MB, GPU], required: true },
  monitor: { title: 'Monitor', fields: DEFAULT_FIELDS },
  projector: { title: 'Projector', fields: DEFAULT_FIELDS },
  monoblock: { title: 'Monoblock', fields: DEFAULT_FIELDS },
};

export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const s = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

export const newField = (name) => ({ id: newId(), name });

export const newRoom = (name) => ({ id: newId(), name, items: [] });

export function newItem(title, description = '', kind = null) {
  const item = { id: newId(), title, description, fields: (KINDS[kind]?.fields ?? []).map(newField), units: [] };
  if (kind) item.kind = kind;
  return item;
}

export const valueOf = (unit, field) => unit.values[field.id] ?? '';
export const filled = (item, unit) => item.fields.filter((f) => valueOf(unit, f).trim()).length;
export const isComplete = (item, unit) => item.fields.length > 0 && filled(item, unit) === item.fields.length;
export const completeCount = (item) => item.units.filter((u) => isComplete(item, u)).length;
export const unitCount = (room) => room.items.reduce((n, i) => n + i.units.length, 0);
export const sortedUnits = (item) => [...item.units].sort((a, b) => a.number - b.number);
export const nextNumber = (item) => item.units.reduce((m, u) => Math.max(m, u.number), 0) + 1;

/** The user cannot rename or delete these fields. */
export const isRequired = (item, name) => !!KINDS[item.kind]?.required && KINDS[item.kind].fields.includes(name);

export const fieldNamed = (item, name) =>
  item.fields.find((f) => f.name.trim().toLowerCase() === name.toLowerCase());

/** True when the QR code of a PC makes sense for this item. */
export const canScanPc = (item) => !KINDS[item.kind] || !!fieldNamed(item, MB) || !!fieldNamed(item, GPU);

export function setValue(unit, field, value) {
  const v = value.trim();
  if (v) unit.values[field.id] = v;
  else delete unit.values[field.id];
}

/** Writes values (field name -> value) and adds each missing field. */
export function fillUnit(item, unit, values) {
  for (const [name, value] of Object.entries(values)) {
    let field = fieldNamed(item, name);
    if (!field) item.fields.push((field = newField(name)));
    unit.values[field.id] = value;
  }
}

export function addUnits(item, count, fieldNames) {
  if (!item.fields.length) item.fields = fieldNames.map(newField);
  const start = nextNumber(item);
  for (let i = 0; i < count; i++) item.units.push({ number: start + i, values: {} });
}

/** Replaces the field list. Kept fields keep their id, so values stay. */
export function setFields(item, fields) {
  const keep = new Set(fields.map((f) => f.id));
  for (const u of item.units) {
    for (const id of Object.keys(u.values)) if (!keep.has(id)) delete u.values[id];
  }
  item.fields = fields;
}

const NOTHING = 'не определён, S/N не определён';

/**
 * Reads the QR text of GPU_QR_Scanner. Returns field name -> model and details.
 * Returns null when the text is not such a code.
 */
export function parsePcQr(text) {
  const gpu = /видеокарта (.*?, S\/N .+?)(?= - плата |$)/.exec(text)?.[1].trim();
  if (!gpu) return null;
  const board = / - плата (.*?, S\/N .+)$/.exec(text)?.[1].trim();
  const out = {};
  if (board && board !== NOTHING) out[MB] = board;
  if (gpu !== NOTHING) out[GPU] = gpu;
  return out;
}

// CSV

/** ="..." keeps leading zeros and long numbers as text in Excel. */
const excelSafe = (v) => (/^\d+$/.test(v) && (v.startsWith('0') || v.length > 11) ? `="${v}"` : v);
const quote = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export function roomToCsv(room) {
  const names = [...new Set(room.items.flatMap((i) => i.fields.map((f) => f.name)))];
  const rows = [['Room', 'Item', 'Description', 'No.', ...names]];
  for (const item of room.items) {
    for (const u of sortedUnits(item)) {
      const byName = new Map(item.fields.map((f) => [f.name, valueOf(u, f)]));
      rows.push([room.name, item.title, item.description, String(u.number), ...names.map((n) => excelSafe(byName.get(n) ?? ''))]);
    }
  }
  return rows.map((r) => r.map(quote).join(',')).join('\r\n');
}

// Load and check

const str = (v) => {
  if (typeof v !== 'string') throw new Error('Bad data');
  return v;
};

/** Checks the JSON text and returns the rooms. Throws on a bad file. */
export function parseData(text) {
  return JSON.parse(text).rooms.map((r) => ({
    id: str(r.id),
    name: str(r.name),
    items: r.items.map((i) => ({
      id: str(i.id),
      title: str(i.title),
      description: i.description ?? '',
      ...(Object.hasOwn(KINDS, i.kind ?? '') && { kind: i.kind }),
      fields: i.fields.map((f) => ({ id: str(f.id), name: str(f.name) })),
      units: i.units.map((u) => {
        if (!Number.isInteger(u.number)) throw new Error('Bad data');
        for (const v of Object.values(u.values)) str(v);
        return { number: u.number, values: { ...u.values } };
      }),
    })),
  }));
}

export const toJson = (rooms) => JSON.stringify({ version: 1, rooms });
