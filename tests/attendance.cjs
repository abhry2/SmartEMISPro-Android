const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const read = require('../app/src/main/assets/attendance-read.js');
const context = { grade: 'G1', section: 'S1', period: 'P1', date: '2026-12-01' };
const html = [1, 2, 3].map(n => '<tr><td><a href="/Student/Home/StudentProfile/' + n +
  '">Fixture</a></td><td><select class="ArrayReason"><option value="' + n +
  '">Fixture</option></select></td></tr>').join('');
const table = new JSDOM('<table>' + html + '</table>', {url: 'https://example.invalid'}).window.document.querySelector('table');
const original = table.outerHTML;
assert.deepEqual(read(context, {...context}, table), [1, 2, 3].map(n => ({studentId: String(n), code: n - 1})));
for (const field of Object.keys(context)) {
  assert.throws(() => read(context, {...context, [field]: 'different'}, table), /Unconfirmed/);
  assert.throws(() => read(context, {...context, [field]: ''}, table), /Unconfirmed/);
}
assert.equal(table.outerHTML, original);
table.rows[2].cells[0].innerHTML = table.rows[0].cells[0].innerHTML;
assert.throws(() => read(context, context, table), /Invalid/);
