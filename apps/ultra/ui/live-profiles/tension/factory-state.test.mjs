import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTensionOrdinaryNoteState, tensionModelFields} from './factory-state.mjs';
import {tensionNativeWrites} from './profile.mjs';

function fixture(fields = {}) {
  const values = Object.fromEntries(tensionModelFields.map(key => [key, 0]));
  for (const key of Object.keys(values)) {
    if (/Toggle$|Absolute$|^Portamento(Proportional|Legato)$|^DamperGated$/.test(key)) values[key] = false;
  }
  return new Map(Object.entries({...values, On: true, LFOSyncToggle: 0, ...fields}));
}

test('StringStudio supplies complete grouped commands including the ordinary-note dummy source', () => {
  const model = fixture({Polyphony: 9, PitchBendRange: 12, Octave: -3, Transpose: 12,
    KeyboardUnisonToggle: true, KeyboardUnison: 1, GeoDamperVelModulation: -.75,
    LFOSyncToggle: 1, LFOSync: 23, FilterType: 9, BodyType: 3, BodyToggle: true,
    BodyHighCut: .25, BodyLowCut: .75, PerNotePitchBendRange: 2, SlideRange2: -.5});
  assert.equal(model.size, 108);
  const state = buildTensionOrdinaryNoteState(model);
  const {values} = state;
  assert.equal(tensionNativeWrites(state).length, 129);
  assert.deepEqual(values.slice(0,8), [8,1,0,0,24,0,2,1]);
  assert.equal(values[22], 1);
  assert.deepEqual(values.slice(34,36), [.75,1]);
  assert.equal(values[86], 24);
  assert.deepEqual(values.slice(91,93), [4,1]);
  assert.equal(values[114], 4);
  assert.deepEqual(values.slice(117,119), [.25,.75]);
  assert.equal(values[121], 48);
  assert.equal(values[129], -.5);
  const other = buildTensionOrdinaryNoteState(fixture({PortamentoProportional: true,
    BodyType: 3, KeyboardUnison: 1, LFOSync: 23, GeoDamperVelModulation: .75})).values;
  assert.deepEqual([0,6,7,22,35,86,114].map(i => other[i]), Array(7).fill(0));
});

test('missing, inactive, out of range and dormant controls fail before writing a partial state', () => {
  for (const key of tensionModelFields) {
    const model = fixture();
    model.delete(key);
    model.set('Unexpected', 1);
    assert.throws(() => buildTensionOrdinaryNoteState(model), /Tension/, key);
  }
  for (const change of [{On: false}, {PitchBendRange: 13}, {Transpose: .5}, {StringDecay: 1.000000001},
    {BodyType: 4}, {LFOSyncToggle: true}, {LFOSync: 24}, {ChannelPressureRange1: -1.2},
    {PerNotePitchBendRange: 49}, {PortamentoProportional: 0}, {FilterType: 10}]) {
    assert.throws(() => buildTensionOrdinaryNoteState(fixture(change)), /Tension/);
  }
});
