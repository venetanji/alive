import {createMenu,createNumber,createToggle} from '../../live-controls.mjs';

export function createAnalogPanelPages(doc,layout,parameters,keyTracking){
  const make=(tag,cls,text)=>{const element=doc.createElement(tag);element.className=cls;if(text)element.textContent=text;return element;};
  const element=make('div','alive-analog-panel'),nav=make('div','alive-analog-nav'),content=make('div','alive-analog-content');
  const panels=new Map(),tabs=new Map();
  const tracking=make('button','alive-analog-tab alive-analog-tracking','Enable key tracking');
  tracking.type='button';
  tracking.title='Set both oscillators to 100% MIDI pitch tracking.';
  tracking.addEventListener('click',keyTracking.enable);
  let current='layout';
  function createPage(id){
    const element=make('div','alive-analog-parameters'),tools=make('div','alive-analog-tools');
    const search=make('input','alive-analog-search'),list=make('div','alive-analog-list'),empty=make('p','alive-analog-empty','No matching parameters.');
    const groupFilter=make('select','alive-analog-group');groupFilter.setAttribute('aria-label','Analog parameter group');
    const addGroup=name=>{const option=make('option','',name||'All groups');option.value=name;groupFilter.append(option);};
    addGroup('');
    const pager=make('div','alive-analog-pager'),previous=make('button','alive-analog-tab','Previous'),next=make('button','alive-analog-tab','Next'),pageStatus=make('output','alive-analog-page');
    previous.type=next.type='button';pageStatus.setAttribute('aria-live','polite');pager.append(previous,pageStatus,next);
    search.type='search';search.placeholder='Find a parameter';search.setAttribute('aria-label','Find an Analog parameter');
    const groups=new Map(),controls=[];
    let pageIndex=0;
    for(const binding of parameters(id)){
      if(!groups.has(binding.group)){
        const section=make('section','alive-analog-section'),heading=make('h3','',binding.group);
        addGroup(binding.group);section.append(heading);list.append(section);groups.set(binding.group,{section,heading,rows:[]});
      }
      const group=groups.get(binding.group),row=make('div','alive-analog-row'),name=make('span','alive-analog-label',binding.label);
      row.dataset.binding=JSON.stringify(['parameter',binding.bindingId]);
      const label=binding.group.startsWith('Chain')?`${binding.group} ${binding.label}`:binding.label;
      const change=value=>value===''?false:binding.onChange(binding.type==='bool'?value:Number(value));
      const options=binding.allowUnknown?[{value:'',label:binding.unknownLabel,disabled:true},...binding.options]:binding.options;
      const state=binding.getState();
      const control=binding.options?createMenu(doc,{label,options,value:state.value??'',onChange:change}):
        binding.type==='bool'?createToggle(doc,{label:'',checked:state.value,onChange:change}):
          createNumber(doc,{label,min:binding.min,max:binding.max,step:binding.step,value:state.value,display:binding.display,drag:true,
            onInput:binding.onInput,onChange:change,onCancel:binding.onCancel});
      const target=control.input??control.element;
      target.setAttribute('aria-label',label);
      row.append(name,control.element);
      const hint=binding.hint?(id==='native'?`${binding.hint} | ${binding.min} to ${binding.max}`:binding.hint):
        !binding.options&&binding.type!=='bool'?binding.range:'';
      if(hint)row.append(make('small','alive-analog-range',hint));
      group.section.append(row);group.rows.push({row,query:`${binding.group} ${binding.label} ${binding.key} ${binding.hint??''}`.toLowerCase()});
      controls.push({binding,control,target,row,hint});
    }
    function filter(){
      const terms=search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const pageSize=Math.max(1,Math.floor((list.clientHeight-20)/26));
      const pages=[];
      for(const [group,{section,rows}] of groups){
        const matches=(!groupFilter.value||groupFilter.value===group)?rows.filter(({query})=>terms.every(term=>query.includes(term))):[];
        for(let i=0;i<matches.length;i+=pageSize)pages.push({section,rows:matches.slice(i,i+pageSize)});
      }
      pageIndex=Math.max(0,Math.min(pageIndex,pages.length-1));
      const visible=pages[pageIndex],visibleRows=new Set(visible?.rows);
      for(const {section,rows} of groups.values()){
        section.hidden=section!==visible?.section;
        for(const entry of rows)entry.row.hidden=!visibleRows.has(entry);
      }
      previous.disabled=pageIndex===0;next.disabled=pageIndex+1>=pages.length;
      pageStatus.textContent=pages.length?`${pageIndex+1} / ${pages.length}`:'0 results';
      empty.hidden=!!visible;
    }
    const resetPage=()=>{pageIndex=0;filter();};
    search.addEventListener('input',resetPage);groupFilter.addEventListener('change',resetPage);
    previous.addEventListener('click',()=>{pageIndex--;filter();});next.addEventListener('click',()=>{pageIndex++;filter();});
    tools.append(search,groupFilter,pager);element.append(tools,list,empty);filter();
    return {element,fit:filter,refresh(){
      for(const {binding,control,target,row,hint} of controls){
        const {value,known,enabled,unavailableReason}=binding.getState();
        target.disabled=!enabled;row.title=unavailableReason??hint??'';
        if(binding.type==='bool')target.textContent=value?'On':'Off';
        if(known||binding.options)control.update(value??'');
        else if(!control.hasDraft?.()){target.value='';target.placeholder='Native value';}
      }
    },hasDraft:()=>controls.some(({control})=>control.hasDraft?.()),dispose(){
      search.removeEventListener('input',resetPage);groupFilter.removeEventListener('change',resetPage);
      for(const {control} of controls)control.dispose?.();
    }};
  }
  function fit(){
    if(!content.clientWidth||!content.clientHeight)return;
    if(current==='layout'){
      const scale=Math.min(1.2,(content.clientWidth-1)/layout.width,(content.clientHeight-1)/layout.height);
      if(scale>0)layout.element.style.zoom=String(scale);
    }else panels.get(current).fit();
  }
  function show(id){
    if(!panels.has(id)){const page=createPage(id);panels.set(id,page);content.append(page.element);}
    current=id;
    for(const [key,page] of panels)page.element.hidden=key!==id;
    if(layout.pageNavigation)layout.pageNavigation.hidden=id!=='layout';
    for(const [key,tab] of tabs)tab.setAttribute('aria-pressed',String(key===id));
    fit();panels.get(id).refresh();
  }
  panels.set('layout',layout);content.append(layout.element);
  for(const [key,label] of [['layout','Analog'],['model','Parameters'],['native','Native values']]){
    const button=make('button','alive-analog-tab',label);button.type='button';
    if(key==='layout')button.setAttribute('aria-label','Analog layout');
    const select=()=>show(key);button.addEventListener('click',select);tabs.set(key,button);nav.append(button);
  }
  nav.append(tracking);
  if(layout.pageNavigation)nav.append(layout.pageNavigation);
  element.append(nav);
  element.append(content);show(current);
  const observeSize=doc.defaultView?.ResizeObserver?new doc.defaultView.ResizeObserver(fit):null;
  observeSize?.observe(content);
  function refresh(){
    const state=keyTracking.read();
    tracking.hidden=!state.visible;tracking.disabled=!state.enabled;
    for(const page of panels.values())page.refresh();
  }
  refresh();
  return {element,refresh,hasDraft:()=>[...panels.values()].some(page=>page.hasDraft()),dispose(){
    observeSize?.disconnect();
    tracking.removeEventListener('click',keyTracking.enable);
    for(const page of panels.values())page.dispose();
  }};
}
