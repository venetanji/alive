import assert from 'node:assert/strict';
import {test} from 'node:test';
import {electricDescriptors, electricIdentity} from './facts.mjs';
import {applyAliveElectricEdit, electricPanelPages} from './panel.mjs';
import {electricParameterDisplay} from './parameter-display.mjs';
import {electricParameterMapping} from './parameter-mapping.mjs';

const {device, entrypoint, ...identity} = electricIdentity;
const state = {...identity, values: electricDescriptors.map(({index, min}) => index === 32 ? 48 : min)};

test('each ordinary-note control has one curated position and physical display', () => {
  assert.deepEqual(electricPanelPages.map(page => page.label), ['Hammer', 'Fork', 'Damper/Pickup', 'Global']);
  const keys = electricPanelPages.flatMap(page => page.groups.flatMap(group => group.parameters.map(row => row.key)));
  const nativeIndices = keys.map(key => {
    assert.equal(electricParameterDisplay(key)?.qualified, true, key);
    return electricParameterMapping(key)?.index;
  }).sort((a, b) => a - b);
  assert.deepEqual(nativeIndices, electricDescriptors.slice(0, 32).map(row => row.index));
});

test('electric panel edits update only the selected mapped slots and retain the constructor seed', () => {
  const next = applyAliveElectricEdit(state, {Volume: .65, PickupModel: 1, KeyboardTranspose: 15});
  const changed = next.values.flatMap((value, index) => value === state.values[index] ? [] : [[index, value]]);
  assert.deepEqual(changed, [[2, Math.fround(.65)], [23, 1], [30, 15]]);
  assert.equal(next.values[32], 48);
  assert.equal(state.values[2], 0);
  assert.throws(() => applyAliveElectricEdit(next, {PickupModel: .5}), /integer/);
  assert.throws(() => applyAliveElectricEdit(next, {DummyPerNotePitchBendRange: 24}), /unavailable/);
  assert.throws(() => applyAliveElectricEdit(next, {PerNotePitchBendRange: 24}), /unavailable/);
});
