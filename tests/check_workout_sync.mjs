import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp, readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const artifacts = resolve(project, '.test-artifacts');
const profile = await mkdtemp(resolve(artifacts, 'chrome-sync-'));
const chrome = process.env.CHROME_BIN ?? (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'chromium');
const html = await readFile(resolve(project, 'docs', 'index.html'));
const server = createServer((request, response) => {
  if (new URL(request.url, 'http://localhost').pathname !== '/index.html') {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {'content-type':'text/html; charset=utf-8'}).end(html);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const appURL = 'http://127.0.0.1:' + server.address().port + '/index.html';
const browser = spawn(chrome, [
  '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-crashpad-for-testing', '--disable-breakpad', '--noerrdialogs',
  '--disable-background-networking', '--remote-debugging-port=0',
  '--user-data-dir=' + profile, 'about:blank',
], {windowsHide:true, stdio:['ignore', 'ignore', 'pipe']});
let browserError = '';
browser.stderr.on('data', data => { browserError += data; });
const pages = [];
function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', ({data}) => {
    const message = JSON.parse(data);
    const handler = pending.get(message.id);
    if (!handler) return;
    pending.delete(message.id);
    if (message.error) handler.reject(message.error);
    else handler.resolve(message.result);
  });
  const ready = new Promise((done, fail) => {
    const timeout = setTimeout(() => fail(new Error('DevTools WebSocket did not open: ' + url)), 10000);
    ws.addEventListener('open', () => { clearTimeout(timeout); done(); }, {once:true});
    ws.addEventListener('error', error => { clearTimeout(timeout); fail(error); }, {once:true});
  });
  return {ws, ready, command:(method, params = {}) => new Promise((resolve, reject) => {
    const callId = ++id;
    pending.set(callId, {resolve, reject});
    ws.send(JSON.stringify({id:callId, method, params}));
  })};
}

try {
  let port;
  for (let attempt = 0; attempt < 100 && !port; attempt++) {
    try { port = (await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; }
    catch { await delay(50); }
  }
  assert.ok(port, 'Chrome did not expose DevTools. ' + browserError);
  const endpoint = 'http://127.0.0.1:' + port;
  const createPage = async () => {
    const response = await fetch(endpoint + '/json/new?' + encodeURIComponent(appURL), {method:'PUT'});
    assert.ok(response.ok, 'Could not open a second browser tab');
    const target = await response.json();
    const page = connect(target.webSocketDebuggerUrl);
    await page.ready;
    pages.push(page);
    await page.command('Page.enable');
    await page.command('Runtime.enable');
    return page;
  };
  const firstPage = await createPage();
  const secondPage = await createPage();
  console.log('Opened two test tabs.');
  const evaluate = (page, expression) => page.command('Runtime.evaluate', {
    expression, returnByValue:true, awaitPromise:true,
  }).then(result => {
    if (result.exceptionDetails) throw new Error(result.result.description ?? result.exceptionDetails.text);
    return result.result.value;
  });
  const waitFor = async (page, expression, message) => {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await evaluate(page, expression)) return;
      await delay(50);
    }
    assert.fail(message);
  };
  await waitFor(firstPage, 'document.body?.classList.contains("app-ready")', 'First tab did not load');
  await waitFor(secondPage, 'document.body?.classList.contains("app-ready")', 'Second tab did not load');
  console.log('Both test tabs loaded.');
  await evaluate(firstPage, 'localStorage.clear()');
  await firstPage.command('Page.reload');
  await secondPage.command('Page.reload');
  await waitFor(firstPage, 'document.body?.classList.contains("app-ready")', 'First tab did not reload');
  await waitFor(secondPage, 'document.body?.classList.contains("app-ready")', 'Second tab did not reload');

  await evaluate(firstPage, `document.querySelector('#start-free-workout').click();
    document.querySelector('#chest .start-exercise').click()`);
  await waitFor(secondPage, 'activeWorkout?.running?.exercise === "chest"', 'Second tab did not receive the active exercise');
  console.log('Second tab received the workout.');
  await evaluate(firstPage, `(() => { const input = document.querySelectorAll('.set-row-amount')[0];
    input.value = '8'; input.dispatchEvent(new Event('input', {bubbles:true}));
    const weight = document.querySelectorAll('.set-row-weight')[0];
    weight.value = '20'; weight.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await waitFor(secondPage, `document.querySelectorAll(".set-row-amount")[0]?.value === "8" &&
    document.querySelectorAll(".set-row-weight")[0]?.value === "20"`, 'Second tab did not refresh the first series');
  await evaluate(secondPage, `(() => { const amount = document.querySelectorAll('.set-row-amount')[1];
    amount.value = '9'; amount.dispatchEvent(new Event('input', {bubbles:true}));
    const weight = document.querySelectorAll('.set-row-weight')[1];
    weight.value = '25'; weight.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await waitFor(firstPage, `(() => {
    const running = JSON.parse(localStorage.getItem(workoutKey)).active.running;
    return running.draftRows[0].amount === '8' && running.draftRows[0].weight === '20' &&
      running.draftRows[1].amount === '9' && running.draftRows[1].weight === '25';
  })()`, 'Independent series were not merged');
  console.log('Independent series merged.');

  await evaluate(firstPage, 'window.confirm = () => false');
  await evaluate(secondPage, 'window.confirm = () => true');
  await evaluate(secondPage, `document.querySelectorAll('.set-row-amount')[0].value = '11'`);
  await evaluate(firstPage, `(() => { const input = document.querySelectorAll('.set-row-amount')[0];
    input.value = '10'; input.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await waitFor(firstPage, `JSON.parse(localStorage.getItem(workoutKey)).active.running.draftRows[0].amount === '11'`,
    'Confirmed same-series overwrite was not saved');
  await waitFor(secondPage, 'document.querySelectorAll(".set-row-amount")[0]?.value === "11"',
    'Second tab did not retain the confirmed value');
  console.log('Chrome: two-tab independent-series merge and confirmed same-series conflict passed.');
} finally {
  for (const page of pages) page.ws.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
}
