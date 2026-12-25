import {tensionDescriptors, tensionProfile, validateTensionState} from './profile.mjs';

export const tensionAliveInitName = 'Alive Init';

// Authored tuning of the descriptor midpoint probe for a short velocity-sensitive pluck.
const pluck = {
  5: .22, 7: 0, 12: 0, 13: 0, 20: 0,
  24: .25, 26: 0, 28: 0, 30: .25, 32: 0, 34: 0,
  37: 1, 39: 0, 41: 0, 44: 0, 46: 0, 49: 0, 51: .42, 52: 0,
  54: 0, 56: 0, 68: .2, 69: 0, 71: .38, 72: 0, 75: 0, 76: 0,
  84: 0, 90: 0, 91: 2, 107: 0, 114: 0, 115: 0, 119: .36,
};

export function tensionAliveInit() {
  const {version, profile, dllSha256, guiSha256, graphicsSha256} = tensionProfile;
  const values = tensionDescriptors.map(({index, initialized, kind, min, max}) => {
    if (!initialized) return 0;
    const midpoint = (min + max) / 2;
    return pluck[index] ?? (kind === 3 ? Math.round(midpoint) : midpoint);
  });
  return validateTensionState({version, profile, dllSha256, guiSha256, graphicsSha256, values});
}
