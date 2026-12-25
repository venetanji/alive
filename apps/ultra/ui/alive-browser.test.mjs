import test from 'node:test';
import assert from 'node:assert/strict';
import {browserEntries,filterEntries} from './alive-browser.mjs';

const document={format:'alive-session-v4',tracks:[{id:'track-1',name:'Pulse',chain:{kind:'midi',instrument:{instanceId:'inst-1',path:'/devices/synth.ultra'}},effects:[{instanceId:'fx-1',path:'/devices/gain.ultra'}]}],sources:[{id:'source-1',trackId:'track-1',kind:'midi',name:'Opening Chords',lengthBeats:8}]};
const instances={'inst-1':{manifest:{name:'Subtractive Instrument'}},'fx-1':{manifest:{name:'Stereo Utility'}}};
test('browser indexes real device references and current project sources without changing them',()=>{
  const before=structuredClone(document),entries=browserEntries([],document,instances);
  assert.deepEqual(entries.map(e=>e.kind),['instrument','audioEffect','source']);
  assert.equal(entries[0].path,'/devices/synth.ultra');assert.equal(entries[2].sourceId,'source-1');
  assert.deepEqual(document,before);
});
test('catalog identities survive project aliases and pathless candidates remain distinct',()=>{
  const catalog=[{id:'bundled:synth',provider:'bundled',kind:'instrument',name:'Synth',path:'/devices/synth.ultra'},
    {id:'live:analog',kind:'instrument',name:'Analog',path:null,reason:'Needs a saved device'},
    {id:'live:analog-preset',kind:'instrument',name:'Analog preset',path:null},
    {id:'live:chord',kind:'midiEffect',name:'Chord',path:null}];
  const entries=browserEntries(catalog,document,instances);
  assert.deepEqual(entries.slice(0,4).map(e=>e.id),['bundled:synth','live:analog','live:analog-preset','live:chord']);
  assert.equal(entries.filter(e=>e.path==='/devices/synth.ultra').length,1);
  assert.equal(filterEntries(entries,'Analog','instrument')[0].path,null);
  assert.equal(filterEntries(entries,'chord','midiEffect')[0].kind,'midiEffect');
  assert.equal(filterEntries(entries,'saved device')[0].id,'live:analog');
});
test('bundled and loaded copies share one result and search is case insensitive',()=>{
  const bundled=[{id:'subtractive',name:'Subtractive Instrument',kind:'instrument',path:'/devices/synth.ultra'}];
  const entries=browserEntries(bundled,document,instances);
  assert.equal(entries.filter(e=>e.path==='/devices/synth.ultra').length,1);
  assert.deepEqual(filterEntries(entries,'CHORD','source').map(e=>e.name),['Opening Chords']);
  assert.deepEqual(filterEntries(entries,'stereo','instrument'),[]);
  assert.deepEqual(filterEntries(entries,'no-matching-result','all'),[]);
});
test('project devices use the native resolved path rather than the saved relative reference',()=>{
  const project=structuredClone(document);project.tracks[0].chain.instrument.path='../../devices/synth.ultra';
  const views={...instances,'inst-1':{...instances['inst-1'],path:'/resolved/devices/synth.ultra'}};
  const entries=browserEntries([{kind:'instrument',name:'Subtractive',path:'/resolved/devices/synth.ultra'}],project,views);
  assert.equal(entries.filter(e=>e.kind==='instrument').length,1);
  assert.equal(entries.find(e=>e.kind==='instrument').path,'/resolved/devices/synth.ultra');
  assert.equal(project.tracks[0].chain.instrument.path,'../../devices/synth.ultra');
});

test('a preset is searchable by instrument, category and name with its own stable identity',()=>{
  const analog={id:'user:analog',name:'Analog',kind:'instrument',path:'/devices/Analog.ultra',presets:[
    {name:'Pulse',category:'Bass'},{name:'Pulse',category:'Keys'}
  ]};
  const rows=browserEntries([analog],null);
  assert.equal(new Set(rows.map(r=>r.id)).size,3);
  assert.equal(rows[1].parentId,analog.id);
  assert.deepEqual(filterEntries(rows,'analog keys pulse','instrument').map(r=>r.preset),[['Keys','Pulse']]);
});

test('applying an installed preset preserves the five instance fields omitted by Live',async()=>{
  const {applyPresetState}=await import('./alive-analog-presets.mjs');
  const state={profile:'live12-analog-v1',values:Array(203).fill(0)},preset={values:Array(203).fill(1)};
  const result=applyPresetState(state,preset);
  assert.deepEqual(result.values.flatMap((v,i)=>v?[]:[i]),[87,99,170,182,194]);
  assert.equal(state.values[0],0);assert.equal(result.profile,state.profile);
});

test('browser search accepts a missing hyphen and keeps exact preset names',()=>{
  const keys={kind:'instrument',name:'E-Piano MKI Dirty',description:'Electric / Piano & Keys'};
  const entries=[keys,{...keys,name:'E-Piano Clean'}];
  for(const query of ['epiano mki dirty','E-Piano DIRTY','e piano dirty','epiano keys mki'])
    assert.deepEqual(filterEntries(entries,query),[keys]);
  assert.deepEqual(filterEntries(entries,'-'),entries);
  assert.equal(keys.name,'E-Piano MKI Dirty');
});
