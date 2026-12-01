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
    await setDoc(doc(d, S, 'customers', 'c1'), { name: 'Ana', phone: '', due: null, reminded: 0 });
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
test('helper creates start entry with by==H', () => assertSucceeds(setDoc(doc(db('H'), S, 'entries', 'n1'), entry('H'))));
test('helper entry with by==O fails', () => assertFails(setDoc(doc(db('H'), S, 'entries', 'n1'), entry('O'))));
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
test('helper entry with bad type fails', () => assertFails(setDoc(doc(db('H'), S, 'entries', 'n1'), { ...entry('H'), type: 'zzz' })));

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
test('helper cannot create an entry with a negative amount', () => assertFails(setDoc(doc(db('H'), S, 'entries', 'negamt'), { cust: 'c1', t: 1, type: 'bayad', amt: -5, by: 'H' })));
test('entry with amount 0 is allowed (fully discounted utang sale)', () => assertSucceeds(setDoc(doc(db('H'), S, 'entries', 'zero'), { cust: 'c1', t: 1, type: 'utang', amt: 0, note: null, via: null, sale: null, by: 'H' })));
test('a voided sale cannot be voided again', async () => {
  await assertSucceeds(updateDoc(doc(db('O'), S, 'sales', 'a1'), { voided: true, vt: 1 }));
  await assertFails(updateDoc(doc(db('O'), S, 'sales', 'a1'), { voided: true, vt: 2 }));
});
