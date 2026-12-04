import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestReviews } from '../lib/live/admission';
test('latest review wins regardless of row order, and unknown statuses read as pending', () => {
  const latest = latestReviews([
    { attendee_id: 'a', status: 'cleared', version: 2 },
    { attendee_id: 'a', status: 'pending', version: 1 },
    { attendee_id: 'b', status: 'hold', version: 1 },
    { attendee_id: 'a', status: 'hold', version: 3 },
    { attendee_id: 'c', status: 'unexpected', version: 1 },
  ]);
  assert.deepEqual(latest.get('a'), { status: 'hold', version: 3 });
  assert.deepEqual(latest.get('b'), { status: 'hold', version: 1 });
  assert.deepEqual(latest.get('c'), { status: 'pending', version: 1 });
  assert.equal(latest.get('d'), undefined);
});
