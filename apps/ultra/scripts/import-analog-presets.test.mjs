import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir,mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {promisify} from 'node:util';
import {gzipSync} from 'node:zlib';
import {analogDescriptors,analogIdentity} from '../ui/live-profiles/analog/facts.mjs';
import {analogCurrentMappings} from '../ui/live-profiles/analog/parameter-mapping.mjs';

const run=promisify(execFile),script=new URL('./import-analog-presets.mjs',import.meta.url).pathname;
const runtimeOnly=new Set(['SignalChain1.Envelope[0].ToggleDummy','SignalChain1.Envelope[1].ToggleDummy',
  'SignalChain2.Envelope[0].ToggleDummy','SignalChain2.Envelope[1].ToggleDummy','DummyPerNotePitchBendRange']);
function preset(volume,{missing,major='5',minor='12.0_12402'}={}){
  const tree={};
  const add=(key,value)=>{
    const tags=key.replace(/Envelope\[(\d+)\]/g,'Envelope.$1').split(/\.(?![01]\.)/);
    const tag=tags.pop();
    const parent=tags.reduce((part,name)=>(part[name]??={}),tree);
    parent[tag]=value;
  };
  for(const row of analogCurrentMappings){
    if(!runtimeOnly.has(row.model)&&missing!==row.model)add(row.model,row.source.type==='bool'?false:row.min);
    if(row.secondary)add(row.secondary,row.source.toggleType==='bool'?false:0);
  }
  add('Volume',volume);add('On',true);add('PerNotePitchBendRange',1);
  const xml=tree=>Object.entries(tree).map(([tag,value])=>`<${tag}>${typeof value==='object'?xml(value):`<Manual Value="${value}" />`}</${tag}>`).join('');
  return `<Ableton MajorVersion="${major}" MinorVersion="${minor}"><UltraAnalog>${xml(tree)}</UltraAnalog></Ableton>`;
}

test('imports factory first, uses the explicit seed for unrepresented slots and inventories omitted racks',async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'alive-analog-import-'));
  t.after(()=>rm(root,{force:true,recursive:true}));
  const core=join(root,'Core'),dir=join(core,'Bass'),factory=join(core,'Defaults','Instruments'),pack=join(root,'Pack'),user=join(root,'User');
  await Promise.all([mkdir(dir,{recursive:true}),mkdir(factory,{recursive:true}),mkdir(pack),mkdir(user)]);
  const {device,...state}=analogIdentity;
  delete state.entrypoint;
  state.values=analogDescriptors.map(row=>row.min);state.values[194]=12.125;
  const seed=join(root,'seed.ultra'),out=join(root,'catalog.json');
  await Promise.all([
    writeFile(seed,JSON.stringify({nodes:[{type:'live_device',params:{device,state}}]})),
    writeFile(join(factory,'Analog.adv'),gzipSync(preset(.25))),
    writeFile(join(dir,'Playable.adv'),gzipSync(preset(.75))),
    writeFile(join(dir,'Missing field.adv'),gzipSync(preset(.75,{missing:'PitchBendRange'}))),
    writeFile(join(dir,'Layer.adg'),gzipSync('<Ableton><Rack><UltraAnalog /></Rack></Ableton>')),
    writeFile(join(pack,'Earlier.adv'),gzipSync(preset(.5,{minor:'9.0_10000'}))),
    writeFile(join(user,'Different schema.adv'),gzipSync(preset(.5,{major:'6'}))),
    writeFile(join(user,'Doctype.adv'),gzipSync(`<!DOCTYPE Ableton>${preset(.5)}`)),
  ]);
  const {stdout}=await run(process.execPath,[script,'--core',core,'--pack',pack,'--user',user,'--seed',seed,'--output',out]);
  const catalog=JSON.parse(await readFile(out,'utf8')),report=JSON.parse(stdout);
  assert.deepEqual(catalog.presets.map(({name,category,values})=>[name,category,values.length,values[2],values[194]]),[
    ['Factory Default','Defaults',203,.25,12.125],['Playable','Bass',203,.75,12.125],['Earlier','Packs',203,.5,12.125],
  ]);
  assert.equal((await stat(out)).mode&0o777,0o600);
  assert.equal(report.roots[0].analogRacks,1);
  assert.match(report.omitted[0].reason,/PitchBendRange/);
  assert.ok(report.omitted.some(({reason})=>/Unsupported Ableton XML major version/.test(reason)));
  assert.ok(report.omitted.some(({reason})=>/DTD/.test(reason)));

  const fresh=join(root,'Analog.ultra'),freshCatalog=join(root,'fresh.json');
  await run(process.execPath,[script,'--core',core,'--pack',pack,'--user',user,'--device',fresh,'--output',freshCatalog]);
  const devicePatch=JSON.parse(await readFile(fresh,'utf8'));
  const first=JSON.parse(await readFile(freshCatalog,'utf8')).presets[0];
  assert.equal(devicePatch.device.id,'org.alive.analog-test');
  assert.deepEqual(devicePatch.nodes[0].params.state.values,first.values);
  assert.deepEqual([87,99,170,182,194].map(i=>first.values[i]),[1,1,1,1,Math.fround(12.1)]);
  assert.equal(first.values[2],.25);

  const branch=value=>`<InstrumentBranchPreset><DevicePresets><AbletonDevicePreset><Device>${value.match(/<UltraAnalog>.*<\/UltraAnalog>/)[0]}</Device></AbletonDevicePreset></DevicePresets></InstrumentBranchPreset>`;
  const rack=`<Ableton MajorVersion="5"><GroupDevicePreset><BranchPresets>${branch(preset(.5))}${branch(preset(.25))}</BranchPresets></GroupDevicePreset></Ableton>`;
  await writeFile(join(pack,'Layered.adg'),gzipSync(rack));
  await run(process.execPath,[script,'--core',core,'--pack',pack,'--user',user,'--seed',seed,'--output',out]);
  const expanded=JSON.parse(await readFile(out,'utf8')).presets;
  assert.deepEqual(expanded.filter(row=>row.category==='Rack layers').map(row=>[row.name,row.values[2]]),
    [['Layered · 1',.5],['Layered · 2',.25]]);
  assert.deepEqual(expanded.filter(row=>row.category!=='Rack layers'),catalog.presets);
});

test('catalog bounds and no-op rescans preserve a working destination',async t=>{
  const {encodeCatalog,writePrivate}=await import('./preset-catalog.mjs');
  const root=await mkdtemp(join(tmpdir(),'alive-catalog-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'catalog.json'),row={name:'Preset',category:'Keys',values:[.2]};
  const data=encodeCatalog({presets:[row]});
  await writePrivate(path,data);
  const before=await stat(path);
  await writePrivate(path,data);
  assert.equal((await stat(path)).ino,before.ino);
  assert.throws(()=>encodeCatalog({presets:Array(2049).fill(row)}),/2048/);
  assert.throws(()=>encodeCatalog({presets:[{...row,name:'ü'.repeat(257)}]}),/512/);
  assert.equal(await readFile(path,'utf8'),data);
});
