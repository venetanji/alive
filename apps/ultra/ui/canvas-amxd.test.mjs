import assert from 'node:assert/strict';
import test from 'node:test';
import {readPatchFile, analyzeMaxPatch, importMaxPatcher} from './canvas-max-import.mjs';

const word = (value, big = true) => {
  const buffer = Buffer.alloc(4);
  if (big) buffer.writeUInt32BE(value); else buffer.writeUInt32LE(value);
  return buffer;
};
const join = (...parts) => Buffer.concat(parts.map(p => Buffer.from(p)));
const chunk = (tag, data) => join(tag, word(data.length, false), data);
const entry = (tag, data) => join(tag, word(data.length + 8), data);
const file = data => new File([data], 'Example.AMXD');
const wrap = data => file(join(chunk('ampf','iiii'),chunk('meta',word(0)),chunk('ptch',data)));
const source = JSON.stringify({patcher:{boxes:[
  {box:{id:'obj-1',maxclass:'newobj',text:'cycle~ 220',patching_rect:[10,10,90,20]}},
  {box:{id:'obj-2',maxclass:'newobj',text:'unsupported~',patching_rect:[10,50,90,20]}},
],lines:[]}});
const json = join(source,[0]);
const collective = (offset = 16, size = json.length) => join('mx@c',word(16),word(0),word(16+json.length),
  json,entry('dlst',entry('dire',join(entry('type','JSON'),entry('of32',word(offset)),entry('sz32',word(size))))));

test('standalone and collective Max devices use the same explicit partial import path', async () => {
  for (const data of [json, collective()]) {
    const text = await readPatchFile(wrap(data));
    assert.equal(text, source);
    const root = analyzeMaxPatch(text).patchers[0];
    assert.equal(root.requiresPartial, true);
    assert.equal(importMaxPatcher(text).patch, null);
    assert.equal(importMaxPatcher(text,{allowPartial:true}).patch.nodes[0].type, 'cycle');
  }
});
test('device input rejects protected, truncated, unrelated and out-of-bounds payloads', async () => {
  await assert.rejects(readPatchFile(file(join(chunk('ampf','aaaa'),'ciph'))), /Protected/);
  for (const data of [collective(0), collective(16,0xffffffff), collective().subarray(0,-1),
    join('{"nodes":[]}'), join('{"patcher":[]}'), join('mx@c',word(16),word(0),word(0xffffffff))]) {
    await assert.rejects(readPatchFile(wrap(data)), /malformed/);
  }
});
