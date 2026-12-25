import {librarySearch} from './alive-library-search.mjs';

const analog='live12-analog-v1';
const instruments=new Map([[analog,'Analog'],['live12-electric-v1','Electric'],['live12-tension-v1','Tension']]);
// Live does not serialize the four envelope display toggles or the dummy pitch range.
const runtimeOnly=new Set([87,99,170,182,194]);

export function applyPresetState(state,preset){
  return {...state,values:preset.values.map((value,index)=>state.profile===analog&&runtimeOnly.has(index)?state.values[index]:value)};
}

export function nativeInput(manifest){
  const input=manifest?.noteInput;
  return input?.kind==='nativeInstrument'&&instruments.has(input.profile)&&input.profileVersion===1?input:null;
}

export function createAnalogLibrary(invoke,loadRows=profile=>invoke('alive_analog_presets',profile===analog?{}:{profile})){
  const libraries=new Map();
  function forProfile(profile){
    if(!instruments.has(profile))throw Error('Unknown instrument preset library.');
    if(!libraries.has(profile)){
      let request=null,presets=[];
      libraries.set(profile,{name:instruments.get(profile),profile,get presets(){return presets;},
        invalidate(){request=null;},
        load(){
          if(!request){
            const current=loadRows(profile).then(rows=>{
              if(request===current)presets=rows;return rows;
            }).catch(error=>{if(request===current)request=null;throw error;});
            request=current;
          }
          return request;
        }});
    }
    return libraries.get(profile);
  }
  async function page(options){
    const result=await invoke('alive_browser_catalog',{request:options});
    if(options.refresh)for(const lib of libraries.values())lib.invalidate();
    for(const profile of new Set(result.entries.map(e=>e.presetProfile).filter(p=>instruments.has(p)))){
      try{
        const rows=await forProfile(profile).load(),keys=rows.map(({name,category})=>({name,category}));
        for(const entry of result.entries)if(entry.presetProfile===profile)entry.presets=keys;
      }catch(error){result.notices=[...result.notices,String(error)];}
    }
    return result;
  }
  return {forProfile,page};
}

export function mountAnalogPresetPicker({doc,library,apply,onError}){
  const make=(tag,label)=>{
    const element=doc.createElement(tag);
    if(tag==='button')element.type='button';
    if(label)element.textContent=label;
    return element;
  };
  const element=make('div'),trigger=make('button'),dialog=make('dialog'),search=make('input');
  element.className='analog-preset-picker';
  dialog.className='analog-preset-dialog';
  trigger.setAttribute('aria-label',`${library.name} preset`);trigger.setAttribute('aria-haspopup','dialog');
  dialog.setAttribute('aria-label',`Choose ${library.name} preset`);
  search.type='search';search.placeholder='Find a preset';search.setAttribute('aria-label',`Find ${library.name} preset`);
  const results=make('div'),footer=make('div'),previous=make('button','Previous'),next=make('button','Next');
  const status=make('output'),close=make('button','Close');
  results.className='analog-preset-results';footer.className='analog-preset-footer';
  previous.setAttribute('aria-label','Previous presets');next.setAttribute('aria-label','Next presets');
  footer.append(previous,status,next,close);dialog.append(search,results,footer);element.append(trigger,dialog);
  let selected=-1,page=0,rows=[],lastValues=null,lastState,pending=false;
  const pageSize=6;
  function choose(preset){
    if(dialog.open)dialog.close();
    if(preset&&!pending)Promise.resolve(apply(preset)).catch(onError);
  }
  function paint(){
    const include=librarySearch(search.value);
    const matches=rows.filter(p=>include(p.name+' '+p.category));
    const pages=Math.ceil(matches.length/pageSize);
    page=Math.max(0,Math.min(page,pages-1));
    previous.disabled=page===0;next.disabled=page+1>=pages;
    status.textContent=pages?`${page+1} / ${pages}`:'No presets found';
    results.replaceChildren();
    for(const preset of matches.slice(page*pageSize,(page+1)*pageSize)){
      const button=make('button'),name=make('span',preset.name),category=make('small',preset.category);
      button.setAttribute('aria-label',`Use ${preset.name} (${preset.category})`);
      button.setAttribute('aria-pressed',String(preset===rows[selected]));
      button.append(name,category);button.addEventListener('click',()=>choose(preset));results.append(button);
    }
  }
  function update(state,blocked){
    lastState=state;pending=!!blocked;trigger.disabled=pending;
    const values=state?.values,sameLibrary=library.presets===rows;
    if(sameLibrary&&(values===lastValues||values&&values.length===lastValues?.length&&values.every((v,i)=>v===lastValues[i])))return;
    rows=library.presets;lastValues=values;
    selected=values?rows.findIndex(p=>p.values.length===values.length&&p.values.every((v,i)=>(library.profile===analog&&runtimeOnly.has(i))||Math.fround(v)===Math.fround(values[i]))):-1;
    element.hidden=!rows.length;trigger.textContent=rows[selected]?.name??'Custom sound';
    trigger.title=`${library.name} preset · ${trigger.textContent}`;
    if(dialog.open)paint();
  }
  element.hidden=true;
  trigger.addEventListener('click',()=>{
    search.value='';page=Math.max(0,Math.floor(selected/pageSize));paint();dialog.showModal();search.focus();
  });
  trigger.addEventListener('keydown',event=>{
    if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key)||!rows.length)return;
    event.preventDefault();event.stopPropagation();
    const index=event.key==='Home'?0:event.key==='End'?rows.length-1:Math.max(0,Math.min(rows.length-1,selected+(event.key==='ArrowDown'?1:-1)));
    selected=index;choose(rows[index]);
  });
  search.addEventListener('input',()=>{page=0;paint();});
  search.addEventListener('keydown',event=>{
    const first=results.firstElementChild;
    if(first&&['ArrowDown','Enter'].includes(event.key)){
      event.preventDefault();if(event.key==='Enter')first.click();else first.focus();
    }
  });
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  previous.addEventListener('click',()=>{page--;paint();});next.addEventListener('click',()=>{page++;paint();});
  close.addEventListener('click',()=>dialog.close());
  library.load().then(()=>update(lastState,pending),onError);
  return {element,update};
}
