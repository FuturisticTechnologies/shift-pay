import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The Manager Approval stat strip and status filter read the right counts.
 * SP-177, TC-SP-009.
 *
 * The lead "Awaiting action" tile was once bound to counts.all, which reports
 * the size of the team rather than the size of the queue. data.counts is
 * display-only, so nothing but a person looking at the screen would ever notice.
 * This reads the template from disk so the binding cannot drift back unseen.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = fs.readFileSync(
  path.join(ROOT, 'Manager Approval UI Widget', 'widget.template.html'),
  'utf8'
);

/** The text of the `.shift-mgr__stat` tile whose label is `label`. */
function tileValue(label) {
  const re = new RegExp(
    '<span class="shift-mgr__statk">' + label + '</span>' + /\s*/.source + '<span class="shift-mgr__statv[^"]*">([^<]*)</span>'
  );
  const m = re.exec(TEMPLATE);
  assert.ok(m, `no stat tile labelled "${label}"`);
  return m[1];
}

/** The text of the status-filter <option> with value `value`. */
function optionText(value) {
  const m = new RegExp('<option value="' + value + '">([^<]*)</option>').exec(TEMPLATE);
  assert.ok(m, `no status option "${value}"`);
  return m[1];
}

describe('manager stat strip', () => {
  test('the lead tile counts submitted timesheets, not every row', () => {
    assert.match(tileValue('Awaiting action'), /counts\.submitted/);
    assert.doesNotMatch(tileValue('Awaiting action'), /counts\.all/);
  });

  test('the Approved and Rejected tiles read their own counts', () => {
    assert.match(tileValue('Approved'), /counts\.approved/);
    assert.match(tileValue('Rejected'), /counts\.rejected/);
  });

  test('each status option shows the same count as its tile', () => {
    assert.match(optionText('submitted'), /counts\.submitted/);
    assert.match(optionText('approved'), /counts\.approved/);
    assert.match(optionText('rejected'), /counts\.rejected/);
    assert.match(optionText('notSubmitted'), /counts\.notSubmitted/);
    assert.match(optionText('all'), /counts\.all/);
  });
});
