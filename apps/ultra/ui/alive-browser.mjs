const categories=[['all','All'],['instrument','Instruments'],['drumRack','Drum Racks'],['audioEffect','Audio Effects'],['midiEffect','MIDI Effects'],['source','Project Clips']];

export function deviceAdmissionReason(entry){
  if(entry?.qualification!=='qualified'||entry.availability!=='ready')return entry?.reason||'This device is not available for loading.';
  if(typeof entry.path!=='string'||!entry.path.trim())return entry.reason||'Save a qualified device before loading it.';
  if(!['instrument','audioEffect'].includes(entry.kind))return entry.reason||'MIDI device hosting is not available.';
  return '';
}

export function browserEntries(bundled=[],document,instances={}){
  const entries=[],paths=new Set();
  function device(entry){if(!entry.path||paths.has(entry.path))return;paths.add(entry.path);entries.push({...entry,id:`device:${entry.path}`,provider:'project',qualification:'qualified',availability:'ready',reason:null,profile:null,dependencies:[]});}
  for(const entry of bundled){
    entries.push(entry);if(entry.path)paths.add(entry.path);
    for(const {category,name} of entry.presets??[]){
      entries.push({id:JSON.stringify([entry.id,category,name]),parentId:entry.id,presetProfile:entry.presetProfile,preset:[category,name],
        name,kind:entry.kind,path:entry.path,description:`${entry.name} / ${category}`,
        qualification:entry.qualification,availability:entry.availability,reason:entry.reason});
    }
  }
  for(const track of document?.tracks??[]){
    const instrument=track.chain.kind==='midi'?track.chain.instrument:null;
    for(const [reference,kind]of [[instrument,'instrument'],...(track.effects??[]).map(effect=>[effect,'audioEffect'])]){
      if(!reference)continue;const manifest=instances[reference.instanceId]?.manifest;
      device({kind,path:instances[reference.instanceId]?.path??reference.path,name:manifest?.name??reference.id??'Saved device',description:`In project / ${track.name}`});
    }
  }
  for(const source of document?.sources??[]){
    const track=document.tracks.find(track=>track.id===source.trackId);
    entries.push({id:`source:${source.id}`,kind:'source',sourceId:source.id,trackId:source.trackId,name:source.name,description:`${track.name} / ${source.kind==='audio'?'Audio':`${source.lengthBeats} beats`}`});
  }
  return entries;
}

export function filterEntries(entries,query='',category='all'){
  const words=String(query).trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(entry=>(category==='all'||entry.kind===category||category==='drumRack'&&entry.presetProfile==='drum-rack-v1')&&words.every(word=>`${entry.name} ${entry.description??''} ${entry.reason??''}`.toLocaleLowerCase().includes(word)));
}

export function mountBrowser({doc,root,onLoad,onSource,onCatalog,onNavigate=()=>{},onDeviceDrag=()=>{},onDragEnd=()=>{}}){
  const make=(tag,className,text)=>{const element=doc.createElement(tag);if(className)element.className=className;if(text!==undefined)element.textContent=text;return element;};
  const search=make('input','browser-search');search.type='search';search.placeholder='Search library';search.setAttribute('aria-label','Search browser');
  const toolbar=make('div','browser-toolbar'),refresh=make('button','browser-refresh');refresh.type='button';refresh.setAttribute('aria-label','Refresh Library');refresh.title='Refresh Library';
  const refreshIcon=doc.createElementNS('http://www.w3.org/2000/svg','svg'),refreshPath=doc.createElementNS('http://www.w3.org/2000/svg','path');
  refreshIcon.setAttribute('viewBox','0 0 18 18');refreshIcon.setAttribute('aria-hidden','true');refreshPath.setAttribute('d','M14 7A5 5 0 1 0 14 11M14 3V7H10');refreshIcon.append(refreshPath);refresh.append(refreshIcon,make('span','','Refresh Library'));
  const body=make('div','browser-body'),nav=make('nav','browser-categories'),results=make('div','browser-results'),heading=make('div','browser-results-heading','Name'),list=make('div','browser-list'),empty=make('p','browser-empty'),footer=make('div','browser-selection'),description=make('p','browser-description'),activate=make('button','browser-load','Load'),status=make('p','browser-status');
  function actionIcon(control,path){const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg'),shape=doc.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 18 18');svg.setAttribute('aria-hidden','true');shape.setAttribute('d',path);svg.append(shape);control.replaceChildren(svg);}
  nav.setAttribute('aria-label','Browser categories');list.setAttribute('role','tree');list.setAttribute('aria-label','Browser results');list.tabIndex=0;
  status.setAttribute('role','status');description.textContent='Select a device or clip';
  const filters=make('div','browser-filters'),preview=make('div','browser-preview'),previewButton=make('button','','Preview');
  actionIcon(previewButton,'M5 3l9 6-9 6z');
  for(const label of ['Sounds','Character','Devices']){const filter=make('button','browser-filter',label);filter.disabled=true;filter.title='Unavailable: the catalog does not expose tags or filter groups.';filters.append(filter);}
  previewButton.disabled=true;previewButton.setAttribute('aria-label','Browser audio preview unavailable');previewButton.title='Unavailable: Browser audio preview has no provider or native contract.';preview.append(previewButton,make('span','','Audio preview unavailable'));
  toolbar.append(search,refresh);results.append(filters,heading,list,empty);body.append(nav,results);footer.append(description,activate);results.append(footer,preview);root.append(toolbar,body,status);
  let category='all',selected=null,entries=[],state={},bundled=[],catalogState='idle',catalogError='',catalogNotices=[],requestOwner=0,key='',resultsKey='',disposed=false;const expanded=new Set();
  const categoryButtons=[];
  nav.append(make('div','browser-group-label','Library'));
  for(const [id,label]of categories){
    const button=make('button','browser-category'),glyph=make('span',`browser-glyph ${id}`);glyph.setAttribute('aria-hidden','true');button.append(glyph,make('span','',label));button.setAttribute('aria-label',`Browse ${label}`);button.addEventListener('click',()=>{category=id;paint();if(id!=='source')ensureCatalog();});nav.append(button);categoryButtons.push([id,button]);
  }
  function visibleEntries(){
    const searching=!!search.value.trim();
    return filterEntries(entries,search.value,category).filter(entry=>!entry.parentId||searching||expanded.has(entry.parentId));
  }
  function selectedEntry(){return entries.find(entry=>entry.id===selected);}
  async function ensureCatalog(refreshIndex=false){
    if(disposed||!onCatalog||(!refreshIndex&&catalogState!=='idle'))return;
    const owner=++requestOwner,previous=bundled,received=new Map();let cursor=null,revision=null;
    catalogState='loading';catalogError='';catalogNotices=[];paint();
    try{
      do{
        const page=await onCatalog({refresh:refreshIndex&&cursor===null,cursor});
        if(disposed||owner!==requestOwner)return;
        if(!page||!Array.isArray(page.entries)||typeof page.revision!=='string'||!Array.isArray(page.notices))throw Error('Invalid library response');
        if(revision!==null&&page.revision!==revision)throw Error('The library changed while loading. Refresh Library to retry.');
        revision=page.revision;
        for(const entry of page.entries)received.set(entry.id,entry);
        catalogNotices=[...new Set([...catalogNotices,...page.notices])];
        const next=page.nextCursor;
        if(next&&(next.revision!==revision||!Number.isInteger(next.offset)||next.offset<=(cursor?.offset??0)))throw Error('Invalid library continuation');
        cursor=next;
        // Retain old rows during a refresh so selection survives until its page arrives.
        bundled=cursor?[...new Map([...previous,...received.values()].map(entry=>[entry.id,entry])).values()]:[...received.values()];
        if(!cursor)catalogState='ready';key='';update(state);
      }while(cursor);
    }catch(error){if(disposed||owner!==requestOwner)return;catalogState='failed';catalogError=`Library unavailable: ${String(error)}. Refresh Library to retry.`;paint();}
  }
  function choose(id){selected=id;paint();}
  function expand(id,open){if(open)expanded.add(id);else expanded.delete(id);paint();}
  function move(keyName){
    const visible=visibleEntries();if(!visible.length)return;
    const index=visible.findIndex(entry=>entry.id===selected),next=keyName==='Home'?0:keyName==='End'?visible.length-1:Math.max(0,Math.min(visible.length-1,index+(keyName==='ArrowUp'?-1:1)));
    choose(visible[next].id);list.querySelector?.('[aria-selected="true"]')?.scrollIntoView?.({block:'nearest'});
  }
  async function load(){
    const entry=selectedEntry();if(disposed||!entry||activate.disabled||(entry.kind!=='source'&&deviceAdmissionReason(entry)))return;
    try{await (entry.kind==='source'?onSource(entry):onLoad(entry));}
    catch(error){status.textContent=String(error);status.classList.add('error');}
  }
  function paint(){
    const visible=visibleEntries();
    if(selected&&!entries.some(entry=>entry.id===selected))selected=null;
    const selectedVisible=visible.some(entry=>entry.id===selected);
    for(const [id,button]of categoryButtons)button.setAttribute('aria-pressed',String(category===id));
    const nextResultsKey=JSON.stringify([visible,visible.filter(entry=>expanded.has(entry.id)).map(entry=>entry.id)]);
    if(nextResultsKey!==resultsKey){
      resultsKey=nextResultsKey;const scrollTop=list.scrollTop;list.replaceChildren();
      for(const entry of visible){
      const row=make('button','browser-result'),disclosure=make('span','browser-disclosure'),glyph=make('span',`browser-glyph ${entry.kind}`),name=make('span','browser-result-name',entry.name),device=entry.kind!=='source'&&!entry.parentId,open=device&&expanded.has(entry.id),childId=`browser-preset-${entries.indexOf(entry)}`;
      row.id=`browser-entry-${entries.indexOf(entry)}`;row.type='button';row.tabIndex=-1;row.setAttribute('role','treeitem');row.setAttribute('aria-level',entry.parentId?'2':'1');row.setAttribute('data-entry',entry.id);row.setAttribute('aria-label',entry.name);row.title=[entry.name,entry.description,entry.reason].filter(Boolean).join(' / ');
      disclosure.setAttribute('aria-hidden','true');if(device){row.setAttribute('aria-expanded',String(open));if(open&&!entry.presets?.length)row.setAttribute('aria-describedby',childId);}else disclosure.classList.add('leaf');
      if(entry.kind!=='source'){const blocked=deviceAdmissionReason(entry);row.draggable=!blocked;row.classList.toggle('unavailable',!!blocked);row.addEventListener('dragstart',event=>{if(disposed||deviceAdmissionReason(entry)){event.preventDefault();return;}choose(entry.id);onDeviceDrag(entry,event);});row.addEventListener('dragend',onDragEnd);}
      glyph.setAttribute('aria-hidden','true');row.append(disclosure,glyph,name);row.addEventListener('click',event=>{choose(entry.id);if(device&&event.target===disclosure)expand(entry.id,!expanded.has(entry.id));list.focus();});row.addEventListener('dblclick',event=>{if(event.target===disclosure)return;choose(entry.id);load();});list.append(row);
      if(open&&!entry.presets?.length){const child=make('div','browser-preset-unavailable','Presets unavailable');child.id=childId;child.setAttribute('role','treeitem');child.setAttribute('aria-label','Preset browsing unavailable');child.setAttribute('aria-level','2');child.setAttribute('aria-disabled','true');child.title='The Browser catalog does not expose preset names or an apply-preset operation.';list.append(child);}
      }
      list.scrollTop=scrollTop;
    }
    for(const row of list.children)if(row.getAttribute('data-entry'))row.setAttribute('aria-selected',String(row.getAttribute('data-entry')===selected));
    const chosen=selectedVisible?selectedEntry():null,canApply=chosen?.preset&&!!state.presetTarget&&chosen.presetProfile===state.presetTarget,blocked=chosen&&chosen.kind!=='source'?(deviceAdmissionReason(chosen)||(canApply?state.presetBlocked:chosen.kind==='instrument'?state.instrumentBlocked:state.effectBlocked)):'';
    const active=[...list.children].find(row=>row.getAttribute('data-entry')===selected&&selectedVisible);
    if(active)list.setAttribute('aria-activedescendant',active.id);else list.removeAttribute('aria-activedescendant');
    empty.hidden=visible.length>0;empty.textContent=search.value.trim()?'No results. Try another search.':category==='source'?'No clips in this project.':'No devices found.';
    description.textContent=chosen?[chosen.description??'Saved Ultra device',chosen.reason].filter(Boolean).join(' / '):'Drag an instrument or effect onto a track';activate.disabled=!chosen||!!blocked;activate.setAttribute('aria-label',chosen?.kind==='source'?'Open Clip':canApply?'Apply Preset':chosen?.kind==='instrument'?(state.instrumentNeedsTrack?'Add Track':'Load Instrument'):'Add Effect');actionIcon(activate,'M3 9h12 M9 3v12');activate.title=blocked??activate.getAttribute('aria-label');
    list.setAttribute('aria-busy',String(catalogState==='loading'));
    status.textContent=[blocked,catalogError,catalogState==='loading'?'Loading library...':`${visible.length} ${visible.length===1?'item':'items'}`,...catalogNotices].filter(Boolean).join(' / ');status.classList.toggle('error',!!catalogError);
  }
  function update(next){state=next;const nextEntries=browserEntries(bundled,next.document,next.instances);const nextKey=JSON.stringify([nextEntries,next.instrumentBlocked,next.effectBlocked,next.instrumentNeedsTrack,next.presetTarget,next.presetBlocked]);if(nextKey===key)return;key=nextKey;entries=nextEntries;paint();}
  search.addEventListener('input',()=>{paint();ensureCatalog();});
  search.addEventListener('keydown',event=>{if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();move(event.key);list.focus();}else if(event.key==='Escape'){event.preventDefault();search.value='';paint();}});
  list.addEventListener('keydown',event=>{if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();move(event.key);}else if(['ArrowLeft','ArrowRight'].includes(event.key)){const visible=visibleEntries(),entry=visible.find(item=>item.id===selected)??visible[0];if(entry?.parentId&&event.key==='ArrowLeft'){event.preventDefault();choose(entry.parentId);}
    else if(entry&&!entry.parentId&&entry.kind!=='source'){event.preventDefault();selected=entry.id;expand(entry.id,event.key==='ArrowRight');}}else if(event.key===' '){event.preventDefault();const visible=visibleEntries();if(!visible.some(entry=>entry.id===selected)&&visible.length)choose(visible[0].id);}else if(event.key==='Enter'){event.preventDefault();load();}});
  const preserve=event=>{if(!root.contains(doc.activeElement)&&!activate.contains(event.target))onNavigate();};
  root.addEventListener('pointerdown',preserve,true);
  refresh.addEventListener('click',()=>{ensureCatalog(true);});activate.addEventListener('click',load);paint();ensureCatalog();
  return{render:update,dispose(){disposed=true;requestOwner++;root.removeEventListener('pointerdown',preserve,true);}};
}
