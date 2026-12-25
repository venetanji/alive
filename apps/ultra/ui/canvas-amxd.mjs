// Read the main JSON member only. No unpacking of files, scripts or dependencies.
// Container lengths are little endian. The mx@c directory uses big endian sizes.
export function amxdSource(bytes) {
  const view = new DataView(bytes);
  const require = condition => {
    if (!condition) throw Error('Unsupported or malformed Max device container.');
  };
  function tag(i) {
    require(i >= 0 && i + 4 <= view.byteLength);
    return String.fromCharCode(...new Uint8Array(bytes, i, 4));
  }
  function size(i, little = false) {
    require(i >= 0 && i + 4 <= view.byteLength);
    return view.getUint32(i, little);
  }
  require(tag(0) === 'ampf' && size(4, true) === 4);
  require(['aaaa','iiii','mmmm','nagg','natt'].includes(tag(8)));
  let start = 12;
  if (tag(start) === 'meta') start += 8 + size(start + 4, true);
  if (tag(start) === 'ciph') throw Error('Protected Max devices cannot be imported.');
  require(tag(start) === 'ptch' && size(start + 4, true) === view.byteLength - start - 8);
  start += 8;
  let end = view.byteLength;
  if (tag(start) === 'mx@c') {
    require(size(start + 4) === 16 && size(start + 8) === 0);
    const directory = start + size(start + 12);
    require(directory > start + 16 && tag(directory) === 'dlst');
    const limit = directory + size(directory + 4);
    require(limit <= end && tag(directory + 8) === 'dire');
    const entryEnd = directory + 8 + size(directory + 12);
    require(entryEnd <= limit);
    const fields = new Map();
    for (let i = directory + 16; i < entryEnd;) {
      const key = tag(i), length = size(i + 4);
      require(length >= 8 && i + length <= entryEnd && !fields.has(key) && fields.size < 32);
      fields.set(key, new Uint8Array(bytes, i + 8, length - 8));
      i += length;
    }
    for (const key of ['type','of32','sz32']) require(fields.get(key)?.length === 4);
    require(tag(fields.get('type').byteOffset) === 'JSON' && size(fields.get('of32').byteOffset) === 16);
    start += 16;
    end = start + size(fields.get('sz32').byteOffset);
    require(end <= directory);
  }
  require(end > start && view.getUint8(start) === 123);
  if (view.getUint8(end - 1) === 0) end--;
  const text = new TextDecoder('utf-8', {fatal:true}).decode(new Uint8Array(bytes, start, end - start));
  let patch;
  try { patch = JSON.parse(text); } catch { throw Error('Invalid Max device JSON.'); }
  require(patch?.patcher && typeof patch.patcher === 'object' && !Array.isArray(patch.patcher));
  return text;
}
