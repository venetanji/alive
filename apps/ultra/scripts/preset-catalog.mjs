import {randomUUID} from 'node:crypto';
import {lstat,mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';

// Match session/analog_presets.rs before replacing a working catalog.
export function encodeCatalog(catalog){
  const {presets}=catalog;
  if(!presets.length||presets.length>2048)throw Error('Expected 1 to 2048 instrument presets.');
  for(const {name,category} of presets){
    if([name,category].some(s=>!s.trim()||Buffer.byteLength(s)>512))
      throw Error('Preset names and categories must contain 1 to 512 bytes.');
  }
  const data=JSON.stringify(catalog)+'\n';
  if(Buffer.byteLength(data)>8*1024*1024)throw Error('Instrument preset catalog exceeds 8 MiB.');
  return data;
}

export async function writePrivate(path,contents){
  const folder=dirname(path),partial=join(folder,`.preset-${randomUUID()}.tmp`);
  await mkdir(folder,{recursive:true,mode:0o700});
  try{
    const meta=await lstat(path);
    if(!meta.isFile())throw Error('Expected a regular output file.');
    if(meta.size===Buffer.byteLength(contents)&&await readFile(path,'utf8')===contents)return;
  }catch(error){if(error.code!=='ENOENT')throw error;}
  try{
    await writeFile(partial,contents,{mode:0o600,flag:'wx'});
    await rename(partial,path);
  }finally{await rm(partial,{force:true});}
}
