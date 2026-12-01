import {readFileSync} from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const text = html.split('/* MODEL:BEGIN */')[1].split('/* MODEL:END */')[0];
const names = ['r2', 'dayKey', 'balance', 'daysFromSales', 'custsFromDocs', 'saleFrom', 'stockLabel', 'newInviteCode', 'normInvite', 'backup3', 'parseBackup3', 'checkBackup3', 'chunk', 'balDelta', 'balancesOf'];
export const loadModel = () => new Function(text + `; return {${names.join(',')}};`)();
