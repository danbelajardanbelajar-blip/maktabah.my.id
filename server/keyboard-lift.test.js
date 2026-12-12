import test from 'node:test';
import assert from 'node:assert/strict';
import {liftDistance, LIFT_MARGIN} from '../src/lib/keyboard-lift.ts';

test('a field is lifted to just below the visible top, never pulled down', () => {
  assert.equal(liftDistance(400, 0), 400 - LIFT_MARGIN);
  assert.equal(liftDistance(400, 100), 300 - LIFT_MARGIN);
  assert.equal(liftDistance(LIFT_MARGIN, 0), 0);
  assert.equal(liftDistance(5, 0), 0);
});
