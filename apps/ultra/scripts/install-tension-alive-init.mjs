import {randomUUID} from 'node:crypto';
import {link, mkdir, rm, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {tensionAliveInit, tensionAliveInitName} from '../ui/live-profiles/tension/alive-init.mjs';
import {tensionProfile} from '../ui/live-profiles/tension/profile.mjs';

async function writePrivate(path, value) {
  const directory = dirname(path);
  await mkdir(directory, {recursive: true, mode: 0o700});
  const partial = join(directory, `.tension-${randomUUID()}.tmp`);
  // Bootstrap missing files only. A later factory import owns the full catalog.
  try {
    await writeFile(partial, JSON.stringify(value) + '\n', {mode: 0o600, flag: 'wx'});
    await link(partial, path);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  } finally {
    await rm(partial, {force: true});
  }
}

async function install() {
  const {values: options} = parseArgs({options: {data: {type: 'string'}}});
  const data = resolve(options.data || join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'alive'));
  const instrument = join(data, 'devices/Tension.ultra');
  const preset = join(data, 'presets/tension.json');
  const {device, profile, version: profileVersion} = tensionProfile;
  const state = tensionAliveInit();
  const patch = {
    version: 1, profile: 'ultra-canvas-v1',
    nodes: [
      {id: 1, type: 'live_device', x: 12, y: 16, params: {device, state}},
      {id: 2, type: 'signal_dac', x: 112, y: 90, params: {channels: '1 2'}},
    ],
    edges: [0, 1].map(channel => ({from: 1, to: 2, outlet: channel, inlet: channel})),
    presentation: {version: 1, openOnLoad: false, size: {width: 640, height: 120}, items: []},
    device: {
      id: 'org.alive.tension', version: 2, name: device, kind: 'instrument',
      audio: {input: null, output: {channels: 2, layout: 'stereo'}},
      midi: {input: {kind: 'nativeInstrument', node: 1, inlet: 0, profile, profileVersion}, output: null},
      parameters: [], presets: [],
    },
  };
  const catalog = {
    version: 1, profile,
    presets: [{name: tensionAliveInitName, category: 'Alive', values: state.values}],
  };
  await writePrivate(preset, catalog);
  await writePrivate(instrument, patch);
  console.log('Initialized missing Tension files. Existing files were preserved.');
}

install().catch(error => { console.error(error.message); process.exitCode = 1; });
