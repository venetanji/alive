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
});
