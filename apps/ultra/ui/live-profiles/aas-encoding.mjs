// Native property vector operations shared by the pinned AAS instruments.
// Profile readers must validate model domains and the complete output state.
export function encodeAasGroup(row, input, toggle) {
  const {index} = row;
  return row.kind === 1 ? [{index, value: Math.abs(input)}, {index: index + 1, value: input < 0 ? 1 : 0}]
    : row.kind === 2 ? [{index, value: toggle ? input + 1 : 0}]
    : row.kind === 3 ? [{index, value: input >> 1}, {index: index + 1, value: input & 1}]
    : row.kind === 4 ? [{index, value: 1 - input}]
    : row.kind === 5 ? [{index, value: Math.max(input - 1, 0)}, {index: row.extraIndex, value: input > .5 ? 1 : 0}]
    : [{index, value: row.kind === 6 ? Math.fround(input * row.multiply + row.offset) : input}];
}
