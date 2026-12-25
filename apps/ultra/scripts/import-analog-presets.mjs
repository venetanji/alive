import {encodeCatalog,writePrivate} from './preset-catalog.mjs';
import {execFile} from 'node:child_process';
import {readFile,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs,promisify} from 'node:util';
import {readAnalogPresetElement} from '../ui/analog-default-preset.mjs';
import {makeDevice} from './import-instrument-presets.mjs';
import {analogDescriptors,analogIdentity} from '../ui/live-profiles/analog/facts.mjs';
import {analogCurrentMappings,applyAnalogCurrentParameters,planAnalogCurrentParameters} from '../ui/live-profiles/analog/parameter-mapping.mjs';
import {validateAnalogState} from '../ui/live-profiles/analog/state.mjs';

const run=promisify(execFile);
const inventoryScript=fileURLToPath(new URL('./analog-preset-inventory.py',import.meta.url));
const runtimeOnly=new Set(['SignalChain1.Envelope[0].ToggleDummy','SignalChain1.Envelope[1].ToggleDummy',
  'SignalChain2.Envelope[0].ToggleDummy','SignalChain2.Envelope[1].ToggleDummy','DummyPerNotePitchBendRange']);
const required=analogCurrentMappings.flatMap(row=>row.secondary?[row.model,row.secondary]:[row.model]).filter(key=>!runtimeOnly.has(key));
const permittedUnmapped=new Set(['On','PerNotePitchBendRange']);

function element([tagName,attributes,children]){
  return {tagName,children:children.map(element),getAttribute:name=>attributes[name]??null};
}

function importPreset(record,seed,factory){
  const [,attributes]=record.tree;
  if(attributes.MajorVersion!=='5')throw Error('Unsupported Ableton XML major version.');
  const {values}=readAnalogPresetElement(element(record.tree));
  for(const key of required)if(!values.has(key))throw Error(`Missing Manual value for ${key}.`);
  const catalog={parameters:analogDescriptors};
  const plan=seed ? applyAnalogCurrentParameters(seed,values,catalog) : planAnalogCurrentParameters(values,catalog);
  if(!seed){
    // The saved model lacks five runtime values. Reproduce the Alive test
    // instrument's explicit ordinary-note choices, never infer Live defaults.
    const extra=new Map([[87,1],[99,1],[170,1],[182,1],[194,12.1]]);
    if(plan.untouchedNativeSlots.length!==extra.size||plan.untouchedNativeSlots.some(i=>!extra.has(i)))
      throw Error('Unexpected Analog runtime slots.');
    const native=analogDescriptors.map(({index})=>extra.get(index));
    for(const {index,value} of plan.updates)native[index]=value;
    const {version,profile,dllSha256,guiSha256,graphicsSha256}=analogIdentity;
    plan.state=validateAnalogState({version,profile,dllSha256,guiSha256,graphicsSha256,values:native});
  }
  for(const key of plan.unknownValues.keys())if(!permittedUnmapped.has(key))throw Error(`Unsupported Manual field ${key}.`);
  return factory?{name:'Factory Default',category:'Defaults',values:plan.state.values}:
    {name:record.name,category:record.category,values:plan.state.values};
}

async function main(){
  const home=homedir(),documents=join(home,'Documents','Ableton');
  const local=join(process.env.XDG_DATA_HOME||join(home,'.local','share'),'alive');
  const resources=process.env.ULTRA_LIVE_RESOURCES||join(home,'.wine-ableton','drive_c','ProgramData','Ableton','Live 12 Suite','Resources');
  const {values:args}=parseArgs({options:{core:{type:'string'},pack:{type:'string',multiple:true},user:{type:'string',multiple:true},
    seed:{type:'string'},device:{type:'string'},output:{type:'string',default:join(local,'presets','analog.json')},help:{type:'boolean'}}});
  if(args.help){
    console.log('node apps/ultra/scripts/import-analog-presets.mjs [--core DIR] [--pack DIR ...] [--user DIR ...] [--seed FILE.ultra | --device NEW.ultra] [--output FILE.json]');
    return;
  }
  const core=args.core||join(resources,'Core Library'),factory=await realpath(join(core,'Defaults','Instruments','Analog.adv'));
  const roots=['Core',core,
    ...(args.pack??[join(documents,'Factory Packs'),join(resources,'Factory Packs')]).flatMap(path=>['Packs',path]),
    ...(args.user??[join(documents,'User Library'),join(home,'Music','Ableton','User Library')]).flatMap(path=>['User',path])];
  const output=resolve(args.output);
  if(!output.endsWith('.json'))throw Error('Analog preset catalog output must end in .json.');
  let seed;
  if(args.device!==undefined){
    if(args.seed!==undefined||!args.device.endsWith('.ultra'))throw Error('Use --device NEW.ultra without --seed.');
  }else{
    const patch=JSON.parse(await readFile(args.seed??join(local,'devices','Analog.ultra'),'utf8'));
    const devices=patch.nodes?.filter(node=>node.type==='live_device'&&node.params?.device==='Analog')??[];
    if(devices.length!==1)throw Error('The seed must contain exactly one Analog source with explicit state.');
    seed=validateAnalogState(devices[0].params.state);
  }
  const {stdout}=await run('python3',[inventoryScript,...roots],{maxBuffer:32*1024*1024});
  const report={output,records:0,roots:[],omitted:[]},presets=[],names=new Set([JSON.stringify(['Defaults','Factory Default'])]);
  let factoryPreset;
  for(const line of stdout.trim().split('\n')){
    const record=JSON.parse(line);
    if(record.inventory){report.roots.push(record.inventory);continue;}
    if(record.reason){report.omitted.push({path:record.path,reason:record.reason});continue;}
    const isFactory=record.path===factory;
    try{
      const preset=importPreset(record,seed,isFactory);
      if(isFactory){factoryPreset=preset;continue;}
      const key=JSON.stringify([preset.category,preset.name]);
      if(names.has(key)){report.omitted.push({path:record.path,reason:'Duplicate preset name and category.'});continue;}
      names.add(key);presets.push(preset);
    }catch(error){
      if(isFactory)throw Error(`Cannot import the installed Factory Default. ${error.message}`);
      report.omitted.push({path:record.path,reason:error.message});
    }
  }
  if(!factoryPreset)throw Error('The installed Factory Default was not found in the standalone preset inventory.');
  presets.sort((a,b)=>a.category.localeCompare(b.category,'en')||a.name.localeCompare(b.name,'en'));
  presets.unshift(factoryPreset);
  const catalog=encodeCatalog({version:1,profile:analogIdentity.profile,presets});
  if(args.device){
    const patch=makeDevice(factoryPreset.values,analogIdentity,'org.alive.analog-test');
    await writePrivate(resolve(args.device),JSON.stringify(patch,null,2)+'\n');
    report.runtimeSeed='Alive ordinary-note test instrument';
  }
  await writePrivate(output,catalog);
  report.records=presets.length;
  console.log(JSON.stringify(report,null,2));
}

main().catch(error=>{console.error(error.message);process.exitCode=1;});
