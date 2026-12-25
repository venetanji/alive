import assert from 'node:assert/strict';
import test from 'node:test';
import {electricModelFields} from './default-model.mjs';
import {buildElectricOrdinaryNoteState} from './factory-state.mjs';
import {validateElectricState} from './state.mjs';

function model(){
  return new Map(electricModelFields.map(key => [key, key === 'On' ? true :
    key === 'Polyphony' ? 30 : key === 'KeyboardTranspose' ? 12 : key === 'PickupModel' ? 1 :
    key === 'PerNotePitchBendRange' ? 0 : .5]));
}

test('ordinary notes seed the sole runtime slot without substituting the saved bend setting', () => {
  const values = model();
  const state = buildElectricOrdinaryNoteState(values);
  assert.deepEqual(validateElectricState(state), state);
  assert.equal(state.values.length, 33);
  assert.equal(state.values[23], 1);
  assert.equal(state.values[32], 48);
  assert.equal(values.has('DummyPerNotePitchBendRange'), false);
  assert.equal(values.get('PerNotePitchBendRange'), 0);
  assert.ok(Object.isFrozen(state.values));
});

test('an explicit native bend setting remains explicit and missing mapped fields reject', () => {
  const values = model();
  values.set('DummyPerNotePitchBendRange', 0);
  assert.equal(buildElectricOrdinaryNoteState(values).values[32], 0);
  values.delete('PickupDistance');
  assert.throws(() => buildElectricOrdinaryNoteState(values), /PickupDistance/);
  values.set('PickupDistance', 1.01);
  assert.throws(() => buildElectricOrdinaryNoteState(values), /PickupDistance/);
});

test('a bypassed standalone preset cannot silently become an active instrument', () => {
  const values = model();
  values.set('On', false);
  assert.throws(() => buildElectricOrdinaryNoteState(values), /active/);
});

test('ordinary-note state rejects unknown fields and invalid saved host bend settings', () => {
  const values = model();
  values.set('FutureSetting', 1);
  assert.throws(() => buildElectricOrdinaryNoteState(values), /FutureSetting/);
  values.delete('FutureSetting');
  values.set('PerNotePitchBendRange', 49);
  assert.throws(() => buildElectricOrdinaryNoteState(values), /PerNotePitchBendRange/);
  values.delete('PerNotePitchBendRange');
  assert.throws(() => buildElectricOrdinaryNoteState(values), /PerNotePitchBendRange/);
});
