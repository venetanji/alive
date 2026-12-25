import assert from 'node:assert/strict';
import {test} from 'node:test';
import {tensionAliveInit} from './alive-init.mjs';
import {applyAliveTensionEdit, tensionPanelControls} from './panel.mjs';
import {tensionDescriptors, tensionNativeWrites, validateTensionState} from './profile.mjs';

test('Tension Alive Init has complete native state and leaves slot 2 unwritten', () => {
  const state = tensionAliveInit();
  assert.deepEqual(validateTensionState(state), state);
  assert.notEqual(tensionAliveInit().values, state.values);
  assert.equal(state.values.length, 130);
  assert.equal(state.values[2], 0);
  assert.equal(tensionNativeWrites(state).length, 129);
});

test('Tension edits the qualified normalized controls without affecting other slots', () => {
  const state = tensionAliveInit();
  const changes = Object.fromEntries(tensionPanelControls.map(({key}) => [key, .625]));
  const returned = applyAliveTensionEdit(state, changes);
  const expected = state.values.slice();
  for (const {index} of tensionPanelControls) expected[index] = .625;
  assert.deepEqual(returned.values, expected);
  assert.notDeepEqual(returned.values, state.values);
  for (const {key, index} of tensionPanelControls) {
    assert.equal(tensionDescriptors[index].initialized, 1);
    assert.throws(() => applyAliveTensionEdit(state, {[key]: 1.001}), /slot/);
  }
  assert.throws(() => applyAliveTensionEdit(state, {2: 1}), /unavailable/);
  assert.strictEqual(applyAliveTensionEdit(state, {}), state);
});
