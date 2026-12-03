import test from 'node:test';
import assert from 'node:assert/strict';
import {loadModel} from './load-model.mjs';
const M = loadModel();

test('daysFromSales groups by local day and excludes voided from total', () => {
  const a = new Date(2026, 0, 5, 23, 59).getTime(), b = new Date(2026, 0, 6, 0, 1).getTime();
  const d = M.daysFromSales([{id: 'b', t: b, total: 20}, {id: 'a', t: a, total: 5}, {id: 'v', t: b + 1, total: 10, voided: true}]);
  assert.deepEqual(Object.keys(d).sort(), ['2026-01-05', '2026-01-06']);
  assert.equal(d['2026-01-06'].total, 20);
  assert.deepEqual(d['2026-01-06'].sales.map(s => s.id), ['b', 'v']);
  assert.equal(d['2026-01-05'].date, '2026-01-05');
});

test('custsFromDocs attaches entries sorted and drops orphans', () => {
  const c = M.custsFromDocs([{id: 'c1', name: 'A'}], [
    {id: 'e2', cust: 'c1', t: 2, type: 'bayad', amt: 60}, {id: 'e1', cust: 'c1', t: 1, type: 'utang', amt: 120}, {id: 'e3', cust: 'zz', t: 3, type: 'utang', amt: 9}]);
  assert.deepEqual(Object.keys(c), ['c1']);
  assert.deepEqual(c.c1.entries.map(e => e.id), ['e1', 'e2']);
  assert.equal(M.balance(c.c1), 60);
});

test('saleFrom totals', () => {
  const lines = [{pid: 'p', qty: 2, price: 16}, {pid: 'q', qty: 1, price: 85}];
  const t = Date.now();
  const s = M.saleFrom(lines, {pay: 'cash', paid: 200, disc: 7, uid: 'u1', t});
  assert.equal(s.sub, 117); assert.equal(s.total, 110); assert.equal(s.change, 90);
  assert.equal(s.by, 'u1'); assert.equal(s.date, M.dayKey(new Date(t)));
  assert.deepEqual(Object.keys(s).sort(), ['by', 'change', 'cust', 'date', 'disc', 'id', 'items', 'paid', 'pay', 'ref', 'sub', 't', 'total']);
  const u = M.saleFrom(lines, {pay: 'utang', cust: 'c1', uid: 'u1', t});
  assert.equal(u.paid, null); assert.equal(u.ref, null); assert.equal(u.cust, 'c1'); assert.equal(u.change, 0);
});

test('stockLabel', () => {
  assert.equal(M.stockLabel(-2), 'Out of stock (2 oversold)');
  assert.equal(M.stockLabel(0), 'Out of stock');
  assert.equal(M.stockLabel(3), '3 left');
});

test('newInviteCode and normInvite', () => {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', seen = new Set();
  for (let i = 0; i < 1000; i++) {
    const c = M.newInviteCode(a => (globalThis.crypto.getRandomValues(a), a));
    assert.match(c, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    seen.add(c);
  }
  assert.equal(seen.size, 1000);
  assert.equal(M.newInviteCode(a => a.fill(30)), '9'.repeat(8)); // byte 30 -> last char
  let n = 0; assert.equal(M.newInviteCode(a => a.fill(n++ ? 0 : 255)), 'A'.repeat(8)); // 255 rejected, not wrapped
  assert.equal(M.normInvite(' abcd 2345 '), 'ABCD2345');
});

test('backup3 -> parseBackup3 round-trip; rejects other formats; drops bad items', () => {
  const data = {storeName: 'S', products: [{id: 'p', name: 'X'}], customers: [{id: 'c', name: 'Y'}], entries: [{id: 'e'}], sales: [{id: 's'}]};
  const b = M.backup3(data);
  assert.equal(b.format, 'tindahan-3');
  assert.deepEqual(M.parseBackup3(b), data);
  assert.throws(() => M.parseBackup3({format: 'tindahan-2'}), /bad/);
  assert.deepEqual(M.parseBackup3({...b, products: [{id: 'p'}, {name: 'n'}, {id: 'q', name: 'ok'}]}).products, [{id: 'q', name: 'ok'}]);
});

test('chunk', () => {
  assert.deepEqual(M.chunk(Array.from({length: 1001}, (_, i) => i)).map(x => x.length), [500, 500, 1]);
});

test('checkBackup3 finds records the database rules would refuse', () => {
  const good = {storeName: 'S',
    products: [{id: 'p1', name: 'Egg', price: 10, cost: 8, stock: 5, low: 5, packName: '', packSize: 0, packPrice: 0}],
    customers: [{id: 'c1', name: 'Nena', phone: null, due: null, reminded: null}],
    entries: [{id: 'e1', cust: 'c1', t: 1, type: 'utang', amt: 10, note: null, via: null, by: 'u'}],
    sales: [{id: 's1', t: 1, date: '2026-01-01', items: [{name: 'Egg', qty: 1, price: 10}], sub: 10, disc: 0, total: 10, pay: 'cash', cust: null, paid: null, change: 0, ref: null, by: 'u'}]};
  assert.deepEqual(M.checkBackup3(good), []);
  const bad = structuredClone(good);
  bad.products[0].price = '10';                    // number stored as text
  bad.customers[0].name = 'x'.repeat(201);         // too long
  bad.entries[0].type = 'loan';                    // unknown entry type
  bad.sales[0].extra = 1;                          // field the rules don't allow
  bad.sales.push({...good.sales[0], id: 's2', items: Array(101).fill({name: 'x', qty: 1, price: 1})});
  const p = M.checkBackup3(bad);
  assert.equal(p.length, 5);
  assert.match(p[0], /Product "Egg": price/);
  assert.match(p.join('\n'), /Customer .*name is too long/);
  assert.match(p.join('\n'), /type/);
  assert.match(p.join('\n'), /extra/);
  assert.match(p.join('\n'), /more than 100 items/);
});

test('balDelta and balancesOf', () => {
  assert.equal(M.balDelta({type: 'utang', amt: 12}), 12);
  assert.equal(M.balDelta({type: 'start', amt: 5}), 5);
  assert.equal(M.balDelta({type: 'bayad', amt: 7}), -7);
  assert.deepEqual(M.balancesOf([
    {cust: 'a', type: 'start', amt: 0.1}, {cust: 'a', type: 'utang', amt: 0.2}, {cust: 'b', type: 'utang', amt: 10},
    {cust: 'b', type: 'bayad', amt: 10}, {cust: 'a', type: 'bayad', amt: 0.05}]), {a: 0.25, b: 0});
  assert.deepEqual(M.balancesOf([]), {});
});

test('checkBackup3 allows customer bal and lastEntry', () => {
  const b = {customers: [{id: 'c1', name: 'N', phone: null, due: null, reminded: null, bal: 10, lastEntry: null}]};
  assert.deepEqual(M.checkBackup3(b), []);
  assert.equal(M.checkBackup3({customers: [{...b.customers[0], bal: '10'}]}).length, 1);
});
