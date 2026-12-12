import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {PRINT_ACTIONS_CSS, printActionsHtml, printActionsScript} from './print-actions.js';

/** Runs the toolbar script in a minimal page and reports what each button did. */
function page({userAgent, bridge, path = '/api/download/42/pdf', historyLength = 1}) {
  const calls = [], notice = {hidden: true, scrollIntoView() {}}, docx = {href: '#', parentNode: {removeChild() {}}};
  const timers = [];
  const window = {
    AndroidPrint: bridge ? {print: title => calls.push(['app.print', title]), close: () => calls.push(['app.close'])} : undefined,
    print: () => calls.push(['window.print']),
    close: () => calls.push(['window.close']),
    addEventListener() {},
  };
  const context = {
    window, navigator: {userAgent}, history: {length: historyLength, back: () => calls.push(['history.back'])},
    location: {pathname: path, search: '', set href(value) { calls.push(['navigate', value]); }},
    document: {title: 'Kitab', getElementById: id => (id === 'pa-notice' ? notice : id === 'pa-docx' ? docx : null)},
    setTimeout: fn => timers.push(fn),
  };
  vm.runInNewContext(printActionsScript().replace(/^<script>|<\/script>$/g, ''), context);
  return {window, calls, notice, docx, runTimers: () => timers.splice(0).forEach(fn => fn())};
}
const APP_OLD = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 MaktabahApp/16';
const BROWSER = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';

test('in a browser the buttons print and close as before, falling back to the reader', () => {
  const p = page({userAgent: BROWSER});
  p.window.maktabahPrint();
  p.window.maktabahClose();
  p.runTimers();
  assert.deepEqual(p.calls, [['window.print'], ['window.close'], ['navigate', '/#/read/42']]);
});

test('the app from 1.1.5 prints and closes through its bridge', () => {
  const p = page({userAgent: APP_OLD.replace('/16', '/17'), bridge: true});
  p.window.maktabahPrint();
  p.window.maktabahClose();
  assert.deepEqual(p.calls, [['app.print', 'Kitab'], ['app.close']]);
});

test('an older app gets the Word download and Tutup goes back', () => {
  const p = page({userAgent: APP_OLD, historyLength: 3});
  p.window.maktabahPrint();
  assert.equal(p.notice.hidden, false);
  assert.equal(p.docx.href, '/api/download/42');
  p.window.maktabahClose();
  p.runTimers();
  assert.deepEqual(p.calls, [['window.close'], ['history.back']]);
});

test('the toolbar is hidden when printing, and the dialog can open by itself', () => {
  assert.match(PRINT_ACTIONS_CSS, /@media print\{\.pa-bar,\.pa-notice\{display:none!important\}\}/);
  assert.match(printActionsHtml('Judul'), /maktabahPrint\(\)[\s\S]*maktabahClose\(\)/);
  assert.match(printActionsScript({autoPrintMs: 700}), /autoprint=0[\s\S]*700/);
});
