import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {tensionDescriptors,tensionProfile,tensionNativeWrites,validateTensionDescriptors,validateTensionState} from './profile.mjs';

function source(){
  const {version,profile,dllSha256,guiSha256,graphicsSha256}=tensionProfile;
  const values=tensionDescriptors.map(row=>row.min);
  return {version,profile,dllSha256,guiSha256,graphicsSha256,values};
}

test('Tension validates 130 native identities and distinguishes the one nonwritable slot',()=>{
  const catalog=tensionDescriptors.map(row=>({...row}));
  assert.equal(tensionDescriptors.length,130);
  assert.deepEqual(catalog.filter(row=>!row.initialized).map(row=>row.index),[2]);
  assert.equal(validateTensionDescriptors(catalog),tensionDescriptors);
  for(const field of ['index','initialized','module','property','kind','min','max']){
    const changed=catalog.map(row=>({...row}));
    changed[27][field]++;
    assert.throws(()=>validateTensionDescriptors(changed),/descriptor identity at slot 27/,field);
  }
  assert.throws(()=>validateTensionDescriptors(catalog.slice(0,129)),/130 native descriptors/);
  const writes=tensionNativeWrites(source());
  assert.equal(writes.length,129);
  assert.ok(writes.every(({index,value})=>index!==2&&value===tensionDescriptors[index].min));
});

test('Tension preserves exact profile identity and checks raw values before float32 narrowing',()=>{
  const input=source(),validated=validateTensionState(input);
  assert.deepEqual(validated,input);
  assert.notEqual(validated.values,input.values);
  assert.throws(()=>validateTensionState({...input,profile:'live12-analog-v1'}),/profile/);
  assert.throws(()=>validateTensionState({...input,dllSha256:'0'.repeat(64)}),/dllSha256/);
  assert.throws(()=>validateTensionState({...input,values:input.values.slice(1)}),/130 native values/);
  const {index,min,max}=tensionDescriptors.find(row=>row.initialized&&row.kind===3&&row.min<row.max);
  for(const [slot,value] of [[2,1],[index,min+.5],[index,Infinity],[index,max+1e-8]]){
    const part=source();part.values[slot]=value;
    assert.throws(()=>validateTensionState(part),new RegExp('slot '+slot+'\\b'));
  }
  delete input.values[20];
  assert.throws(()=>validateTensionState(input),/slot 20/);
});

const evidence=process.env.TENSION_EVIDENCE_DIR;
test('the installed DSP fixture matches the profile and tracks 60 and 67 through release',{skip:!evidence},async()=>{
  const read=async file=>JSON.parse(await readFile(join(evidence,file),'utf8'));
  const [rows,values,released,held]=await Promise.all([
    read('current-descriptors.json'),read('explicit-probe-state.json'),read('current-runtime.json'),read('held-control.json'),
  ]);
  assert.equal(validateTensionDescriptors(rows.map(({minimum,maximum,...rest})=>({...rest,min:minimum,max:maximum}))),tensionDescriptors);
  assert.equal(tensionNativeWrites({...source(),values}).length,129);
  assert.deepEqual(released.map(row=>row.note),[60,67]);
  assert.deepEqual(held.map(row=>row.note),[60,67]);
  for(const [index,observed] of released.entries()){
    assert.ok(Math.abs(observed.localHz-observed.expectedHz)<3);
    assert.ok(observed.relativeLocalPeak>.015);
    assert.ok(observed.heldPeak>1e-4&&observed.rightPeak>1e-4);
    assert.equal(observed.idlePeak,0);
    assert.ok(observed.settledPeak<1e-9&&held[index].settledPeak>1e-7);
  }
});
