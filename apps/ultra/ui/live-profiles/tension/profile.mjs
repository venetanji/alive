import {tensionDescriptors} from './descriptors.mjs';

export {tensionDescriptors};

export const tensionProfile=Object.freeze({
  device:'Tension',
  version:1,
  profile:'live12-tension-v1',
  model:'StringStudio',
  entrypoint:'Devices/StringStudio/Contents.xml',
  dllSha256:'3bff8e94f7296812d0507e71c97286d0e98bb5d114e30376ab6b6a0f6a905e2a',
  guiSha256:'75940fa314699a5fe0f37a6b0ee904bd7cc2ee87fc42acce2c8cea61df55563f',
  graphicsSha256:'ec6ed560b42b1497fd976beff38d86424aa0c2ef59e4995e3d10ba9b68535c9d',
});

const identities=['version','profile','dllSha256','guiSha256','graphicsSha256'];
const fail=message=>{throw Error(`Tension: ${message}.`);};

export function validateTensionDescriptors(parameters){
  if(!Array.isArray(parameters)||parameters.length!==tensionDescriptors.length)fail('expected all 130 native descriptors');
  for(const expected of tensionDescriptors){
    const row=parameters[expected.index];
    if(!Object.hasOwn(parameters,expected.index)||!row||Object.entries(expected).some(([key,value])=>!Object.hasOwn(row,key)||row[key]!==value))
      fail(`descriptor identity at slot ${expected.index} changed`);
  }
  return tensionDescriptors;
}

export function validateTensionState(state){
  if(!state||typeof state!=='object'||Array.isArray(state)||Reflect.ownKeys(state).length!==identities.length+1||!Object.hasOwn(state,'values'))
    fail('expected complete versioned source state');
  for(const field of identities){
    if(!Object.hasOwn(state,field)||state[field]!==tensionProfile[field])fail(`unsupported ${field} identity`);
  }
  if(!Array.isArray(state.values)||state.values.length!==tensionDescriptors.length)fail('expected all 130 native values');
  const values=tensionDescriptors.map(({index,initialized,kind,min,max})=>{
    const value=state.values[index];
    if(!Object.hasOwn(state.values,index)||!Number.isFinite(value)||value<min||value>max||
      (kind===3&&!Number.isInteger(value))||(!initialized&&value!==0))fail(`invalid native value at slot ${index}`);
    return Math.fround(value);
  });
  return {...state,values};
}

export function tensionNativeWrites(state){
  const {values}=validateTensionState(state);
  return tensionDescriptors.filter(row=>row.initialized).map(({index})=>({index,value:values[index]}));
}
