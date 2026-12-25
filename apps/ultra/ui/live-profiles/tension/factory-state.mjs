import {encodeAasGroup} from '../aas-encoding.mjs';
import {tensionDescriptors, tensionProfile, validateTensionState} from './profile.mjs';

// Static model registration, property vector and constructor for this Live build.
// Ordinary notes only. The saved MPE range is distinct from the dummy source.
export const tensionOrdinaryNoteSeed = Object.freeze({
  field: 'DummyPerNotePitchBendRange', index: 121, value: 48,
  hostSha256: '5f0afddc288b352e92672de2df9175eaf81c9898fb5bd5faef6a09f155c45d26',
  registration: '0x1440cc220', propertyVector: '0x1440c35e0', dummySetup: '0x1440cb139',
  indexer: '0x14414d270', boolInverter: '0x14747af60',
});

const groups = [
  {index: 0, model: 'Polyphony', kind: 5, extraIndex: 7, max: 9},
  {index: 1, model: 'PitchBendRange', kind: 6, multiply: Math.fround(1 / 12), offset: 0, max: 12},
  {index: 3, model: 'Octave', kind: 6, multiply: 1, offset: 3, min: -3, max: 3},
  {index: 4, model: 'Transpose', kind: 6, multiply: 1, offset: 12, min: -12, max: 12},
  {index: 6, model: 'KeyboardUnison', secondary: 'KeyboardUnisonToggle', kind: 2, max: 1},
  {index: 22, model: 'PortamentoProportional', kind: 4},
  {index: 86, model: 'LFOSync', secondary: 'LFOSyncToggle', kind: 2, max: 23},
  {index: 91, model: 'FilterType', kind: 3, max: 9},
  {index: 114, model: 'BodyType', secondary: 'BodyToggle', kind: 2, max: 3},
];

const signed = {
  26: 'GeoExcitatorKbdModulation',
  28: 'GeoExcitatorVelModulation',
  32: 'GeoDamperKbdModulation',
  34: 'GeoDamperVelModulation',
  39: 'ExcitatorParameterXKbdMod',
  41: 'ExcitatorParameterXVelMod',
  44: 'ExcitatorStiffnessKbdMod',
  46: 'ExcitatorStiffnessVelMod',
  49: 'ExcitatorVelocityKbdMod',
  51: 'ExcitatorVelocityVelMod',
  58: 'DamperMassKbdMod',
  61: 'DamperStiffnessKbdMod',
  64: 'DamperVelocityKbdMod',
  69: 'StringDampingKbdMod',
  72: 'StringDecayKbdMod',
  79: 'TerminationFingerForceKbdMod',
  81: 'TerminationFingerForceVelMod',
  94: 'FilterCutoffFrequencyKbdMod',
  96: 'FilterCutoffFrequencyLFOMod',
  98: 'FilterCutoffFrequencyEnvMod',
  101: 'FilterQFactorKbdMod',
  103: 'FilterQFactorLFOMod',
  105: 'FilterQFactorEnvMod',
};

const direct = {
  5: 'KeyboardFineTune',
  8: 'KeyboardPriority',
  9: 'KeyboardDetune',
  10: 'KeyboardUnisonDelay',
  11: 'KeyboardStretch',
  12: 'KeyboardError',
  13: 'VibratoToggle',
  14: 'VibratoSpeed',
  15: 'VibratoFadeIn',
  16: 'VibratoAmount',
  17: 'VibratoError',
  18: 'VibratoDelay',
  19: 'VibratoModWheel',
  20: 'PortamentoToggle',
  21: 'PortamentoTime',
  23: 'PortamentoLegato',
  24: 'GeoExcitatorPosition',
  25: 'GeoExcitatorAbsolute',
  30: 'GeoDamperPosition',
  31: 'GeoDamperAbsolute',
  36: 'ExcitatorToggle',
  37: 'ExcitatorType',
  38: 'ExcitatorParameterX',
  43: 'ExcitatorStiffness',
  48: 'ExcitatorVelocity',
  53: 'ExcitatorDamping',
  54: 'PickupToggle',
  55: 'PickupPosition',
  56: 'DamperToggle',
  57: 'DamperMass',
  60: 'DamperStiffness',
  63: 'DamperVelocity',
  66: 'DamperDamping',
  67: 'DamperGated',
  68: 'StringDamping',
  71: 'StringDecay',
  74: 'StringDecayRatio',
  75: 'StringInharmonicity',
  76: 'TerminationToggle',
  77: 'TerminationFingerStiffness',
  78: 'TerminationFingerForce',
  83: 'TerminationFretStiffness',
  84: 'LFOToggle',
  85: 'LFOWaveShape',
  87: 'LFODelay',
  88: 'LFOSpeed',
  89: 'LFOFadeIn',
  90: 'FilterToggle',
  93: 'FilterCutoffFrequency',
  100: 'FilterQFactor',
  107: 'FilterEnvelopeToggle',
  108: 'FilterEnvelopeAttack',
  109: 'FilterEnvelopeDecay',
  110: 'FilterEnvelopeSustain',
  111: 'FilterEnvelopeRelease',
  112: 'FilterEnvelopeAttackMod',
  113: 'FilterEnvelopeAmpMod',
  115: 'BodySize',
  116: 'BodyDecay',
  117: 'BodyHighCut',
  118: 'BodyLowCut',
  119: 'BodyLevel',
  120: 'BodyMix',
  122: 'ChannelPressureTarget1',
  123: 'ChannelPressureRange1',
  124: 'ChannelPressureTarget2',
  125: 'ChannelPressureRange2',
  126: 'SlideTarget1',
  127: 'SlideRange1',
  128: 'SlideTarget2',
  129: 'SlideRange2',
};
const switches = new Set([
  'On', 'KeyboardUnisonToggle', 'VibratoToggle', 'PortamentoToggle',
  'PortamentoProportional', 'PortamentoLegato', 'GeoExcitatorAbsolute', 'GeoDamperAbsolute',
  'ExcitatorToggle', 'PickupToggle', 'DamperToggle', 'DamperGated',
  'TerminationToggle', 'LFOToggle', 'FilterToggle', 'FilterEnvelopeToggle',
  'BodyToggle',
]);

for (const [key, model] of Object.entries(signed)) {
  groups.push({index: Number(key), model, kind: 1, min: -1, max: 1});
}
for (const [key, model] of Object.entries(direct)) {
  const index = Number(key);
  const descriptor = tensionDescriptors[index];
  const amount = index >= 123 && index % 2 === 1;
  groups.push({index, model, kind: 0, min: amount ? -1 : descriptor.min, max: amount ? 1 : descriptor.max});
}
export const tensionGroups = Object.freeze(groups.map(row => Object.freeze(row)));
export const tensionModelFields = Object.freeze(['On', 'PerNotePitchBendRange',
  ...groups.flatMap(({model, secondary}) => secondary ? [model, secondary] : [model])]);
const known = new Set(tensionModelFields);

export function readTensionModelElement(root) {
  const [device] = root.children;
  if (root.tagName !== 'Ableton' || root.children.length !== 1 || device.tagName !== tensionProfile.model)
    throw Error('Expected one StringStudio model.');
  const values = new Map();
  for (const node of device.children) {
    const manual = node.getElementsByTagName('Manual');
    if (!manual.length) continue;
    const name = node.tagName;
    if (manual.length !== 1 || !Array.from(node.children).includes(manual[0]) || values.has(name))
      throw Error(`Duplicate or nested Manual value for ${name}.`);
    const raw = manual[0].getAttribute('Value');
    if (switches.has(name)) {
      if (raw !== 'true' && raw !== 'false') throw Error(`Invalid switch ${name}.`);
      values.set(name, raw === 'true');
    } else {
      if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(raw)) throw Error(`Invalid number for ${name}.`);
      values.set(name, Number(raw));
    }
  }
  return {values, unknown: [...values.keys()].filter(key => !known.has(key))};
}

export function buildTensionOrdinaryNoteState(model) {
  if (!(model instanceof Map) || model.get('On') !== true || model.size !== known.size)
    throw Error('Tension requires one complete, active StringStudio model.');
  function read(name, min, max, integer) {
    const value = model.get(name);
    if (switches.has(name) ? typeof value === 'boolean'
        : Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)))
      return Math.fround(Number(value));
    throw Error(`Missing or invalid Tension field ${name}.`);
  }
  read('PerNotePitchBendRange', 0, 48, true);
  const values = new Array(tensionDescriptors.length);
  values[2] = 0; // Reserved and never transmitted.
  values[tensionOrdinaryNoteSeed.index] = tensionOrdinaryNoteSeed.value;
  for (const row of groups) {
    const integer = row.kind > 1 || tensionDescriptors[row.index].kind === 3;
    const input = read(row.model, row.min ?? 0, row.max, integer);
    const toggle = row.secondary && read(row.secondary, 0, 1, true);
    for (const {index, value} of encodeAasGroup(row, input, toggle)) {
      if (Object.hasOwn(values, index)) throw Error(`Duplicate Tension destination ${index}.`);
      values[index] = value;
    }
  }
  const {version, profile, dllSha256, guiSha256, graphicsSha256} = tensionProfile;
  return validateTensionState({version, profile, dllSha256, guiSha256, graphicsSha256, values});
}
