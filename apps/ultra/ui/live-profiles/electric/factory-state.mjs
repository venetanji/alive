import {electricModelFields, parseElectricDefaultPresetXml} from './default-model.mjs';
import {electricIdentity} from './facts.mjs';
import {planElectricInitialization} from './initialization.mjs';
import {validateElectricState} from './state.mjs';

export const electricOrdinaryNoteSeed = Object.freeze({
  field: 'DummyPerNotePitchBendRange', index: 32, value: 48,
  authority: 'Electric r7 host constructor',
  packetSha256: 'feeee9c218f92c0d980847398e18db703e8e663fad24e019bb67b3a6955850a8',
});

const supportedFields = new Set([...electricModelFields, electricOrdinaryNoteSeed.field]);

export function buildElectricOrdinaryNoteState(modelValues) {
  if (!(modelValues instanceof Map) || modelValues.get('On') !== true) {
    throw Error('Electric: expected an active standalone model.');
  }
  for (const field of modelValues.keys()) {
    if (!supportedFields.has(field)) throw Error(`Electric: unsupported Manual field ${String(field)}.`);
  }
  const savedBend = modelValues.get('PerNotePitchBendRange');
  if (!Number.isInteger(savedBend) || savedBend < 0 || savedBend > 48) {
    throw Error('Electric: saved PerNotePitchBendRange must be an integer from 0 to 48.');
  }
  const {field, value} = electricOrdinaryNoteSeed;
  const explicit = new Map(modelValues);
  if (!explicit.has(field)) explicit.set(field, value);
  const plan = planElectricInitialization(explicit);
  if (!plan.ready) throw Error(`Electric: missing mapped values for ${plan.missing.map(row => row.key).join(', ')}.`);
  const {version, profile, dllSha256, guiSha256, graphicsSha256} = electricIdentity;
  const state = validateElectricState({version, profile, dllSha256, guiSha256, graphicsSha256, values: plan.values});
  return Object.freeze({...state, values: Object.freeze(state.values)});
}

export function loadElectricFactoryState(xml, options) {
  return buildElectricOrdinaryNoteState(parseElectricDefaultPresetXml(xml, options).values);
}
