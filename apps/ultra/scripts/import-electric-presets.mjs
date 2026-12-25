import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs, promisify} from 'node:util';
import {readElectricModelElement} from '../ui/live-profiles/electric/default-model.mjs';
import {buildElectricOrdinaryNoteState, electricOrdinaryNoteSeed} from '../ui/live-profiles/electric/factory-state.mjs';
import {electricIdentity} from '../ui/live-profiles/electric/facts.mjs';

const run = promisify(execFile);
const inventoryScript = fileURLToPath(new URL('./electric-preset-inventory.py', import.meta.url));

function element([tagName, attributes, nodes]) {
  const children = nodes.map(element);
  return {
    tagName, children,
    getAttribute: name => attributes[name] ?? null,
    getElementsByTagName: name => children.flatMap(child => [
      ...(child.tagName === name ? [child] : []), ...child.getElementsByTagName(name),
    ]),
  };
}

function importPreset(record, factory) {
  const root = element(record.tree);
  if (root.getAttribute('MajorVersion') !== '5') throw Error('Unsupported Ableton XML major version.');
  const {values, unknown} = readElectricModelElement(root);
  if (unknown.length) throw Error(`Unsupported Manual fields: ${unknown.join(', ')}.`);
  const state = buildElectricOrdinaryNoteState(values);
  const name = factory ? 'Factory Default' : record.name;
  const category = factory ? 'Defaults' : record.category;
  return {
    preset: {name, category, values: state.values},
    source: {name, category, path: record.path, xmlSha256: record.xmlSha256,
      savedPerNotePitchBendRange: values.get('PerNotePitchBendRange')},
  };
}

async function writePrivate(path, contents) {
  const folder = dirname(path);
  const partial = join(folder, `.electric-${randomUUID()}.tmp`);
  await mkdir(folder, {recursive: true, mode: 0o700});
  try {
    await writeFile(partial, contents, {mode: 0o600, flag: 'wx'});
    await rename(partial, path);
  } finally {
    await rm(partial, {force: true});
  }
}

function makeDevice(values) {
  const {device, version, profile, dllSha256, guiSha256, graphicsSha256} = electricIdentity;
  return {
    version: 1,
    profile: 'ultra-canvas-v1',
    nodes: [
      {id: 1, type: 'live_device', x: 0, y: 0, params: {
        device, state: {version, profile, dllSha256, guiSha256, graphicsSha256, values},
      }},
      {id: 2, type: 'signal_dac', x: 100, y: 0, params: {channels: '1 2'}},
    ],
    edges: [0, 1].map(channel => ({from: 1, outlet: channel, to: 2, inlet: channel})),
    presentation: {version: 1, openOnLoad: false, size: {width: 640, height: 120}, items: []},
    device: {
      id: 'org.alive.electric', name: device, version: 2, kind: 'instrument',
      audio: {input: null, output: {channels: 2, layout: 'stereo'}},
      midi: {input: {kind: 'nativeInstrument', node: 1, inlet: 0, profile, profileVersion: version}, output: null},
      parameters: [], presets: [],
    },
  };
}

async function main() {
  const home = homedir();
  const documents = join(home, 'Documents', 'Ableton');
  const local = join(process.env.XDG_DATA_HOME || join(home, '.local', 'share'), 'alive');
  const resources = process.env.ULTRA_LIVE_RESOURCES
    || join(home, '.wine-ableton', 'drive_c', 'ProgramData', 'Ableton', 'Live 12 Suite', 'Resources');
  const {values: args} = parseArgs({options: {
    core: {type: 'string'}, pack: {type: 'string', multiple: true}, user: {type: 'string', multiple: true},
    output: {type: 'string', default: join(local, 'presets', 'electric.json')},
    report: {type: 'string'}, device: {type: 'string'}, help: {type: 'boolean'},
  }});
  if (args.help) {
    console.log('node apps/ultra/scripts/import-electric-presets.mjs [--core DIR] [--pack DIR ...] [--user DIR ...] [--output FILE.json] [--report FILE.json] [--device FILE.ultra]');
    return;
  }
  const core = args.core || join(resources, 'Core Library');
  const factory = await realpath(join(core, 'Defaults', 'Instruments', 'Electric.adv'));
  const roots = ['Core', core,
    ...(args.pack ?? [join(documents, 'Factory Packs'), join(resources, 'Factory Packs')]).flatMap(path => ['Packs', path]),
    ...(args.user ?? [join(documents, 'User Library'), join(home, 'Music', 'Ableton', 'User Library')]).flatMap(path => ['User', path]),
  ];
  const output = resolve(args.output);
  const receipt = resolve(args.report || `${output}.receipt.json`);
  if (!output.endsWith('.json') || !receipt.endsWith('.json') || output === receipt) {
    throw Error('Electric catalog and receipt require distinct .json output paths.');
  }
  const devicePath = args.device && resolve(args.device);
  if (devicePath && !devicePath.endsWith('.ultra')) throw Error('Electric device requires a .ultra output path.');
  const {stdout} = await run('python3', ['-B', inventoryScript, ...roots], {maxBuffer: 32 * 1024 * 1024});
  const report = {output, identity: electricIdentity, seed: electricOrdinaryNoteSeed, roots: [], omitted: []};
  const entries = [];
  const seen = new Set([JSON.stringify(['Defaults', 'Factory Default'])]);
  let factoryEntry;
  for (const line of stdout.trim().split('\n')) {
    const record = JSON.parse(line);
    if (record.inventory) {
      report.roots.push(record.inventory);
      continue;
    }
    const isFactory = record.path === factory;
    try {
      if (record.reason) throw Error(record.reason);
      const entry = importPreset(record, isFactory);
      if (isFactory) {
        factoryEntry = entry;
        continue;
      }
      const key = JSON.stringify([entry.preset.category, entry.preset.name]);
      if (seen.has(key)) throw Error('Duplicate preset name and category.');
      seen.add(key);
      entries.push(entry);
    } catch (error) {
      if (isFactory) throw Error(`Cannot import the installed Factory Default. ${error.message}`);
      report.omitted.push({path: record.path, reason: error.message});
    }
  }
  if (!factoryEntry) throw Error('The installed Factory Default was not found in the standalone preset inventory.');
  entries.sort((a, b) => a.preset.category.localeCompare(b.preset.category, 'en')
    || a.preset.name.localeCompare(b.preset.name, 'en'));
  entries.unshift(factoryEntry);
  const {version, profile} = electricIdentity;
  const catalog = JSON.stringify({version, profile, presets: entries.map(entry => entry.preset)}) + '\n';
  report.sources = entries.map(entry => entry.source);
  report.catalogSha256 = createHash('sha256').update(catalog).digest('hex');
  if (devicePath) {
    const patch = JSON.stringify(makeDevice(factoryEntry.preset.values), null, 2) + '\n';
    report.device = {path: devicePath, sha256: createHash('sha256').update(patch).digest('hex')};
    await writePrivate(devicePath, patch);
  }
  await writePrivate(receipt, JSON.stringify(report, null, 2) + '\n');
  await writePrivate(output, catalog);
  console.log(`Imported ${entries.length} Electric presets. Omitted ${report.omitted.length} files.`);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
