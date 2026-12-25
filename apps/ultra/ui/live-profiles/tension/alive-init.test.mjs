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

test('String and Filter/Global edits preserve compound fields, signs and the reserved voice slots', () => {
  const original = tensionAliveInit();
  const state = applyAliveTensionEdit(original, {
    ExcitatorParameterXVelMod: -.75, FilterType: 9, BodyType: 4,
    PortamentoProportional: 1, Octave: -2, Transpose: 10, LFOSync: 24,
    KeyboardUnison: 2, Polyphony: 9, PitchBendRange: 6,
  });
  assert.deepEqual(state.values.slice(0,5), [8,.5,0,1,22]);
  assert.deepEqual(state.values.slice(6,8), [2,1]);
  assert.deepEqual(state.values.slice(41,43), [.75,1]);
  assert.deepEqual(state.values.slice(91,93), [4,1]);
  assert.deepEqual([22,86,114].map(i => state.values[i]), [0,24,4]);
  assert.deepEqual(state.values.slice(121), original.values.slice(121));
  const off = applyAliveTensionEdit(state, {BodyType: 0, KeyboardUnison: 0, Polyphony: 0});
  assert.deepEqual([0,6,7,114].map(i => off.values[i]), [0,0,0,0]);
  for (const changes of [{BodyType:5},{FilterType:1.5},{FilterType:10},{ExcitatorParameterXVelMod:-2},
    {Octave:-4},{ExcitatorToggle:.1},{ChannelPressureTarget1:0},{DummyPerNotePitchBendRange:2}])
    assert.throws(()=>applyAliveTensionEdit(original, changes), /Tension/);
  assert.deepEqual(original, tensionAliveInit());
});
