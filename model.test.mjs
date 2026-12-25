import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from './model.js';

const unit = (number, values = {}) => ({ number, values });
const item = (title, fields, units, description = '') => ({ ...M.newItem(title, description), fields, units });

test('CSV has one row per unit and a column per field', () => {
  const f = M.DEFAULT_FIELDS.map(M.newField);
  const g = ['Hardware Serial Number', 'Model'].map(M.newField);
  const room = { ...M.newRoom('Class 204'), items: [
    item('Computer', f, [unit(2, { [f[2].id]: 'SN, "A"' }), unit(1, { [f[0].id]: '0012345', [f[1].id]: '42' })], 'Dell, row 1'),
    item('Monitor', g, [unit(1, { [g[0].id]: 'M1', [g[1].id]: 'LG' })]),
  ] };
  assert.deepEqual(M.roomToCsv(room).split('\r\n'), [
    'Room,Item,Description,No.,Inventarization blue,Inventarization small (old),Inventarization big (old),Hardware Serial Number,Model',
    'Class 204,Computer,"Dell, row 1",1,"=""0012345""",42,,,',
    'Class 204,Computer,"Dell, row 1",2,,,"SN, ""A""",,',
    'Class 204,Monitor,,1,,,,M1,LG',
  ]);
});

const gpu = 'NVIDIA GeForce GTX 1660 SUPER, S/N нет; UUID: GPU-1a2b3c4d; память: 6 ГБ; ID: VEN_10DE&DEV_21C4';
const board = 'Micro-Star B450M PRO-VDH MAX (MS-7A38), S/N 07A3812_L91E123456; BIOS: B.G0; UUID ПК: 4C4C4544';
const pc = `Каб 11 - PC-04 (инв. 000458) - видеокарта ${gpu} - плата ${board}`;

test('PC QR code gives the data of both devices', () => {
  assert.deepEqual(M.parsePcQr(pc), { [M.MB]: board, [M.GPU]: gpu });
  assert.deepEqual(M.parsePcQr('PC - видеокарта RTX, S/N 0324'), { [M.GPU]: 'RTX, S/N 0324' });
  assert.deepEqual(M.parsePcQr('PC - видеокарта не определён, S/N не определён - плата не определён, S/N не определён'), {});
  assert.equal(M.parsePcQr('4006381333931'), null);
});

test('fillUnit adds missing fields and keeps other values', () => {
  const f = M.newField('Inventarization big');
  const u = unit(1, { [f.id]: '42' });
  const i = item('PC', [f, M.newField('gpu serial number')], [u]);
  M.fillUnit(i, u, M.parsePcQr(pc));
  M.fillUnit(i, u, M.parsePcQr(pc));
  assert.deepEqual(i.fields.map((x) => x.name), ['Inventarization big', 'gpu serial number', M.MB]);
  assert.deepEqual(i.fields.map((x) => M.valueOf(u, x)), ['42', gpu, board]);
});

test('Item type sets the locked fields and the PC scan', () => {
  const p = M.newItem('PC', '', 'computerBlock');
  assert.ok(M.isRequired(p, M.GPU) && !M.isRequired(p, 'Extra') && M.canScanPc(p));
  const m = M.newItem('M', '', 'monitor');
  assert.ok(!M.isRequired(m, 'Inventarization blue') && !M.canScanPc(m));
  assert.ok(M.canScanPc(M.newItem('Old')));
});

test('JSON round trip keeps the data and rejects a bad file', () => {
  const r = M.newRoom('R');
  r.items.push(M.newItem('T', 'd', 'monitor'));
  M.addUnits(r.items[0], 3, []);
  M.setValue(r.items[0].units[1], r.items[0].fields[0], ' v ');
  assert.deepEqual(M.parseData(M.toJson([r])), [r]);
  assert.throws(() => M.parseData('{}'));
  assert.throws(() => M.parseData('{"rooms":[{"id":1}]}'));
});

test('setFields drops the values of deleted fields', () => {
  const i = M.newItem('T', '', 'monitor');
  M.addUnits(i, 1, []);
  i.fields.forEach((f) => M.setValue(i.units[0], f, 'x'));
  M.setFields(i, [{ ...i.fields[1], name: 'New' }]);
  assert.deepEqual(i.units[0].values, { [i.fields[0].id]: 'x' });
});
