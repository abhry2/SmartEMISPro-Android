/* Read a previously captured attendance table only after its response context
 * has been independently confirmed. No network, storage or DOM mutations. */
function readAttendanceRows(requested, confirmed, table) {
  for (const field of ['grade', 'section', 'period', 'date']) {
    const value = requested?.[field];
    if (typeof value !== 'string' || !value.trim() || value !== confirmed?.[field]) {
      throw new Error('Unconfirmed attendance context: ' + field);
    }
  }
  if (!table || table.tagName !== 'TABLE') throw new Error('Missing attendance table');
  const seen = new Set();
  const rows = [];
  for (const row of table.rows) {
    const links = row.querySelectorAll('a[href*="/Student/Home/StudentProfile/"]');
    if (!links.length && row.cells.length && [...row.cells].every(cell => cell.tagName === 'TH')) continue;
    const controls = row.querySelectorAll('select.ArrayReason');
    const id = links.length === 1 && /^\/Student\/Home\/StudentProfile\/(\d+)\/?$/.exec(links[0].pathname)?.[1];
    if (!id || seen.has(id) || controls.length !== 1 || controls[0].disabled ||
        !['1', '2', '3'].includes(controls[0].value)) throw new Error('Invalid attendance row');
    seen.add(id);
    rows.push({studentId: id, code: Number(controls[0].value) - 1});
  }
  if (!rows.length) throw new Error('Empty attendance table');
  return rows;
}
if (typeof module !== 'undefined') module.exports = readAttendanceRows;
