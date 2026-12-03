import { test, before, beforeEach, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch, increment } from 'firebase/firestore';

let env;
const S = 'stores/s1';
const FUTURE = Date.now() + 3600e3, PAST = Date.now() - 3600e3;
const db = (uid) => env.authenticatedContext(uid).firestore();
const sale = (by, extra = {}) => ({ t: Date.now(), date: '2026-12-01', items: [], sub: 10, disc: 0, total: 10, pay: 'cash', cust: null, paid: 10, change: 0, ref: null, by, ...extra });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'tindahan-test', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, S), { name: 'S1', owner: 'O', created: 1 });
    await setDoc(doc(d, S, 'members', 'O'), { role: 'owner', name: 'O', email: 'o@x', joined: 1 });
    await setDoc(doc(d, S, 'members', 'H'), { role: 'helper', name: 'H', email: 'h@x', joined: 1 });
    await setDoc(doc(d, 'users', 'O'), { store: 's1' });
    await setDoc(doc(d, 'users', 'H'), { store: 's1' });
    await setDoc(doc(d, S, 'products', 'p1'), { name: 'Rice', price: 50, cost: 40, stock: 10, low: 2, packName: '', packSize: 0, packPrice: 0 });
    await setDoc(doc(d, S, 'sales', 'a1'), sale('H'));
    await setDoc(doc(d, S, 'customers', 'c1'), { name: 'Ana', phone: '', due: null, reminded: 0, bal: 5, lastEntry: 'e1' });
    await setDoc(doc(d, S, 'entries', 'e1'), { cust: 'c1', t: 1, type: 'utang', amt: 5, note: '', via: '', by: 'H' });
    await setDoc(doc(d, 'invites', 'GOODCODE'), { store: 's1', expires: FUTURE, by: 'O', used: null });
    await setDoc(doc(d, 'invites', 'OLDCODE2'), { store: 's1', expires: PAST, by: 'O', used: null });
    await setDoc(doc(d, 'invites', 'USEDCODE'), { store: 's1', expires: FUTURE, by: 'O', used: 'Z' });
  });
});

const join = (uid, code, role = 'helper') => {
  const d = db(uid), b = writeBatch(d);
  b.set(doc(d, S, 'members', uid), { role, name: uid, email: uid + '@x', joined: 2, invite: code });
  b.update(doc(d, 'invites', code), { used: uid });
  b.set(doc(d, 'users', uid), { store: 's1' });
  return b.commit();
};
const createStore = (uid, sid) => {
  const d = db(uid), b = writeBatch(d);
  b.set(doc(d, 'stores', sid), { name: 'N', owner: uid, created: 1 });
  b.set(doc(d, 'stores', sid, 'members', uid), { role: 'owner', name: uid, email: uid + '@x', joined: 1 });
  b.set(doc(d, 'users', uid), { store: sid });
  return b.commit();
};

test('owner creates store in one batch', () => assertSucceeds(createStore('O2', 's2')));
test('user with a store cannot create another', () => assertFails(createStore('O', 's3')));

test('stranger cannot read s1 products', () => assertFails(getDocs(collection(db('X'), S, 'products'))));
test('helper reads s1 products', () => assertSucceeds(getDocs(collection(db('H'), S, 'products'))));

test('helper creates sale with by==H', () => assertSucceeds(setDoc(doc(db('H'), S, 'sales', 'n1'), sale('H'))));
test('helper sale with by==O fails', () => assertFails(setDoc(doc(db('H'), S, 'sales', 'n1'), sale('O'))));
test('helper sale with voided:true fails', () => assertFails(setDoc(doc(db('H'), S, 'sales', 'n1'), sale('H', { voided: true }))));
test('helper sale with 101 items fails', () => assertFails(setDoc(doc(db('H'), S, 'sales', 'n1'), sale('H', { items: Array(101).fill({ id: 'p1', qty: 1 }) }))));

test('helper voids sale (update) fails', () => assertFails(updateDoc(doc(db('H'), S, 'sales', 'a1'), { voided: true, vt: 1 })));
test('owner voids sale', () => assertSucceeds(updateDoc(doc(db('O'), S, 'sales', 'a1'), { voided: true, vt: 1 })));

test('helper updates product stock only (increment)', () => assertSucceeds(updateDoc(doc(db('H'), S, 'products', 'p1'), { stock: increment(-1) })));
test('helper changes price fails', () => assertFails(updateDoc(doc(db('H'), S, 'products', 'p1'), { price: 1 })));
test('helper creates product fails', () => assertFails(setDoc(doc(db('H'), S, 'products', 'p2'), { name: 'x', price: 1, cost: 1, stock: 1, low: 1, packName: '', packSize: 0, packPrice: 0 })));
test('helper deletes product fails', () => assertFails(deleteDoc(doc(db('H'), S, 'products', 'p1'))));

test('helper creates customer', () => assertSucceeds(setDoc(doc(db('H'), S, 'customers', 'c2'), { name: 'Ben', phone: '', due: null, reminded: 0 })));
test('helper updates phone/due/reminded', () => assertSucceeds(updateDoc(doc(db('H'), S, 'customers', 'c1'), { phone: '09', due: '2026-12-05', reminded: 2 })));
test('helper renames customer fails', () => assertFails(updateDoc(doc(db('H'), S, 'customers', 'c1'), { name: 'Zed' })));
test('helper deletes customer fails', () => assertFails(deleteDoc(doc(db('H'), S, 'customers', 'c1'))));

const entry = (by) => ({ cust: 'c1', t: 2, type: 'start', amt: 5, note: '', via: '', by });
// A helper's entry must come with the matching balance change on its customer, in one batch.
const entryBatch = (uid, eid, e, cust = { bal: increment(e.type === 'bayad' ? -e.amt : e.amt), lastEntry: eid }) => {
  const d = db(uid), b = writeBatch(d);
  b.set(doc(d, S, 'entries', eid), e);
  if (cust) b.update(doc(d, S, 'customers', e.cust), cust);
  return b.commit();
};
test('helper creates start entry with by==H', () => assertSucceeds(entryBatch('H', 'n1', entry('H'))));
test('helper entry with by==O fails', () => assertFails(entryBatch('H', 'n1', entry('O'))));
test('helper deletes entry fails', () => assertFails(deleteDoc(doc(db('H'), S, 'entries', 'e1'))));
test('owner deletes entry', () => assertSucceeds(deleteDoc(doc(db('O'), S, 'entries', 'e1'))));

test('owner creates invite for s1', () => assertSucceeds(setDoc(doc(db('O'), 'invites', 'NEWCODE2'), { store: 's1', expires: FUTURE, by: 'O', used: null })));
test('helper creates invite fails', () => assertFails(setDoc(doc(db('H'), 'invites', 'NEWCODE2'), { store: 's1', expires: FUTURE, by: 'H', used: null })));
test('X gets invite by code', () => assertSucceeds(getDoc(doc(db('X'), 'invites', 'GOODCODE'))));
test('X lists invites fails', () => assertFails(getDocs(collection(db('X'), 'invites'))));

test('X joins with valid invite', () => assertSucceeds(join('X', 'GOODCODE')));
test('X joins with expired invite fails', () => assertFails(join('X', 'OLDCODE2')));
test('X joins with used invite fails', () => assertFails(join('X', 'USEDCODE')));
test('X joins as role owner fails', () => assertFails(join('X', 'GOODCODE', 'owner')));
test('O2 (owns s2) joins s1 with valid invite fails', async () => {
  await assertSucceeds(createStore('O2', 's2'));
  await assertFails(join('O2', 'GOODCODE'));
});

test('join after store deleted fails', async () => {
  await assertSucceeds(deleteDoc(doc(db('O'), S)));
  await assertFails(join('X', 'GOODCODE'));
});
test('s1 invite cannot join s2', async () => {
  await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'stores', 's2'), { name: 'S2', owner: 'O2', created: 1 }));
  const d = db('X'), b = writeBatch(d);
  b.set(doc(d, 'stores', 's2', 'members', 'X'), { role: 'helper', name: 'X', email: 'e', joined: 2, invite: 'GOODCODE' });
  b.update(doc(d, 'invites', 'GOODCODE'), { used: 'X' });
  b.set(doc(d, 'users', 'X'), { store: 's2' });
  await assertFails(b.commit());
});
// Marking an invite used is only allowed in the same batch that adds the person as a member.
test('signed-in user cannot burn an invite without joining', () => assertFails(updateDoc(doc(db('H'), 'invites', 'GOODCODE'), { used: 'H' })));
test('stranger cannot burn an invite without joining', () => assertFails(updateDoc(doc(db('X'), 'invites', 'GOODCODE'), { used: 'X' })));

test('removed helper write fails', async () => {
  await assertSucceeds(deleteDoc(doc(db('O'), S, 'members', 'H')));
  await assertFails(setDoc(doc(db('H'), S, 'sales', 'n1'), sale('H')));
});
test('helper deletes another member fails', () => assertFails(deleteDoc(doc(db('H'), S, 'members', 'O'))));
test('owner removes helper', () => assertSucceeds(deleteDoc(doc(db('O'), S, 'members', 'H'))));
test('helper deletes own member doc', () => assertSucceeds(deleteDoc(doc(db('H'), S, 'members', 'H'))));
test('helper leaves, then deletes users doc', async () => {
  await assertSucceeds(deleteDoc(doc(db('H'), S, 'members', 'H')));
  await assertSucceeds(deleteDoc(doc(db('H'), 'users', 'H')));
});
test('helper leaves, then nulls users doc', async () => {
  await assertSucceeds(deleteDoc(doc(db('H'), S, 'members', 'H')));
  await assertSucceeds(setDoc(doc(db('H'), 'users', 'H'), { store: null }));
});
test('helper deletes another helper fails', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), S, 'members', 'H2'), { role: 'helper', name: 'H2', email: 'h2@x', joined: 1 }));
  await assertFails(deleteDoc(doc(db('H'), S, 'members', 'H2')));
});

test('string field of 201 chars fails', () => assertFails(setDoc(doc(db('H'), S, 'customers', 'c2'), { name: 'a'.repeat(201), phone: '', due: null, reminded: 0 })));

test('helper sale with extra 201-char field fails', () => assertFails(setDoc(doc(db('H'), S, 'sales', 'n1'), sale('H', { junk: 'a'.repeat(201) }))));
test('helper entry with bad type fails', () => assertFails(entryBatch('H', 'n1', { ...entry('H'), type: 'zzz' })));

test('owner nulls users doc fails', () => assertFails(setDoc(doc(db('O'), 'users', 'O'), { store: null })));
test('removed helper nulls users doc succeeds', async () => {
  await env.withSecurityRulesDisabled((c) => deleteDoc(doc(c.firestore(), S, 'members', 'H')));
  await assertSucceeds(setDoc(doc(db('H'), 'users', 'H'), { store: null }));
});
test('user nulls doc then creates second store fails', async () => {
  await assertFails(setDoc(doc(db('O'), 'users', 'O'), { store: null }));
  await assertFails(createStore('O', 's3'));
});

test('owner deletes store', () => assertSucceeds(deleteDoc(doc(db('O'), S))));
test('helper deletes store fails', () => assertFails(deleteDoc(doc(db('H'), S))));
test('owner deletes own member while store exists fails', () => assertFails(deleteDoc(doc(db('O'), S, 'members', 'O'))));
test('owner delete-account order works', async () => {
  await assertSucceeds(deleteDoc(doc(db('O'), S, 'members', 'H')));
  await assertSucceeds(deleteDoc(doc(db('O'), S)));
  await assertSucceeds(deleteDoc(doc(db('O'), S, 'members', 'O')));
  await assertSucceeds(deleteDoc(doc(db('O'), 'users', 'O')));
});

test('owner voids sale with cust:null, ref:null', () => assertSucceeds(updateDoc(doc(db('O'), S, 'sales', 'a1'), { voided: true, vt: 1 })));
test('helper sets due:null', () => assertSucceeds(updateDoc(doc(db('H'), S, 'customers', 'c1'), { due: null })));
test('helper sale with total as 201-char string fails', () => assertFails(setDoc(doc(db('H'), S, 'sales', 'n1'), sale('H', { total: 'a'.repeat(201) }))));
test('store create batch without users doc fails', () => {
  const d = db('O2'), b = writeBatch(d);
  b.set(doc(d, 'stores', 's2'), { name: 'N', owner: 'O2', created: 1 });
  b.set(doc(d, 'stores', 's2', 'members', 'O2'), { role: 'owner', name: 'O2', email: 'e', joined: 1 });
  return assertFails(b.commit());
});
test('join batch without users doc fails', () => {
  const d = db('X'), b = writeBatch(d);
  b.set(doc(d, S, 'members', 'X'), { role: 'helper', name: 'X', email: 'e', joined: 2, invite: 'GOODCODE' });
  b.update(doc(d, 'invites', 'GOODCODE'), { used: 'X' });
  return assertFails(b.commit());
});

// Audit 2: records the app can't display must be refused, and a sale can't be voided twice.
test('helper cannot create a customer without a name', () => assertFails(setDoc(doc(db('H'), S, 'customers', 'noname'), { phone: null })));
test('helper cannot create an entry without an amount', () => assertFails(setDoc(doc(db('H'), S, 'entries', 'noamt'), { cust: 'c1', t: 1, type: 'bayad', by: 'H' })));
test('helper cannot create an entry with a negative amount', () => assertFails(entryBatch('H', 'negamt', { cust: 'c1', t: 1, type: 'bayad', amt: -5, by: 'H' })));
test('entry with amount 0 is allowed (fully discounted utang sale)', () => assertSucceeds(entryBatch('H', 'zero', { cust: 'c1', t: 1, type: 'utang', amt: 0, note: null, via: null, sale: null, by: 'H' })));
test('a voided sale cannot be voided again', async () => {
  await assertSucceeds(updateDoc(doc(db('O'), S, 'sales', 'a1'), { voided: true, vt: 1 }));
  await assertFails(updateDoc(doc(db('O'), S, 'sales', 'a1'), { voided: true, vt: 2 }));
});

// Running balance on each customer: a helper can change `bal` only by exactly a new entry's amount.
const utang = (amt, extra = {}) => ({ cust: 'c1', t: 3, type: 'utang', amt, note: null, sale: null, by: 'H', ...extra });
test('helper entry without updating the customer fails', () => assertFails(entryBatch('H', 'n2', utang(10), null)));
test('helper changes bal without a new entry fails', () => assertFails(updateDoc(doc(db('H'), S, 'customers', 'c1'), { bal: 0 })));
test('helper changes bal pointing at a missing entry fails', () => assertFails(updateDoc(doc(db('H'), S, 'customers', 'c1'), { bal: 0, lastEntry: 'nope' })));
test('helper batch with the wrong delta fails', () => assertFails(entryBatch('H', 'n2', utang(10), { bal: increment(20), lastEntry: 'n2' })));
test('helper payment batch counted as utang fails', () => assertFails(entryBatch('H', 'n2', utang(3, { type: 'bayad', via: 'cash' }), { bal: increment(3), lastEntry: 'n2' })));
test('helper utang batch succeeds', () => assertSucceeds(entryBatch('H', 'n2', utang(10))));
test('helper payment batch (with due cleared) succeeds', () => assertSucceeds(entryBatch('H', 'n2', utang(5, { type: 'bayad', via: 'cash' }), { bal: increment(-5), lastEntry: 'n2', due: null })));
test('helper utang batch on a customer with no bal yet succeeds', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), S, 'customers', 'c3'), { name: 'Old', phone: null, due: null, reminded: null }));
  await assertSucceeds(entryBatch('H', 'n2', utang(7, { cust: 'c3' })));
});
test('helper entry whose customer points at another entry fails', () => assertFails(entryBatch('H', 'n2', utang(10), { bal: increment(10), lastEntry: 'zz' })));
test('helper bal update naming an entry for another customer fails', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), S, 'customers', 'c3'), { name: 'Old', phone: null, due: null, reminded: null, bal: 0, lastEntry: null }));
  const d = db('H'), b = writeBatch(d);
  b.set(doc(d, S, 'entries', 'n2'), utang(10, { cust: 'c3' }));
  b.update(doc(d, S, 'customers', 'c3'), { bal: increment(10), lastEntry: 'n2' });
  b.update(doc(d, S, 'customers', 'c1'), { bal: increment(10), lastEntry: 'n2' });
  await assertFails(b.commit());
});
test('helper bal update naming an entry that already existed fails', () => assertFails(updateDoc(doc(db('H'), S, 'customers', 'c1'), { bal: increment(5), lastEntry: 'e1' })));
test('helper renames customer inside a valid balance batch fails', () => assertFails(entryBatch('H', 'n2', utang(10), { bal: increment(10), lastEntry: 'n2', name: 'Zed' })));
test('helper creates a customer with bal 50 and no entry fails', () => assertFails(setDoc(doc(db('H'), S, 'customers', 'c2'), { name: 'Ben', phone: null, due: null, reminded: null, bal: 50, lastEntry: null })));
test('helper creates a customer with bal 0 and lastEntry null', () => assertSucceeds(setDoc(doc(db('H'), S, 'customers', 'c2'), { name: 'Ben', phone: null, due: null, reminded: null, bal: 0, lastEntry: null })));
const newCust = (uid, bal, e) => {
  const d = db(uid), b = writeBatch(d);
  b.set(doc(d, S, 'customers', 'c2'), { name: 'Ben', phone: null, due: null, reminded: null, bal, lastEntry: 's2' });
  b.set(doc(d, S, 'entries', 's2'), { cust: 'c2', t: 1, type: 'start', amt: 50, note: 'Earlier balance', by: uid, ...e });
  return b.commit();
};
test('helper creates a customer with a matching start entry in one batch', () => assertSucceeds(newCust('H', 50)));
test('helper creates a customer whose bal differs from the start entry fails', () => assertFails(newCust('H', 80)));
test('helper creates a customer with a bayad start entry fails', () => assertFails(newCust('H', 50, { type: 'bayad' })));
test('helper creates a customer whose lastEntry already existed fails', () =>
  assertFails(setDoc(doc(db('H'), S, 'customers', 'c2'), { name: 'Ben', phone: null, due: null, reminded: null, bal: 5, lastEntry: 'e1' })));
test('owner sets bal directly', () => assertSucceeds(updateDoc(doc(db('O'), S, 'customers', 'c1'), { bal: 123, lastEntry: null })));
test('owner creates an entry without touching the customer (restore, migration)', () => assertSucceeds(setDoc(doc(db('O'), S, 'entries', 'n2'), utang(10, { by: 'O' }))));
test('customer bal must be a number', () => assertFails(updateDoc(doc(db('O'), S, 'customers', 'c1'), { bal: 'lots' })));

// Review fixes: a deleted lastEntry can't be replayed, deletes of missing entries fail, store migration marker v.
test('helper replays a deleted lastEntry ID alone fails', async () => {
  await assertSucceeds(deleteDoc(doc(db('O'), S, 'entries', 'e1'))); // c1.lastEntry still names e1
  await assertFails(setDoc(doc(db('H'), S, 'entries', 'e1'), utang(999)));
});
test('helper replays a deleted lastEntry ID with a fake bal update fails', async () => {
  await assertSucceeds(deleteDoc(doc(db('O'), S, 'entries', 'e1')));
  await assertFails(entryBatch('H', 'e1', utang(999), { bal: increment(0) }));
});
test('helper utang batch still succeeds after a deleted lastEntry', async () => {
  await assertSucceeds(deleteDoc(doc(db('O'), S, 'entries', 'e1')));
  await assertSucceeds(entryBatch('H', 'n3', utang(10)));
});
test('helper new customer with a starting balance still succeeds (review)', () => assertSucceeds(newCust('H', 50)));
test('owner deletes a missing entry with a bal change in the same batch fails', () => {
  const d = db('O'), b = writeBatch(d);
  b.delete(doc(d, S, 'entries', 'gone'));
  b.update(doc(d, S, 'customers', 'c1'), { bal: increment(-5) });
  return assertFails(b.commit());
});
test('owner sets store v: 1', () => assertSucceeds(updateDoc(doc(db('O'), S), { v: 1 })));
test('store v must be a number', () => assertFails(updateDoc(doc(db('O'), S), { v: 'x' })));
test('helper sets store v fails', () => assertFails(updateDoc(doc(db('H'), S), { v: 1 })));
test('new store may start with v: 1', () => {
  const d = db('O2'), b = writeBatch(d);
  b.set(doc(d, 'stores', 's2'), { name: 'N', owner: 'O2', created: 1, v: 1 });
  b.set(doc(d, 'stores', 's2', 'members', 'O2'), { role: 'owner', name: 'O2', email: 'e', joined: 1 });
  b.set(doc(d, 'users', 'O2'), { store: 's2' });
  return assertSucceeds(b.commit());
});

const errDoc = (extra = {}) => ({ t: 1, msg: 'TypeError: x is undefined', ua: 'Chrome', ...extra });
test('signed-in user creates an error report', () => assertSucceeds(setDoc(doc(db('X'), 'errors', 'e1'), errDoc())));
test('signed-out error report fails', () => assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'errors', 'e1'), errDoc())));
test('error report with an extra field (e.g. uid) fails', () => assertFails(setDoc(doc(db('X'), 'errors', 'e1'), errDoc({ uid: 'X' }))));
test('error report over 1000 characters fails', () => assertFails(setDoc(doc(db('X'), 'errors', 'e1'), errDoc({ msg: 'x'.repeat(1001) }))));
test('nobody reads, changes or deletes error reports', async () => {
  await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'errors', 'e1'), errDoc()));
  await assertFails(getDoc(doc(db('O'), 'errors', 'e1')));
  await assertFails(updateDoc(doc(db('O'), 'errors', 'e1'), { msg: 'y' }));
  await assertFails(deleteDoc(doc(db('O'), 'errors', 'e1')));
});

// ---- Per-helper permissions: members/{uid}.perms = {products, void} ----
const grant = perms => env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), S, 'members', 'H'), { perms }));
// An utang sale u1 for c1 with its entries (sale: 'u1'); c1's balance includes them.
const seedUtangSale = (entries = [['v1', 5]]) => env.withSecurityRulesDisabled(async ctx => {
  const d = ctx.firestore();
  await setDoc(doc(d, S, 'sales', 'u1'), sale('H', { pay: 'utang', cust: 'c1' }));
  for (const [id, amt] of entries) await setDoc(doc(d, S, 'entries', id), { cust: 'c1', t: 3, type: 'utang', amt, note: '', via: '', sale: 'u1', by: 'H' });
  await setDoc(doc(d, S, 'customers', 'c1'), { name: 'Ana', phone: '', due: null, reminded: 0, bal: 5 + entries.reduce((s, e) => s + e[1], 0), lastEntry: entries.at(-1)[0] });
});
// The app's void batch: mark the sale voided, delete its entries, update the customer.
const voidBatch = (uid, saleId, entryIds, cust) => {
  const d = db(uid), b = writeBatch(d);
  b.update(doc(d, S, 'sales', saleId), { voided: true, vt: 9 });
  entryIds.forEach(id => b.delete(doc(d, S, 'entries', id)));
  if (cust) b.update(doc(d, S, 'customers', 'c1'), cust);
  return b.commit();
};
const prod = { name: 'x', price: 1, cost: 1, stock: 1, low: 1, packName: '', packSize: 0, packPrice: 0 };

test('owner sets helper perms', () => assertSucceeds(updateDoc(doc(db('O'), S, 'members', 'H'), { perms: { products: true, void: false } })));
test('owner sets perms on owner doc fails', () => assertFails(updateDoc(doc(db('O'), S, 'members', 'O'), { perms: { products: true } })));
test('helper sets own perms fails', () => assertFails(updateDoc(doc(db('H'), S, 'members', 'H'), { perms: { products: true } })));
test('perms with unknown key fails', () => assertFails(updateDoc(doc(db('O'), S, 'members', 'H'), { perms: { admin: true } })));
test('perms value not bool fails', () => assertFails(updateDoc(doc(db('O'), S, 'members', 'H'), { perms: { products: 'yes' } })));
test('owner changes helper role fails', () => assertFails(updateDoc(doc(db('O'), S, 'members', 'H'), { role: 'owner' })));

test('products switch on: helper creates, edits price, deletes product', async () => {
  await grant({ products: true });
  await assertSucceeds(setDoc(doc(db('H'), S, 'products', 'p2'), prod));
  await assertSucceeds(updateDoc(doc(db('H'), S, 'products', 'p1'), { price: 99, cost: 80 }));
  await assertSucceeds(deleteDoc(doc(db('H'), S, 'products', 'p1')));
});
test('products switch off: helper create fails', async () => {
  await grant({ products: false });
  await assertFails(setDoc(doc(db('H'), S, 'products', 'p2'), prod));
});
test('void switch on only: helper create product fails', async () => {
  await grant({ void: true });
  await assertFails(setDoc(doc(db('H'), S, 'products', 'p2'), prod));
});

test('void switch on: helper voids cash sale', async () => {
  await grant({ void: true });
  await assertSucceeds(updateDoc(doc(db('H'), S, 'sales', 'a1'), { voided: true, vt: 1 }));
});
test('void switch on: helper voids already-voided sale fails', async () => {
  await grant({ void: true });
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), S, 'sales', 'a1'), { voided: true, vt: 1 }));
  await assertFails(updateDoc(doc(db('H'), S, 'sales', 'a1'), { voided: true, vt: 2 }));
});
test('void switch on: helper changes sale total fails', async () => {
  await grant({ void: true });
  await assertFails(updateDoc(doc(db('H'), S, 'sales', 'a1'), { voided: true, vt: 1, total: 0 }));
});
test('void helper voids utang sale', async () => {
  await grant({ void: true }); await seedUtangSale();
  await assertSucceeds(voidBatch('H', 'u1', ['v1'], { bal: increment(-5), lastEntry: null, vEntry: 'v1' }));
});
test('void helper voids utang sale with two entries', async () => {
  await grant({ void: true }); await seedUtangSale([['v1', 5], ['v2', 3]]);
  await assertSucceeds(voidBatch('H', 'u1', ['v1', 'v2'], { bal: increment(-8), lastEntry: null, vEntry: 'v1' }));
});
test('void helper lowers bal without voiding a sale fails', async () => {
  await grant({ void: true }); await seedUtangSale();
  await assertFails(updateDoc(doc(db('H'), S, 'customers', 'c1'), { bal: 0, vEntry: 'v1' }));
});
test('void helper raises bal in a void batch fails', async () => {
  await grant({ void: true }); await seedUtangSale();
  await assertFails(voidBatch('H', 'u1', ['v1'], { bal: increment(5), lastEntry: null, vEntry: 'v1' }));
});
test('void helper deletes entry whose sale is not voided in the batch fails', async () => {
  await grant({ void: true }); await seedUtangSale();
  const d = db('H'), b = writeBatch(d);
  b.delete(doc(d, S, 'entries', 'v1'));
  await assertFails(b.commit());
});
test('void helper vEntry names another customer entry fails', async () => {
  await grant({ void: true }); await seedUtangSale();
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, S, 'customers', 'c2'), { name: 'Ben', phone: '', due: null, reminded: 0, bal: 5, lastEntry: null });
    await updateDoc(doc(d, S, 'entries', 'v1'), { cust: 'c2' });
  });
  await assertFails(voidBatch('H', 'u1', ['v1'], { bal: increment(-5), vEntry: 'v1' }));
});
test('void switch off: whole void batch fails', async () => {
  await grant({ void: false }); await seedUtangSale();
  await assertFails(voidBatch('H', 'u1', ['v1'], { bal: increment(-5), lastEntry: null, vEntry: 'v1' }));
});
test('owner void batch with vEntry', async () => {
  await seedUtangSale();
  await assertSucceeds(voidBatch('O', 'u1', ['v1'], { bal: increment(-5), lastEntry: null, vEntry: 'v1' }));
});
test('owner update with vEntry on an unmigrated customer (no bal)', async () => {
  await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), S, 'customers', 'c3'), { name: 'Cy', phone: '', due: null, reminded: 0 }));
  await assertSucceeds(updateDoc(doc(db('O'), S, 'customers', 'c3'), { vEntry: null }));
});

// ---- Review fix: a Void helper can't forge a void to wipe a balance ----
// The app's own utang sale: entry id == sale id (index.html, sell flow).
const seedNewUtangSale = (amt = 7) => env.withSecurityRulesDisabled(async ctx => {
  const d = ctx.firestore();
  await setDoc(doc(d, S, 'sales', 'u2'), sale('H', { pay: 'utang', cust: 'c1', total: amt }));
  await setDoc(doc(d, S, 'entries', 'u2'), { cust: 'c1', t: 3, type: 'utang', amt, note: '', via: '', sale: 'u2', by: 'H' });
  await setDoc(doc(d, S, 'customers', 'c1'), { name: 'Ana', phone: '', due: null, reminded: 0, bal: 5 + amt, lastEntry: 'u2' });
});
const zeroEntry = (id, saleId) => entryBatch('H', id, { cust: 'c1', t: 4, type: 'utang', amt: 0, note: '', via: '', sale: saleId, by: 'H' });

test('helper creates entry whose sale is not its own id fails', async () => {
  await assertFails(zeroEntry('e9', 'a1'));
});
test('void helper voids new-style utang sale by its exact amount', async () => {
  await grant({ void: true }); await seedNewUtangSale(7);
  await assertSucceeds(voidBatch('H', 'u2', ['u2'], { bal: increment(-7), lastEntry: null, vEntry: 'u2' }));
});
test('void helper lowers more than a new-style sale amount fails', async () => {
  await grant({ void: true }); await seedNewUtangSale(7);
  await assertFails(voidBatch('H', 'u2', ['u2'], { bal: 0, lastEntry: null, vEntry: 'u2' }));
});
test('void attack: fake 0 utang sale then void to wipe balance fails', async () => {
  await grant({ void: true });
  await assertSucceeds(setDoc(doc(db('H'), S, 'sales', 'x1'), sale('H', { pay: 'utang', cust: 'c1', total: 0 })));
  await assertSucceeds(zeroEntry('x1', 'x1'));
  await assertFails(voidBatch('H', 'x1', ['x1'], { bal: 0, lastEntry: null, vEntry: 'x1' }));
});
test('void attack: 0 entry on a cash sale then void to wipe balance fails', async () => {
  await grant({ void: true });
  await assertSucceeds(zeroEntry('a1', 'a1'));
  await assertFails(voidBatch('H', 'a1', ['a1'], { bal: 0, lastEntry: null, vEntry: 'a1' }));
});
test('void attack: another customer utang sale fails', async () => {
  await grant({ void: true });
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    await setDoc(doc(d, S, 'sales', 'b1'), sale('H', { pay: 'utang', cust: 'c2', total: 0 }));
    await setDoc(doc(d, S, 'entries', 'b1'), { cust: 'c1', t: 3, type: 'utang', amt: 0, note: '', via: '', sale: 'b1', by: 'O' });
  });
  await assertFails(voidBatch('H', 'b1', ['b1'], { bal: 0, lastEntry: null, vEntry: 'b1' }));
});
