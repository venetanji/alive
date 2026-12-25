import {analogParameterDisplay} from '../../analog-parameter-display.mjs';
import {analogDescriptors} from './facts.mjs';
import {analogCurrentMappings,encodeAnalogCurrentParameter} from './parameter-mapping.mjs';
import {patchAnalogState} from './state.mjs';

const rawKey=index=>`native:${index}`;
export const analogKeyTracking=['SignalChain1.OscillatorModulation1','SignalChain2.OscillatorModulation1'];
const rows=new Map(analogCurrentMappings.flatMap(row=>(row.secondary?[row.model,row.secondary]:[row.model]).map(key=>[key,row])));
const rawOwners=new Map(analogCurrentMappings.flatMap(row=>row.indices.map(index=>[index,row])));
const shortNames=new Map([
  ['KeyboardUnison','Unison voices'],['KeyboardUnisonToggle','Unison'],['DummyPerNotePitchBendRange','Per-note pitch bend'],
  ['LFOSync','LFO sync division'],['LFOSyncToggle','LFO tempo sync'],['LFOGateReset','LFO retrigger'],
  ['OscillatorOct','Oscillator octave'],['OscillatorSemi','Oscillator semitone'],['FilterCutoffFrequency','Filter frequency'],
  ['OscillatorModulation1','Oscillator key tracking'],
]);
const layoutNames={OscillatorWaveShape:'Oscillator % Waveform',FilterType:'Filter % Type',
  FilterCutoffFrequency:'Filter % Frequency',AmplifierLevel:'Amplifier % Level',
  OscillatorModulation1:'Oscillator % Key Tracking'};
// Observed chooser orders, paired with the current host's compound mappings.
const compoundChoices={
  FilterType:['LP12','LP24','BP6','BP12','N2P','N4P','HP12','HP24','F6','F12'],
  LFOSync:['4d','4','4t','2d','2','2t','1d','1','1t','1/2d','1/2','1/2t',
    '1/4d','1/4','1/4t','1/8d','1/8','1/8t','1/16d','1/16','1/16t','1/32d','1/32','1/32t'],
};
function words(value){
  return value.replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2').replace(/([a-z])([A-Z0-9])/g,'$1 $2').replace(/Kbd\b/g,'keyboard');
}
function naming(key){
  const parts=key.split('.'),name=parts.at(-1),chain=/^SignalChain([12])$/.exec(parts[0]);
  const group=chain?`Chain ${chain[1]}`:/^Noise/.test(name)?'Noise':/^(?:Mpe|ChannelPressure|DummyPerNote)/.test(name)?'MPE':'Global';
  const section=parts[1]?.match(/^Envelope\[(\d+)\]$/);
  const detail=section?`${Number(section[1])+1===1?'Filter':'Amplifier'} envelope `:'';
  const accessibleName=chain&&layoutNames[name]?.replace('%',chain[1]);
  return {group,label:detail+(shortNames.get(name)??words(name)),accessibleName};
}
function options(min,max){
  return Array.from({length:max-min+1},(_,i)=>({value:i+min,label:String(i+min)}));
}
const parameters=[...rows].map(([key,row])=>{
  const secondary=key===row.secondary, type=secondary?'bool':row.source.type;
  const min=secondary?0:row.min,max=secondary?1:row.max;
  const display=type==='bool'?{format:value=>value?'On':'Off'}:analogParameterDisplay(key)??{
    format:value=>Number.isFinite(value)?String(Number(value.toPrecision(7))):'',
    parse:value=>String(value).trim()?Number(value):NaN,
  };
  const labels=compoundChoices[key.split('.').at(-1)];
  const choices=display.options??(labels?labels.map((label,value)=>({label,value})):
    ['enum','gated'].includes(type)?options(min,max):undefined);
  const range=display.unit?`${display.format(min)} to ${display.format(max)}`:`${min} to ${max}`;
  return {key,...naming(key),min,max,step:type==='real'?'any':1,type,
    range,hint:analogKeyTracking.includes(key)?'100% (raw 0.5) follows MIDI pitch':undefined,
    display:labels?{format:value=>labels[value]??''}:display,options:choices,
    allowUnknown:!!choices,unknownLabel:type==='gated'?'Off':'Native value'};
});
const parameterByKey=new Map(parameters.map(item=>[item.key,item]));
const native=analogDescriptors.map(descriptor=>{
  const {index,min,max,kind,module,property}=descriptor, row=rawOwners.get(index),name=naming(row.model);
  const suffix=row.kind===1?(index===row.index?'magnitude':'sign'):row.kind===3?(index===row.index?'type':'slope'):
    row.kind===5?(index===row.index?'voice count':'enable'):'';
  return {...name,key:rawKey(index),label:[name.label,suffix,'raw value'].filter(Boolean).join(' '),
    hint:analogKeyTracking.includes(row.model)?`Slot ${index} / 0.5 follows MIDI pitch`:`Slot ${index} (${module}:${property})`,
    min,max,step:kind===3?1:'any',type:'number',index};
});
const nativeByKey=new Map(native.map(item=>[item.key,item]));

export function attachAliveAnalogControls(bindings,mayEdit){
  const {resolveBinding,snapshot,observe,disconnect}=bindings;
  let current=snapshot();
  const initial=current.values;
  function resolve(item){
    const row=rows.get(item.key);
    return {...item,bindingId:item.key,verified:true,handlesExpressions:true,contextualHelp:true,displayValue:true,getState(){
      const value=row?current.values[item.key]:current.expected.state.values[item.index];
      const known=value!==undefined;
      const needsSelection=item.key===row?.secondary&&!value&&!Object.hasOwn(current.values,row.model);
      const enabled=mayEdit()&&!current.disconnected&&current.nativeStatus==='observed'&&(known||item.allowUnknown)&&!needsSelection;
      return {value,known,initial:row?initial[item.key]:value,enabled,unavailableReason:enabled?undefined:
        needsSelection?'Choose a value in Parameters to turn this on.':!known?'Use Native values to edit this saved value.':
          'Analog is unavailable for editing.'};
    }};
  }
  return {...bindings,get disconnected(){return current.disconnected;},observe(next){const accepted=observe(next);current=snapshot();return accepted;},
    disconnect(){disconnect();current=snapshot();},snapshot(){
    const values={...current.values};
    for(const item of parameters)if(!Object.hasOwn(values,item.key))values[item.key]=undefined;
    for(const item of native)values[item.key]=current.expected.state.values[item.index];
    return {...current,expected:structuredClone(current.expected),values};
  },resolveBinding(...args){
    const binding=resolveBinding(...args),item=parameterByKey.get(binding?.bindingId);
    return item?resolve(item):binding;
  },parameters(page){return (page==='native'?native:parameters).map(resolve);}};
}

export function applyAliveAnalogEdit(state,baseline,values){
  const groups=new Set(),updates=[];
  for(const [key,value] of Object.entries(values)){
    const raw=nativeByKey.get(key),row=rows.get(key);
    if(raw)updates.push({index:raw.index,value});
    else if(row){
      const item=parameterByKey.get(key);
      if(item.type==='bool'?![true,false,0,1].includes(value):!Number.isFinite(value))throw Error(`Invalid Analog value for ${item.label}.`);
      groups.add(row);
    }
    else throw Error('Unknown Analog parameter.');
  }
  for(const row of groups){
    const explicit=Object.hasOwn(values,row.model);
    const selection=explicit?values[row.model]:baseline[row.model];
    let toggle;
    if(row.secondary){
      const active=Object.hasOwn(values,row.secondary)?Boolean(values[row.secondary]):explicit||Boolean(baseline[row.secondary]);
      if(active&&selection===undefined)throw Error('Choose a value to turn this Analog parameter on.');
      toggle=row.source.toggleType==='bool'?active:Number(active);
    }
    const model=row.source.type==='bool'?selection===true||selection===1:selection;
    updates.push(...encodeAnalogCurrentParameter(row.model,model??row.min,toggle));
  }
  if(!updates.length)return state;
  const validated=patchAnalogState(state,updates),nextValues=state.values.slice();
  for(const {index} of updates)nextValues[index]=validated.values[index];
  return {...state,values:nextValues};
}
