// End-to-end smoke test: the real app on localhost, the Auth and Firestore emulators behind it.
// Each test signs up a fresh owner, creates a store and loads the sample store.
import {test, expect} from '@playwright/test';

const PHONE = {width: 390, height: 844}, LAPTOP = {width: 1440, height: 860};

async function newStore(page, {size = PHONE, lang = 'en'} = {}){
  await page.addInitScript(l => { try { localStorage.setItem('tindahan-lang', l); } catch (e) {} }, lang);
  await page.setViewportSize(size);
  await page.goto('/');
  await page.waitForFunction(() => window.firebase && firebase.auth);
  const email = `owner-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.dev`;
  await page.evaluate(async e => { const c = await firebase.auth().createUserWithEmailAndPassword(e, 'secret123'); await c.user.updateProfile({displayName: 'Owner'}); }, email);
  await page.getByRole('button', {name: lang === 'en' ? 'Create my store' : 'Gumawa ng tindahan ko'}).click();
  await page.getByRole('textbox').first().fill('Test Store');
  await page.keyboard.press('Enter');
  await page.getByRole('button', {name: lang === 'en' ? 'Load sample store' : 'Mag-load ng sample na tindahan'}).click();
  await expect(page.locator('.tile').first()).toBeVisible();
  // The emulator's own warning bar covers the bottom of the screen.
  await page.addStyleTag({content: '.firebase-emulator-warning{display:none!important}'});
}
const stockOf = async (page, name) => +(await page.locator('.tile', {hasText: name}).first().locator('.tile-stock').innerText()).match(/\d+/)[0];
const peso = async loc => +(await loc.innerText()).replace(/[^\d.]/g, '');
const closePanel = page => page.locator('.ant-drawer-open').getByRole('button', {name: /New sale|Close/}).first().click();

test('cash sale lowers stock and adds to today; void puts it back', async ({page}) => {
  await newStore(page);
  const stock0 = await stockOf(page, 'Egg'), today0 = await peso(page.locator('.htotal'));
  await page.locator('.tile', {hasText: 'Egg'}).first().click();
  await page.locator('.tile', {hasText: 'Egg'}).first().click();
  await page.locator('.cartbtn').click();
  await page.getByRole('button', {name: 'Complete cash sale'}).click();
  await expect(page.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('Sale saved');
  await closePanel(page);
  expect(await stockOf(page, 'Egg')).toBe(stock0 - 2);
  await expect.poll(() => peso(page.locator('.htotal'))).toBe(today0 + 20);

  await page.evaluate(() => { location.hash = 'sales'; });
  await page.locator('.list-card .ant-list-item').first().click();
  await page.locator('.ant-drawer-open').getByRole('button', {name: 'Void sale'}).click();
  await page.locator('.ant-popover').getByRole('button', {name: 'Void sale'}).click();
  await page.evaluate(() => { location.hash = 'sell'; });
  await expect.poll(() => stockOf(page, 'Egg')).toBe(stock0);
  await expect.poll(() => peso(page.locator('.htotal'))).toBe(today0);
});

test('utang sale adds to the customer balance', async ({page}) => {
  await newStore(page);
  await page.evaluate(() => { location.hash = 'utang'; });
  const row = page.locator('.list-card .ant-list-item', {hasText: 'Mang Jun'});
  const owed0 = await peso(row.locator('.amt'));
  await page.evaluate(() => { location.hash = 'sell'; });
  await page.locator('.tile', {hasText: 'Rice'}).first().click();
  await page.locator('.cartbtn').click();
  await page.locator('.ant-drawer-open .ant-segmented-item', {hasText: 'Utang'}).click();
  await page.getByRole('button', {name: 'Choose customer'}).click();
  await page.locator('.ant-drawer-open .ant-list-item', {hasText: 'Mang Jun'}).click();
  await expect(page.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('Sale saved');
  await closePanel(page);
  await page.evaluate(() => { location.hash = 'utang'; });
  await expect.poll(() => peso(row.locator('.amt'))).toBe(owed0 + 58);
});

test('offline sale counts as one sale waiting, then syncs', async ({page, context}) => {
  await newStore(page);
  await expect(page.locator('.pillbtn')).toHaveText('Saved');
  await context.setOffline(true);
  await page.locator('.tile', {hasText: 'Candy'}).first().click();
  await page.locator('.cartbtn').click();
  await page.getByRole('button', {name: 'Complete cash sale'}).click();
  await closePanel(page);
  await expect(page.locator('.pillbtn')).toHaveText('Offline, 1 sale waiting');
  await context.setOffline(false);
  await expect(page.locator('.pillbtn')).toHaveText('Saved', {timeout: 30_000});
});

test('the current sale survives a reload', async ({page}) => {
  await newStore(page);
  await page.locator('.tile', {hasText: 'Egg'}).first().click();
  await page.locator('.tile', {hasText: 'Rice'}).first().click();
  await expect(page.locator('.cartbtn')).toContainText('2 items');
  await page.reload();
  await expect(page.locator('.cartbtn')).toContainText('2 items');
});

test('laptop: nav rail, docked sale, receipt on the right, Escape closes it', async ({page}) => {
  await newStore(page, {size: LAPTOP});
  await expect(page.locator('nav.rail')).toBeVisible();
  await expect(page.locator('.footer')).toHaveCount(0);
  await page.locator('.tile', {hasText: 'Egg'}).first().click();
  await expect(page.locator('.dock')).toContainText('Egg');
  await page.locator('.dock').getByRole('button', {name: 'Complete cash sale'}).click();
  await expect(page.locator('.ant-drawer-open.ant-drawer-right .ant-drawer-title')).toHaveText('Sale saved');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ant-drawer-open')).toHaveCount(0);
  await expect(page.locator('.dock')).toContainText('Nothing in this sale yet.');
  // Settings and sync status sit at the bottom of the rail, not in the top bar.
  await expect(page.locator('.pillbtn')).toHaveCount(0);
  await expect(page.locator('.railset .syncstat')).toHaveText('Saved');
  await page.locator('.railset').click();
  await expect(page.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('Store settings');
});

test('phone: Escape closes the receipt that replaced the cart panel', async ({page}) => {
  await newStore(page);
  await page.locator('.tile', {hasText: 'Egg'}).first().click();
  await page.locator('.cartbtn').click();
  await page.getByRole('button', {name: 'Complete cash sale'}).click();
  await expect(page.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('Sale saved');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ant-drawer-open')).toHaveCount(0);
});

test('typed names are never translated', async ({page}) => {
  await newStore(page, {lang: 'tl'});
  await page.evaluate(async () => {
    const db = firebase.firestore(), u = firebase.auth().currentUser, sid = (await db.doc('users/' + u.uid).get()).data().store;
    await db.doc(`stores/${sid}/products/cash`).set({name: 'Cash', price: 5, cost: 3, stock: 9, low: 5, packName: '', packSize: 0, packPrice: 0});
  });
  await expect(page.locator('.tile-name', {hasText: /^Cash$/})).toHaveCount(1);
});

test('helper joins with a code, sells, and cannot void, edit or see costs', async ({page, browser}) => {
  await newStore(page);
  // Owner: Settings → Add helper shows the 8-character code.
  await page.locator('.pillbtn').click();
  await page.getByRole('button', {name: 'Add helper'}).click();
  const code = (await page.locator('.ant-drawer-open .otp-code').innerText()).trim();
  expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
  await page.locator('.ant-drawer-open .ant-drawer-close').click();

  // Helper: a separate browser profile signs up and joins (typed lowercase, as people do).
  const ctx = await browser.newContext({serviceWorkers: 'block', viewport: PHONE});
  const h = await ctx.newPage();
  await h.addInitScript(() => { try { localStorage.setItem('tindahan-lang', 'en'); } catch (e) {} });
  await h.goto('/');
  await h.waitForFunction(() => window.firebase && firebase.auth);
  await h.evaluate(async e => { const c = await firebase.auth().createUserWithEmailAndPassword(e, 'secret123'); await c.user.updateProfile({displayName: 'Helper'}); },
    `helper-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.dev`);
  await h.getByRole('button', {name: 'Join a store'}).click();
  await h.getByRole('textbox').first().fill(code.toLowerCase());
  await h.getByRole('button', {name: 'Join store'}).click();
  await expect(h.locator('.tile').first()).toBeVisible();
  await h.addStyleTag({content: '.firebase-emulator-warning{display:none!important}'});

  // Helper sells; the owner sees the sale.
  const ownerToday0 = await peso(page.locator('.htotal'));
  await h.locator('.tile', {hasText: 'Egg'}).first().click();
  await h.locator('.cartbtn').click();
  await h.getByRole('button', {name: 'Complete cash sale'}).click();
  await expect(h.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('Sale saved');
  await expect(h.locator('.ant-drawer-open').getByRole('button', {name: 'Void sale'})).toHaveCount(0);
  // The member name is taken at sign-up (before this test sets a display name), so it is the email here.
  await expect(h.locator('.ant-drawer-open')).toContainText(/Sold by (Helper|helper-)/);
  await h.locator('.ant-drawer-open').getByRole('button', {name: 'New sale'}).click();
  await expect.poll(() => peso(page.locator('.htotal')), {timeout: 20_000}).toBe(ownerToday0 + 10);

  // Helper sells on utang; the owner sees the customer's balance rise (entry and balance written in one batch).
  await page.evaluate(() => { location.hash = 'utang'; });
  const row = page.locator('.list-card .ant-list-item', {hasText: 'Mang Jun'});
  const owed0 = await peso(row.locator('.amt'));
  await h.locator('.tile', {hasText: 'Rice'}).first().click();
  await h.locator('.cartbtn').click();
  await h.locator('.ant-drawer-open .ant-segmented-item', {hasText: 'Utang'}).click();
  await h.getByRole('button', {name: 'Choose customer'}).click();
  await h.locator('.ant-drawer-open .ant-list-item', {hasText: 'Mang Jun'}).click();
  await expect(h.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('Sale saved');
  await h.locator('.ant-drawer-open').getByRole('button', {name: 'New sale'}).click();
  await expect.poll(() => peso(row.locator('.amt')), {timeout: 20_000}).toBe(owed0 + 58);
  await expect(h.locator('.pillbtn')).toHaveText('Saved', {timeout: 20_000}); // nothing left waiting on the helper's phone

  // Helper limits on screen (the rules enforce them too; see npm run test:rules).
  await h.evaluate(() => { location.hash = 'stock'; });
  await expect(h.getByRole('button', {name: 'Add product'})).toHaveCount(0);
  await expect(h.getByRole('button', {name: 'Edit'})).toHaveCount(0);
  await h.evaluate(() => { location.hash = 'report'; });
  await expect(h.locator('main')).not.toContainText('Profit');
  await expect(h.locator('main')).not.toContainText('Stock value at cost');
  await h.locator('.pillbtn').click();
  await expect(h.locator('.ant-drawer-open')).not.toContainText('Add helper');
  await expect(h.locator('.ant-drawer-open')).not.toContainText('Reset store');
  await ctx.close();
});

test('pack sold on utang, then voided: stock and balance go back', async ({page}) => {
  await newStore(page);
  const stock0 = await stockOf(page, 'Coffee 3-in-1');
  await page.evaluate(() => { location.hash = 'utang'; });
  const row = page.locator('.list-card .ant-list-item', {hasText: 'Mang Jun'});
  const owed0 = await peso(row.locator('.amt'));
  await page.evaluate(() => { location.hash = 'sell'; });
  await page.locator('.tile', {hasText: 'Coffee 3-in-1'}).first().locator('.packbtn').click(); // Tali of 10 for ₱85
  await page.locator('.cartbtn').click();
  await page.locator('.ant-drawer-open .ant-segmented-item', {hasText: 'Utang'}).click();
  await page.getByRole('button', {name: 'Choose customer'}).click();
  await page.locator('.ant-drawer-open .ant-list-item', {hasText: 'Mang Jun'}).click();
  await expect(page.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('Sale saved');
  await page.locator('.ant-drawer-open').getByRole('button', {name: 'Void sale'}).click();
  await page.locator('.ant-popover').getByRole('button', {name: 'Void sale'}).click();
  await expect(page.locator('.ant-drawer-open')).toHaveCount(0);
  await expect.poll(() => stockOf(page, 'Coffee 3-in-1')).toBe(stock0);
  await page.evaluate(() => { location.hash = 'utang'; });
  await expect.poll(() => peso(row.locator('.amt'))).toBe(owed0);
});

test('pack sale takes 10 pieces and adds ₱85 utang', async ({page}) => {
  await newStore(page);
  const stock0 = await stockOf(page, 'Coffee 3-in-1');
  await page.evaluate(() => { location.hash = 'utang'; });
  const row = page.locator('.list-card .ant-list-item', {hasText: 'Mang Jun'});
  const owed0 = await peso(row.locator('.amt'));
  await page.evaluate(() => { location.hash = 'sell'; });
  await page.locator('.tile', {hasText: 'Coffee 3-in-1'}).first().locator('.packbtn').click();
  await page.locator('.cartbtn').click();
  await page.locator('.ant-drawer-open .ant-segmented-item', {hasText: 'Utang'}).click();
  await page.getByRole('button', {name: 'Choose customer'}).click();
  await page.locator('.ant-drawer-open .ant-list-item', {hasText: 'Mang Jun'}).click();
  await closePanel(page);
  await expect.poll(() => stockOf(page, 'Coffee 3-in-1')).toBe(stock0 - 10);
  await page.evaluate(() => { location.hash = 'utang'; });
  await expect.poll(() => peso(row.locator('.amt'))).toBe(owed0 + 85);
});

test('Sales and the 7-day report load older days on demand', async ({page}) => {
  await newStore(page); // sample store: sales spread over the last 7 days
  await page.evaluate(() => { location.hash = 'sales'; });
  const rows = page.locator('.list-card .ant-list-item-meta-description');
  await expect(rows.first()).toBeVisible();
  // Older days show their date ("Nov 28 …"), today's rows start with "Today".
  await expect.poll(async () => (await rows.allInnerTexts()).some(t => !t.startsWith('Today'))).toBe(true);
  await page.evaluate(() => { location.hash = 'report'; });
  await page.locator('.ant-segmented-item', {hasText: '7 days'}).click();
  await expect(page.locator('.bars > div')).toHaveCount(7);
  const made = +(await page.locator('.stats .ant-card', {hasText: 'Sales made'}).locator('.snum').innerText());
  expect(made).toBeGreaterThan(10);
});

test('restore only into an empty store', async ({page}) => {
  await newStore(page);
  const backup = {format: 'tindahan-3', storeName: 'Test Store', entries: [], sales: [],
    products: [{id: 'soap', name: 'Soap', price: 20, cost: 15, stock: 3, low: 1, packName: '', packSize: 0, packPrice: 0}],
    customers: [{id: 'ana', name: 'Ana', phone: null, due: null, reminded: null}]};
  const file = {name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup))};
  await page.locator('.pillbtn').click();
  await page.setInputFiles('#restore-file', file);
  await expect(page.locator('.ant-message')).toContainText('Reset the store first, then restore.');
  await page.getByRole('button', {name: 'Reset store'}).click();
  await page.locator('.ant-popover').getByRole('button', {name: 'Delete everything'}).click();
  await expect(page.locator('.tile')).toHaveCount(0, {timeout: 20_000});
  await page.locator('.pillbtn').click();
  await page.setInputFiles('#restore-file', file);
  await expect(page.locator('.ant-message')).toContainText('Restored 1 products, 1 customers and 0 sales');
  await expect(page.locator('.tile', {hasText: 'Soap'})).toHaveCount(1);
});

test('restore refuses a bad backup and says why', async ({page}) => {
  await newStore(page);
  const backup = {format: 'tindahan-3', storeName: 'Test Store', customers: [], entries: [], sales: [],
    products: [{id: 'p1', name: 'Soap', price: 'twenty', cost: 1, stock: 3, low: 1, packName: '', packSize: 0, packPrice: 0}]};
  await page.locator('.pillbtn').click();
  await page.setInputFiles('#restore-file', {name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup))});
  await expect(page.locator('.ant-message')).toContainText('This backup has 1 problem, so nothing was restored. First: Product "Soap": price must be a number');
});

test('recording a payment lowers the Utang list balance', async ({page}) => {
  await newStore(page);
  await page.evaluate(() => { location.hash = 'utang'; });
  const row = page.locator('.list-card .ant-list-item', {hasText: 'Aling Nena'});
  const owed0 = await peso(row.locator('.amt'));
  expect(owed0).toBeGreaterThan(10);
  await row.click();
  const pay = page.locator('.ant-drawer-open .ant-form-item', {hasText: 'Payment received'}).locator('input');
  await pay.fill('10');
  await page.locator('.ant-drawer-open').getByRole('button', {name: 'Record payment'}).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => peso(row.locator('.amt'))).toBe(owed0 - 10);
  await expect(page.locator('.pillbtn')).toHaveText('Saved', {timeout: 20_000});
});

test('opening a customer loads their history', async ({page}) => {
  await newStore(page);
  await page.evaluate(() => { location.hash = 'utang'; });
  await page.locator('.list-card .ant-list-item', {hasText: 'Aling Nena'}).click();
  const hist = page.locator('.ant-drawer-open .ant-list-sm .ant-list-item');
  await expect(hist.filter({hasText: 'Earlier balance'})).toHaveCount(1);
  await expect(hist.filter({hasText: 'Payment received by GCash'})).toHaveCount(1);
});

test('owner app gives old customers (no bal) a balance from their entries', async ({page}) => {
  await newStore(page);
  await page.evaluate(async () => {
    const db = firebase.firestore(), u = firebase.auth().currentUser, sid = (await db.doc('users/' + u.uid).get()).data().store;
    const b = db.batch();
    b.set(db.doc(`stores/${sid}/customers/old`), {name: 'Lola Old', phone: null, due: null, reminded: null});
    b.set(db.doc(`stores/${sid}/entries/old1`), {cust: 'old', t: 1, type: 'start', amt: 100, note: null, by: u.uid});
    b.set(db.doc(`stores/${sid}/entries/old2`), {cust: 'old', t: 2, type: 'bayad', amt: 30, note: null, via: 'cash', by: u.uid});
    b.update(db.doc('stores/' + sid), {v: firebase.firestore.FieldValue.delete()}); // a store from before balances
    await b.commit();
  });
  await page.reload();
  await page.evaluate(() => { location.hash = 'utang'; });
  await expect.poll(() => peso(page.locator('.list-card .ant-list-item', {hasText: 'Lola Old'}).locator('.amt'))).toBe(70);
});

test('voiding an utang sale whose row was removed leaves the balance alone', async ({page}) => {
  await newStore(page);
  const stock0 = await stockOf(page, 'Rice, 1 kg');
  await page.evaluate(() => { location.hash = 'utang'; });
  const row = page.locator('.list-card .ant-list-item', {hasText: 'Aling Nena'});
  const owed0 = await peso(row.locator('.amt'));
  expect(owed0).toBeGreaterThan(58);
  await page.evaluate(() => { location.hash = 'sell'; });
  await page.locator('.tile', {hasText: 'Rice'}).first().click();
  await page.locator('.cartbtn').click();
  await page.locator('.ant-drawer-open .ant-segmented-item', {hasText: 'Utang'}).click();
  await page.getByRole('button', {name: 'Choose customer'}).click();
  await page.locator('.ant-drawer-open .ant-list-item', {hasText: 'Aling Nena'}).click();
  await closePanel(page);
  await page.evaluate(() => { location.hash = 'utang'; });
  await expect.poll(() => peso(row.locator('.amt'))).toBe(owed0 + 58);
  // Owner removes the sale's utang row (newest first), then voids the sale.
  await row.click();
  await page.locator('.ant-drawer-open .ant-list-sm .ant-list-item').first().getByRole('button', {name: 'Remove entry'}).click();
  await page.locator('.ant-popover').getByRole('button', {name: 'Remove'}).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => peso(row.locator('.amt'))).toBe(owed0);
  await expect(page.locator('.pillbtn')).toHaveText('Saved', {timeout: 20_000});
  await page.evaluate(() => { location.hash = 'sales'; });
  await page.locator('.list-card .ant-list-item').first().click();
  await page.locator('.ant-drawer-open').getByRole('button', {name: 'Void sale'}).click();
  await page.locator('.ant-popover').getByRole('button', {name: 'Void sale'}).click();
  await page.evaluate(() => { location.hash = 'sell'; });
  await expect.poll(() => stockOf(page, 'Rice, 1 kg')).toBe(stock0);
  await expect(page.locator('.pillbtn')).toHaveText('Saved', {timeout: 20_000});
  await page.evaluate(() => { location.hash = 'utang'; });
  await expect.poll(() => peso(row.locator('.amt'))).toBe(owed0);
});

// Rules-free writes through the emulator's REST API (Bearer owner), for data shaped like an older app version.
const EMU = 'http://127.0.0.1:8080/v1/projects/demo-tindahan/databases/(default)/documents/';
const enc = v => v === null ? {nullValue: null} : typeof v === 'number' ? (Number.isInteger(v) ? {integerValue: String(v)} : {doubleValue: v}) : {stringValue: v};
const adminSet = (request, path, data, mask) => request.patch(EMU + path + (mask ? '?' + mask.map(f => 'updateMask.fieldPaths=' + f).join('&') : ''),
  {headers: {Authorization: 'Bearer owner'}, data: {fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)]))}});

test('a helper write before the owner migrates still ends with the right balance', async ({page, browser, request}) => {
  await newStore(page);
  const sid = await page.evaluate(async () => (await firebase.firestore().doc('users/' + firebase.auth().currentUser.uid).get()).data().store);
  await page.goto('about:blank'); // the owner's app is closed while the old data is set up and the helper writes
  const ok = r => expect(r.ok()).toBe(true);
  ok(await adminSet(request, `stores/${sid}`, {}, ['v'])); // store from before balances: no v
  ok(await adminSet(request, `stores/${sid}/customers/old`, {name: 'Lola Old', phone: null, due: null, reminded: null}));
  ok(await adminSet(request, `stores/${sid}/entries/old1`, {cust: 'old', t: 1, type: 'start', amt: 500, note: null, by: 'x'}));
  ok(await adminSet(request, 'invites/MGRATE22', {store: sid, expires: Date.now() + 3600e3, by: 'x', used: null}));

  const ctx = await browser.newContext({serviceWorkers: 'block', viewport: PHONE});
  const h = await ctx.newPage();
  await h.addInitScript(() => { try { localStorage.setItem('tindahan-lang', 'en'); } catch (e) {} });
  await h.goto('/');
  await h.waitForFunction(() => window.firebase && firebase.auth);
  await h.evaluate(async e => { await firebase.auth().createUserWithEmailAndPassword(e, 'secret123'); }, `helper-${Date.now()}@test.dev`);
  await h.getByRole('button', {name: 'Join a store'}).click();
  await h.getByRole('textbox').first().fill('MGRATE22');
  await h.getByRole('button', {name: 'Join store'}).click();
  await expect(h.locator('.tile').first()).toBeVisible();
  await h.addStyleTag({content: '.firebase-emulator-warning{display:none!important}'});
  await h.evaluate(() => { location.hash = 'utang'; });
  await h.locator('.list-card .ant-list-item', {hasText: 'Lola Old'}).click();
  await h.locator('.ant-drawer-open').getByRole('button', {name: 'Add utang'}).first().click();
  await h.locator('.ant-drawer-open .ant-card .ant-form-item', {hasText: 'Utang amount'}).locator('input').fill('20');
  await h.locator('.ant-drawer-open .ant-card').getByRole('button', {name: 'Add utang'}).click();
  await expect(h.locator('.ant-drawer-open .ant-list-sm')).toContainText('+₱20');
  // Wait until the server has the helper's write (bal 20: the helper's app knew no earlier balance).
  await expect.poll(async () => ((await (await request.get(EMU + `stores/${sid}/customers/old`, {headers: {Authorization: 'Bearer owner'}})).json()).fields.bal || {}).integerValue, {timeout: 20_000}).toBe('20');
  await ctx.close();

  await page.goto('/');
  await page.addStyleTag({content: '.firebase-emulator-warning{display:none!important}'});
  await page.evaluate(() => { location.hash = 'utang'; });
  await expect.poll(() => peso(page.locator('.list-card .ant-list-item', {hasText: 'Lola Old'}).locator('.amt')), {timeout: 20_000}).toBe(520);
});

const adminGet = (request, path) => request.get(EMU + path, {headers: {Authorization: 'Bearer owner'}});

test('owner deletes their account: helpers, records, store and user doc are gone', async ({page, browser, request}) => {
  await newStore(page);
  const {sid, uid} = await page.evaluate(async () => { const uid = firebase.auth().currentUser.uid; return {uid, sid: (await firebase.firestore().doc('users/' + uid).get()).data().store}; });
  expect((await adminSet(request, 'invites/DXACCT22', {store: sid, expires: Date.now() + 3600e3, by: uid, used: null})).ok()).toBe(true);
  const ctx = await browser.newContext({serviceWorkers: 'block', viewport: PHONE});
  const h = await ctx.newPage();
  await h.addInitScript(() => { try { localStorage.setItem('tindahan-lang', 'en'); } catch (e) {} });
  await h.goto('/');
  await h.waitForFunction(() => window.firebase && firebase.auth);
  const hid = await h.evaluate(async e => (await firebase.auth().createUserWithEmailAndPassword(e, 'secret123')).user.uid, `helper-${Date.now()}@test.dev`);
  await h.getByRole('button', {name: 'Join a store'}).click();
  await h.getByRole('textbox').first().fill('DXACCT22');
  await h.getByRole('button', {name: 'Join store'}).click();
  await expect(h.locator('.tile').first()).toBeVisible();
  await ctx.close();

  await expect(page.locator('.pillbtn')).toHaveText('Saved', {timeout: 20_000});
  await page.locator('.pillbtn').click();
  await page.locator('.ant-drawer-open').getByRole('button', {name: 'Delete my account'}).click();
  await page.locator('.ant-popover').getByRole('button', {name: 'Delete my account'}).click();
  await expect(page.getByRole('button', {name: 'Sign in with Google'})).toBeVisible({timeout: 30_000});
  for (const path of [`stores/${sid}`, `stores/${sid}/members/${uid}`, `stores/${sid}/members/${hid}`, `users/${uid}`])
    expect((await adminGet(request, path)).status(), path).toBe(404);
  for (const n of ['products', 'sales', 'customers', 'entries'])
    expect((await (await adminGet(request, `stores/${sid}/${n}`)).json()).documents, n).toBeUndefined();
});

test('utang to a customer deleted on another phone says it wasn’t recorded', async ({page, context, request}) => {
  await newStore(page);
  await expect(page.locator('.pillbtn')).toHaveText('Saved', {timeout: 20_000});
  const {sid, cid} = await page.evaluate(async () => {
    const db = firebase.firestore(), sid = (await db.doc('users/' + firebase.auth().currentUser.uid).get()).data().store;
    return {sid, cid: (await db.collection(`stores/${sid}/customers`).where('name', '==', 'Mang Jun').get()).docs[0].id};
  });
  await context.setOffline(true);
  await page.locator('.tile', {hasText: 'Rice'}).first().click();
  await page.locator('.cartbtn').click();
  await page.locator('.ant-drawer-open .ant-segmented-item', {hasText: 'Utang'}).click();
  await page.getByRole('button', {name: 'Choose customer'}).click();
  await page.locator('.ant-drawer-open .ant-list-item', {hasText: 'Mang Jun'}).click();
  await closePanel(page);
  // Another phone (the owner's) deleted Mang Jun while this one was offline.
  expect((await request.delete(EMU + `stores/${sid}/customers/${cid}`, {headers: {Authorization: 'Bearer owner'}})).ok()).toBe(true);
  await context.setOffline(false);
  await expect(page.locator('.ant-message')).toContainText('Mang Jun was deleted, so this utang of ₱58 wasn’t recorded', {timeout: 30_000});
});

test('owner is reminded to save a backup after a week; saving one hides it', async ({page}) => {
  await newStore(page);
  await expect(page.locator('.backup-due')).toHaveCount(0); // the week starts on first open
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('tindahan-backup-')) localStorage.setItem(k, String(Date.now() - 8 * 864e5)); });
  await page.reload();
  await page.addStyleTag({content: '.firebase-emulator-warning{display:none!important}'});
  const banner = page.locator('.backup-due');
  await expect(banner).toContainText('Save a backup of your store');
  const download = page.waitForEvent('download');
  await banner.getByRole('button', {name: 'Save backup file'}).click();
  expect((await download).suggestedFilename()).toMatch(/^tindahan-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(banner).toHaveCount(0);
});

test('the 7-day report picks up a sale another phone synced late, once its copy is 15 minutes old', async ({page, request}) => {
  await newStore(page);
  const sid = await page.evaluate(async () => (await firebase.firestore().doc('users/' + firebase.auth().currentUser.uid).get()).data().store);
  await page.evaluate(() => { location.hash = 'report'; });
  await page.locator('.ant-segmented-item', {hasText: '7 days'}).click();
  const total = page.locator('.stats .ant-card').first().locator('.snum');
  // Loaded once the 7 days add up to more than today (the sample store has sales on earlier days).
  const today = await peso(page.locator('.htotal'));
  await expect.poll(() => peso(total)).toBeGreaterThan(today);
  const s0 = await peso(total);
  // A helper's offline sale from yesterday arrives on the server now.
  const y = new Date(); y.setDate(y.getDate() - 1); y.setHours(12, 0, 0, 0);
  expect((await adminSet(request, `stores/${sid}/sales/late1`, {t: y.getTime(), total: 777, sub: 777, disc: 0, pay: 'cash', by: 'x'})).ok()).toBe(true);
  await page.locator('.ant-segmented-item', {hasText: 'Today'}).click();
  await page.locator('.ant-segmented-item', {hasText: '7 days'}).click();
  expect(await peso(total)).toBe(s0); // still the fresh copy
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 16 * 60000; });
  await page.locator('.ant-segmented-item', {hasText: 'Today'}).click();
  await page.locator('.ant-segmented-item', {hasText: '7 days'}).click();
  await expect.poll(() => peso(total)).toBeCloseTo(s0 + 777, 2);
});

test('a payment for a customer deleted on another phone says it wasn’t recorded', async ({page, context, request}) => {
  await newStore(page);
  await expect(page.locator('.pillbtn')).toHaveText('Saved', {timeout: 20_000});
  const {sid, cid} = await page.evaluate(async () => {
    const db = firebase.firestore(), sid = (await db.doc('users/' + firebase.auth().currentUser.uid).get()).data().store;
    return {sid, cid: (await db.collection(`stores/${sid}/customers`).where('name', '==', 'Aling Nena').get()).docs[0].id};
  });
  await context.setOffline(true);
  await page.evaluate(() => { location.hash = 'utang'; });
  await page.locator('.list-card .ant-list-item', {hasText: 'Aling Nena'}).click();
  await page.locator('.ant-drawer-open .ant-form-item', {hasText: 'Payment received'}).locator('input').fill('10');
  await page.locator('.ant-drawer-open').getByRole('button', {name: 'Record payment'}).click();
  await page.keyboard.press('Escape');
  expect((await request.delete(EMU + `stores/${sid}/customers/${cid}`, {headers: {Authorization: 'Bearer owner'}})).ok()).toBe(true);
  await context.setOffline(false);
  await expect(page.locator('.ant-message')).toContainText('Aling Nena was deleted, so this payment of ₱10 wasn’t recorded', {timeout: 30_000});
});

test('a phone clock over an hour off shows a warning, which goes once it is right', async ({page}) => {
  await newStore(page);
  await expect(page.locator('.clock-wrong')).toHaveCount(0);
  await page.evaluate(() => { const now = Date.now; window.__realNow = now; Date.now = () => now() + 3 * 3600e3; window.dispatchEvent(new Event('online')); });
  await expect(page.locator('.clock-wrong')).toContainText('This phone’s date or time is wrong');
  await page.evaluate(() => { Date.now = window.__realNow; window.dispatchEvent(new Event('online')); });
  await expect(page.locator('.clock-wrong')).toHaveCount(0);
});

test('an error in the app is reported anonymously, without query strings', async ({page, request}) => {
  await newStore(page);
  await page.evaluate(() => console.error(new Error('smoke boom at https://x.test/?oobCode=SECRET')));
  await expect.poll(async () => {
    const docs = (await (await request.get(EMU + 'errors', {headers: {Authorization: 'Bearer owner'}})).json()).documents || [];
    return docs.map(d => d.fields.msg.stringValue).find(m => m.includes('smoke boom')) || '';
  }, {timeout: 20_000}).toMatch(/^Error: smoke boom at https:\/\/x\.test\/(\s|$)/);
});

test('stock +/− and Save product ask first; Cancel changes nothing', async ({page}) => {
  await newStore(page);
  await page.evaluate(() => { location.hash = 'stock'; });
  const row = page.locator('.ant-list-item', {hasText: 'Egg'}).first();
  const count = async () => +(await row.innerText()).match(/(\d+) in stock/)[1];
  const stock0 = await count();
  const pop = text => page.locator('.ant-popover:not(.ant-popover-hidden)', {hasText: text});

  await row.getByRole('button', {name: 'More Egg'}).click();
  await pop('Add 1 to Egg?').getByRole('button', {name: 'Cancel'}).click();
  expect(await count()).toBe(stock0);

  await row.getByRole('button', {name: 'More Egg'}).click();
  await pop('Add 1 to Egg?').getByRole('button', {name: 'Add'}).click();
  await expect.poll(count).toBe(stock0 + 1);

  await row.getByRole('button', {name: 'Less Egg'}).click();
  await pop('Remove 1 from Egg?').getByRole('button', {name: 'Remove'}).click();
  await expect.poll(count).toBe(stock0);

  await page.getByRole('button', {name: 'Add product'}).click();
  const drawer = page.locator('.ant-drawer-open');
  await drawer.locator('input').nth(0).fill('Test Soap');
  await drawer.locator('input').nth(1).fill('25');
  await drawer.getByRole('button', {name: 'Save product'}).click();
  await pop('Add this product?').getByRole('button', {name: 'Cancel'}).click();
  await expect(drawer).toBeVisible();
  await expect(page.locator('main .ant-list-item', {hasText: 'Test Soap'})).toHaveCount(0);

  await drawer.getByRole('button', {name: 'Save product'}).click();
  await pop('Add this product?').getByRole('button', {name: 'Save'}).click();
  await expect(page.locator('main .ant-list-item', {hasText: 'Test Soap'})).toBeVisible();
});

// Owner makes a helper code; a fresh browser profile signs up and joins with it. Returns the helper's page.
async function joinHelper(page, browser){
  await page.locator('.pillbtn').click();
  await page.getByRole('button', {name: 'Add helper'}).click();
  const code = (await page.locator('.ant-drawer-open .otp-code').innerText()).trim();
  await page.locator('.ant-drawer-open .ant-drawer-close').click();
  const ctx = await browser.newContext({serviceWorkers: 'block', viewport: PHONE});
  const h = await ctx.newPage();
  await h.addInitScript(() => { try { localStorage.setItem('tindahan-lang', 'en'); } catch (e) {} });
  await h.goto('/');
  await h.waitForFunction(() => window.firebase && firebase.auth);
  await h.evaluate(async e => { await firebase.auth().createUserWithEmailAndPassword(e, 'secret123'); }, `helper-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.dev`);
  await h.getByRole('button', {name: 'Join a store'}).click();
  await h.getByRole('textbox').first().fill(code);
  await h.getByRole('button', {name: 'Join store'}).click();
  await expect(h.locator('.tile').first()).toBeVisible();
  await h.addStyleTag({content: '.firebase-emulator-warning{display:none!important}'});
  return h;
}

test('owner gives a helper products and void access', async ({page, browser}) => {
  await newStore(page);
  const h = await joinHelper(page, browser);
  const helperRow = page.locator('.ant-drawer-open .ant-list-item', {hasText: 'helper-'});
  const flip = async name => {
    if (!await page.locator('.ant-drawer-open').isVisible()) await page.locator('.pillbtn').click();
    await helperRow.getByRole('switch', {name}).click();
  };

  // Products on: the helper can add products and sees the cost field, without a reload.
  await flip('Products');
  await h.evaluate(() => { location.hash = 'stock'; });
  await expect(h.getByRole('button', {name: 'Add product'})).toBeVisible({timeout: 20_000});
  await h.getByRole('button', {name: 'Add product'}).click();
  await expect(h.locator('.ant-drawer-open')).toContainText('Cost price');
  await h.locator('.ant-drawer-open').getByRole('button', {name: 'Cancel'}).click();

  // Void on: the helper voids their own cash sale and the stock comes back.
  await flip('Void sales');
  await h.evaluate(() => { location.hash = 'sell'; });
  const stock0 = await stockOf(h, 'Egg');
  await h.locator('.tile', {hasText: 'Egg'}).first().click();
  await h.locator('.cartbtn').click();
  await h.getByRole('button', {name: 'Complete cash sale'}).click();
  await expect(h.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('Sale saved');
  await h.locator('.ant-drawer-open').getByRole('button', {name: 'New sale'}).click();
  await h.evaluate(() => { location.hash = 'sales'; });
  await h.locator('.list-card .ant-list-item').first().click();
  await h.locator('.ant-drawer-open').getByRole('button', {name: 'Void sale'}).click();
  await h.locator('.ant-popover:not(.ant-popover-hidden)').getByRole('button', {name: 'Void sale'}).click();
  await h.evaluate(() => { location.hash = 'sell'; });
  await expect.poll(() => stockOf(h, 'Egg'), {timeout: 20_000}).toBe(stock0);

  // Products off again: Add product goes away. Owner-only items never show.
  await flip('Products');
  await h.evaluate(() => { location.hash = 'stock'; });
  await expect(h.getByRole('button', {name: 'Add product'})).toHaveCount(0, {timeout: 20_000});
  await h.locator('.pillbtn').click();
  await expect(h.locator('.ant-drawer-open')).not.toContainText('Add helper');
  await expect(h.locator('.ant-drawer-open')).not.toContainText('Load the sample store');
});
