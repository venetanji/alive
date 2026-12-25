import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {gzipSync} from 'node:zlib';
import {electricModelFields} from '../ui/live-profiles/electric/default-model.mjs';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./import-electric-presets.mjs', import.meta.url));

function preset(overrides = {}, remove = '') {
  const values = Object.fromEntries(electricModelFields.map(field => [field, 0]));
  Object.assign(values, {On: true}, overrides);
  delete values[remove];
  const manual = Object.entries(values).map(([field, value]) =>
    `<${field}><Manual Value="${value}"/></${field}>`).join('');
  return `<Ableton MajorVersion="5"><LoungeLizard>${manual}</LoungeLizard></Ableton>`;
}

test('imports complete Electric presets and records excluded states privately', async t => {
  const root = await mkdtemp(join(tmpdir(), 'alive-electric-import-'));
  t.after(() => rm(root, {force: true, recursive: true}));
  const core = join(root, 'Core');
  const defaults = join(core, 'Defaults', 'Instruments');
  const pack = join(root, 'Pack');
  const user = join(root, 'User');
  const output = join(root, 'electric.json');
  const report = join(root, 'receipt.json');
  const device = join(root, 'Electric.ultra');
  await Promise.all([mkdir(defaults, {recursive: true}), mkdir(pack), mkdir(user)]);
  const entries = [
    [defaults, 'Electric.adv', preset({Volume: .25})],
    [pack, 'Good.adv', preset({Volume: .75, PerNotePitchBendRange: 12})],
    [pack, 'Rack.adg', '<Ableton><Rack><LoungeLizard/></Rack></Ableton>'],
    [user, 'Alien.adv', preset({FutureField: 7})],
    [user, 'Bypassed.adv', preset({On: false})],
    [user, 'Missing.adv', preset({}, 'PerNotePitchBendRange')],
    [user, 'Bad XML.adv', '<Ableton><LoungeLizard>'],
  ];
  await Promise.all(entries.map(([folder, name, xml]) => writeFile(join(folder, name), gzipSync(xml))));
  await run(process.execPath, [script, '--core', core, '--pack', pack, '--user', user,
    '--output', output, '--report', report, '--device', device]);
  const catalog = JSON.parse(await readFile(output, 'utf8'));
  const receipt = JSON.parse(await readFile(report, 'utf8'));
  assert.equal(catalog.profile, 'live12-electric-v1');
  assert.deepEqual(catalog.presets.map(({name, category, values}) => [name, category, values.length, values[2], values[32]]), [
    ['Factory Default', 'Defaults', 33, .25, 48], ['Good', 'Packs', 33, .75, 48],
  ]);
  assert.deepEqual(receipt.sources.map(row => row.savedPerNotePitchBendRange), [0, 12]);
  assert.equal(receipt.roots[1].electricRacks, 1);
  assert.equal(receipt.omitted.length, 4);
  const patch = JSON.parse(await readFile(device, 'utf8'));
  assert.equal(patch.profile, 'ultra-canvas-v1');
  assert.equal(patch.device.id, 'org.alive.electric');
  assert.deepEqual(patch.device.midi.input, {kind: 'nativeInstrument', node: 1, inlet: 0,
    profile: catalog.profile, profileVersion: catalog.version});
  assert.equal(patch.nodes[0].type, 'live_device');
  assert.equal(patch.nodes[0].params.device, 'Electric');
  assert.deepEqual(patch.nodes[0].params.state.values, catalog.presets[0].values);
  assert.deepEqual(patch.edges, [0, 1].map(channel => ({from: 1, to: 2, outlet: channel, inlet: channel})));
  for (const path of [output, report, device]) assert.equal((await stat(path)).mode & 0o777, 0o600);

  const branch=value=>`<InstrumentBranchPreset><DevicePresets><AbletonDevicePreset><Device>${value.match(/<LoungeLizard>.*<\/LoungeLizard>/)[0]}</Device></AbletonDevicePreset></DevicePresets></InstrumentBranchPreset>`;
  const rack=`<Ableton MajorVersion="5"><GroupDevicePreset><BranchPresets>${branch(preset({Volume:.5}))}${branch(preset({Volume:.25}))}</BranchPresets></GroupDevicePreset></Ableton>`;
  await writeFile(join(pack,'Layered.adg'),gzipSync(rack));
  await run(process.execPath,[script,'--core',core,'--pack',pack,'--user',user,'--report',report,'--output',output]);
  const expanded=JSON.parse(await readFile(output,'utf8')).presets;
  assert.deepEqual(expanded.filter(row=>row.category==='Rack layers').map(row=>[row.name,row.values[2]]),
    [['Layered · 1',.5],['Layered · 2',.25]]);
  assert.deepEqual(expanded.filter(row=>row.category!=='Rack layers'),catalog.presets);
});
