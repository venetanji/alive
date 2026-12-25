#!/usr/bin/env node
// Alpha-only local import. The production qualification registry is separate.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {link, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm} from 'node:fs/promises';
import {homedir} from 'node:os';
import {isAbsolute, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {analogIdentity} from './ui/live-profiles/analog/facts.mjs';
import {electricIdentity} from './ui/live-profiles/electric/facts.mjs';
import {tensionProfile} from './ui/live-profiles/tension/profile.mjs';
import {writePrivate} from './scripts/preset-catalog.mjs';

const scripts = fileURLToPath(new URL('./scripts/', import.meta.url));
const instruments = [analogIdentity, electricIdentity, tensionProfile];
const usage = `node apps/ultra/import-live.mjs "/path/to/Live 12 Suite" [options]
  By default, check the installation without importing or executing Live.
  --apply              Import matching instruments and sampled Drum Racks
  --kit "505 Core Kit"  Select one kit by filename without .adg (repeatable)
  --drums-only         Skip native instruments and their identity checks
  --instruments-only   Skip the sample conversion step
  --refresh-presets    Allow replacing changed generated preset catalogs
Set XDG_DATA_HOME to an absolute directory for a separate test library.`;

async function checkFile(path, expected) {
  if (!(await lstat(path)).isFile()) throw Error('Expected regular file: ' + path);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw Error('Unsupported installed file: ' + path);
}

function run(command, args, env) {
  return execFileSync(command, args, {env, encoding:'utf8', maxBuffer:32 * 1024 * 1024,
    stdio:['ignore','pipe','inherit']});
}

async function importInstruments(root, env, refresh) {
  const devices = join(root, 'devices'), presets = join(root, 'presets');
  for (const path of [devices,presets]) await mkdir(path,{recursive:true,mode:0o700});
  const stage = await mkdtemp(join(root, '.import-'));
  try {
    const changes = [];
    for (const {device} of instruments) {
      const id = device.toLowerCase(), source = join(stage,device+'.ultra');
      const output = join(stage,id+'.json');
      const stdout = run(process.execPath,[join(scripts,'import-'+id+'-presets.mjs'),
        '--device',source,'--output',output],env);
      const catalog = await readFile(output,'utf8');
      const count = JSON.parse(catalog).presets.length;
      const omitted = id === 'analog' ? JSON.parse(stdout).omitted.length :
        JSON.parse(await readFile(output+'.receipt.json','utf8')).omitted.length;
      const target = join(presets,id+'.json');
      if (!refresh) {
        try {
          if (await readFile(target,'utf8') !== catalog)
            throw Error('Changed catalog: '+target+'. Review it before using --refresh-presets.');
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      changes.push({device,source,target,catalog,count,omitted});
    }
    // Existing patches can be referenced by path and hash in saved sessions.
    for (const {device,source,target,catalog,count,omitted} of changes) {
      const path = join(devices,device+'.ultra');
      let action = 'created';
      try { await link(source,path); }
      catch (error) {
        if (error.code !== 'EEXIST' || !(await lstat(path)).isFile()) throw error;
        action = 'kept existing';
      }
      await writePrivate(target,catalog);
      console.log(`${device}: ${action} device, ${count} choices, ${omitted} omitted.`);
    }
  } finally { await rm(stage,{recursive:true,force:true}); }
}

async function main() {
  const flag = {type:'boolean'};
  const {values:args,positionals} = parseArgs({allowPositionals:true,options:{
    help:flag,apply:flag,'drums-only':flag,'instruments-only':flag,'refresh-presets':flag,
    kit:{type:'string',multiple:true},
  }});
  if (args.help) return console.log(usage);
  if (positionals.length !== 1 || (args['instruments-only'] && (args['drums-only'] || args.kit)) ||
      (args['drums-only'] && args['refresh-presets'])) throw Error(usage);
  process.umask(0o077);
  const install = await realpath(positionals[0]);
  const resources = join(install,'Resources'), core = join(resources,'Core Library');
  const data = process.env.XDG_DATA_HOME || join(homedir(),'.local','share');
  if (!isAbsolute(data)) throw Error('XDG_DATA_HOME must be absolute.');
  const root = resolve(data,'alive');
  // Check existing ancestors before creating anything, including a redirected XDG root.
  let ancestor = root;
  while (true) {
    try { ancestor = await realpath(ancestor); break; }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      ancestor = resolve(ancestor,'..');
    }
  }
  if (ancestor === install || ancestor.startsWith(install+'/')) throw Error('Choose a data directory outside Live.');
  for (const dir of [root,join(root,'devices'),join(root,'presets'),join(root,'samples'),
    join(root,'devices','Drum Racks'),join(root,'samples','Drum Racks')]) {
    try { if (!(await lstat(dir)).isDirectory()) throw Error('Expected a local directory: '+dir); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const env = {...process.env, XDG_DATA_HOME:data, ULTRA_LIVE_RESOURCES:resources};
  run('python3',['-B','-c','import sys; sys.exit(sys.version_info < (3,10))'],env);
  if (!args['drums-only']) {
    await checkFile(join(resources,'GUI.alp'),analogIdentity.guiSha256);
    await checkFile(join(resources,'Graphics.alp'),analogIdentity.graphicsSha256);
    for (const {device,dllSha256} of instruments) {
      await checkFile(join(resources,'Devices','Pc',device+'_64.dll'),dllSha256);
      const preset = join(core,'Defaults','Instruments',device+'.adv');
      if (!(await lstat(preset)).isFile()) throw Error('Missing factory preset: '+preset);
      console.log(device+': matching native profile');
    }
  }
  if (!args['instruments-only']) {
    for (const path of ['Samples','Racks/Drum Racks'])
      if (!(await lstat(join(core,path))).isDirectory()) throw Error('Missing Core Library '+path);
    run('python3',['-B','-c','import numpy'],env);
    if (args.kit) {
      // Use the same recursive Core Library lookup as the Python importer.
      const files = await readdir(join(core,'Racks','Drum Racks'),{recursive:true,withFileTypes:true});
      const available = new Set(files.filter(f=>f.isFile()).map(f=>f.name));
      for (const name of args.kit) if (!available.has(name+'.adg')) throw Error('Unknown Drum Rack: '+name);
    }
    run('ffmpeg',['-version'],env);
    console.log('Drum Racks: '+(args.kit?.join(', ') || 'all Core Library kits'));
  }
  console.log('Destination: '+root);
  if (!args.apply) return console.log('Check only. Add --apply to import.');
  if (!args['drums-only']) await importInstruments(root,env,args['refresh-presets']);
  if (!args['instruments-only']) {
    const result = JSON.parse(run('python3',['-B',join(scripts,'import-drum-racks.py'),
      ...(args.kit??[]).flatMap(name=>['--name',name])],env));
    console.log('Drum Rack inventory:',result);
    const report = join(root,'presets','drum-racks-inventory.json');
    const {kits} = JSON.parse(await readFile(report,'utf8'));
    if (!result.importedPads || args.kit?.some(name=>!kits.some(k=>k.name===name && k.importedPads)))
      throw Error('No playable pads for a requested kit. See '+report);
  }
}

main().catch(error=>{ console.error(error.message); process.exitCode=1; });
