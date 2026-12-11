import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, firefox, webkit} from 'playwright';

const project = fileURLToPath(new URL('../', import.meta.url));
const artifacts = resolve(project, '.test-artifacts');
await mkdir(artifacts, {recursive:true});

const engineName = process.argv[2] ?? process.env.SMOKE_BROWSER ?? '';
const engine = {chromium, firefox, webkit}[engineName];
assert.ok(engine, 'Choose one browser: chromium, firefox, or webkit');

const html = await readFile(resolve(project, 'docs', 'index.html'));
const server = createServer((request, response) => {
  if (new URL(request.url, 'http://localhost').pathname !== '/index.html') {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {'content-type':'text/html; charset=utf-8'}).end(html);
});
await new Promise((resolveListen, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolveListen);
});

let browser;
let page;
const pageErrors = [];
try {
  browser = await engine.launch({headless:true});
  const context = await browser.newContext({acceptDownloads:true});
  page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => {
    const text = message.text();
    const webkitSelectStyleNotice = engineName === 'webkit' &&
      text.includes('Refused to apply a stylesheet') && text.includes('style-src directive');
    if (message.type() === 'error' && !webkitSelectStyleNotice) pageErrors.push(text);
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  await page.goto(url);
  await page.waitForFunction(() => document.body.classList.contains('app-ready'));

  await page.locator('#start-free-workout').click();
  await page.locator('#workout-pick').selectOption('press');
  await page.locator('#start-picked').click();
  await page.waitForFunction(() => location.hash === '#press' &&
    document.querySelector('#press').classList.contains('view-exercise'));
  await page.locator('#set-sheet-rows .set-row-amount').first().fill('8');
  await page.locator('#set-sheet-rows .set-row-weight').first().fill('20');
  await page.locator('#finish-running').click();
  await page.evaluate(() => { location.hash = '#teraz'; });
  await page.waitForFunction(() => !document.querySelector('#teraz').hidden);
  await page.locator('#finish-workout').click();
  await page.waitForFunction(() => document.querySelector('#finish-workout').hidden);

  await page.locator('.app-nav a[href="#dennik"]').click();
  await page.locator('#history-workouts .history-workout').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains('app-ready'));
  assert.equal(await page.evaluate(() => workoutHistory.length), 1);
  assert.deepEqual(await page.evaluate(() => workoutHistory[0].exercises[0].sets[0]),
    {amount:8, weight:20, side:null});

  await page.evaluate(() => { location.hash = '#sprava-dat'; });
  await page.waitForFunction(() => !document.querySelector('#sprava-dat').hidden);
  const downloadWait = page.waitForEvent('download');
  await page.locator('#export-log').click();
  const download = await downloadWait;
  const backupPath = await download.path();
  assert.ok(backupPath, 'JSON backup download is missing');
  const backup = JSON.parse(await readFile(backupPath, 'utf8'));
  assert.equal(backup.workouts.length, 1);
  assert.equal(backup.workouts[0].exercises[0].sets[0].amount, 8);

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains('app-ready'));
  assert.equal(await page.evaluate(() => workoutHistory.length), 0);
  await page.locator('#backup-file').setInputFiles(backupPath);
  await page.locator('#journal-status').filter({hasText:'Záloha načítaná.'}).waitFor();
  assert.equal(await page.evaluate(() => workoutHistory.length), 1);
  assert.deepEqual(await page.evaluate(() => workoutHistory[0].exercises[0].sets[0]),
    {amount:8, weight:20, side:null});
  assert.deepEqual(pageErrors, []);
  console.log(`${engineName}: open, save a set, finish, reload, and JSON export/import passed.`);
} catch (error) {
  if (page) {
    await page.screenshot({path:resolve(artifacts, `smoke-${engineName}-failure.png`), fullPage:true}).catch(() => {});
    await writeFile(resolve(artifacts, `smoke-${engineName}-failure.txt`),
      [error.stack ?? String(error), ...pageErrors].join('\n\n'), 'utf8').catch(() => {});
  }
  throw error;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
