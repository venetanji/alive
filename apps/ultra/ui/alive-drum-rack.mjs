// Live numbers middle C as C3. Each row in the overview represents four semitones.
const pitch = n => ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-2);
const bank = n => Math.max(0,Math.min(112,4*Math.floor(n/4)));

export function mountDrumRack({doc,rack,audition,readMix,toggle}){
  function make(tag,cls,text){
    const el=doc.createElement(tag);el.className=cls;
    if(text!==undefined)el.textContent=text;
    return el;
  }
  function action(cls,label,text){
    const el=make('button',cls,text);
    el.type='button';el.title=label;el.setAttribute('aria-label',label);
    return el;
  }
  const root=make('div','drum-rack-panel'),rail=make('div','drum-rail');
  const grid=make('div','drum-rack-pads'),map=make('div','drum-map'),window=make('div','drum-window');
  const notes=new Map(rack.pads.map(p=>[p.note,p]));
  let selected=Math.min(...notes.keys()),from=bank(selected),held=null,list=false;
  const visible=new Map();
  function release(button){
    if(!held||(button&&held!==button))return;
    held.parentElement.classList.remove('sounding');held=null;audition.release();
  }
  function select(note){
    selected=note;
    for(const [n,{name}] of visible)name.setAttribute('aria-pressed',String(n===note));
  }
  function bindPlay(button,note){
    function press(){
      if(held===button)return;
      release();select(note);held=button;
      button.parentElement.classList.add('sounding');
      audition.note({pitch:note,velocity:110},{keyboard:true});
    }
    button.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      button.setPointerCapture(e.pointerId);press();
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture','blur'])button.addEventListener(event,()=>release(button));
    button.addEventListener('keydown',e=>{
      if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)press();}
    });
    button.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();release(button);}});
    button.addEventListener('click',e=>{if(e.detail===0&&!held){press();release(button);}});
  }
  let lastMix;
  function publish(force=false){
    const mix=readMix?.(),solo=mix?.solo,identity=JSON.stringify(mix);
    if(!force&&identity===lastMix)return;
    lastMix=identity;
    for(const [note,{pad,mute,isolate}] of visible){
      const muted=!!mix?.muted.includes(note);
      mute.setAttribute('aria-pressed',String(muted));
      isolate.setAttribute('aria-pressed',String(solo===note));
      pad.classList.toggle('silent',solo==null?muted:solo!==note);
    }
  }
  function paint(){
    release();grid.replaceChildren();visible.clear();
    grid.classList.toggle('list',list);
    map.hidden=list;window.style.bottom=(from/128*100)+'%';
    map.setAttribute('aria-valuenow',String(from));
    map.setAttribute('aria-valuetext',pitch(from)+' – '+pitch(from+15));
    const order=list?[...notes.keys()].sort((a,b)=>a-b):Array.from({length:16},(_,i)=>from+12-4*Math.floor(i/4)+i%4);
    for(const note of order){
      const entry=notes.get(note);
      if(!entry){grid.append(make('span','drum-rack-empty',pitch(note)));continue;}
      const pad=make('div','drum-pad'),title=entry.name+' (MIDI '+note+')';
      const name=action('pad-name','Select '+title,entry.name);
      name.title=pitch(note)+' – '+entry.name;
      name.setAttribute('data-help',name.title);
      name.addEventListener('click',()=>select(note));
      const mute=action('pad-mute','Mute '+title,'M'),play=action('pad-play','Play '+title);
      const isolate=action('pad-solo','Solo '+title,'S');
      mute.addEventListener('click',()=>toggle(note,false));
      isolate.addEventListener('click',()=>toggle(note,true));
      if(list)pad.append(make('span','pad-pitch',pitch(note)));
      pad.append(name,mute,play,isolate);bindPlay(play,note);
      visible.set(note,{pad,name,mute,isolate});grid.append(pad);
    }
    select(selected);publish(true);
  }
  function scroll(next){
    if(from===bank(next))return;
    from=bank(next);paint();
  }
  map.setAttribute('role','slider');map.setAttribute('aria-label','Drum pad bank');
  map.setAttribute('aria-orientation','vertical');map.setAttribute('aria-valuemin','0');
  map.setAttribute('aria-valuemax','112');map.tabIndex=0;
  for(let row=31;row>=0;row--)for(let col=0;col<4;col++){
    const n=row*4+col,cell=make('span',notes.has(n)?'mapped':Math.floor((n-4)/16)%2?'alternate':'');
    cell.title=pitch(n)+(notes.has(n)?' – '+notes.get(n).name:'');
    map.append(cell);
  }
  map.append(window);
  const position=e=>{const rect=map.getBoundingClientRect();return (rect.top+rect.height-e.clientY)*128/rect.height;};
  let offset=0;
  map.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    const n=position(e);offset=n>=from&&n<from+16?n-from:8;
    map.setPointerCapture(e.pointerId);scroll(n-offset+2);
  });
  map.addEventListener('pointermove',e=>{if(map.hasPointerCapture(e.pointerId))scroll(position(e)-offset+2);});
  map.addEventListener('keydown',e=>{
    const next={ArrowUp:from+4,ArrowDown:from-4,PageUp:from+16,PageDown:from-16,Home:0,End:112}[e.key];
    if(next!==undefined){e.preventDefault();e.stopPropagation();scroll(next);}
  });
  root.addEventListener('wheel',e=>{
    if(list||!e.deltaY||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
    e.preventDefault();scroll(from-Math.sign(e.deltaY)*(e.shiftKey?16:4));
  },{passive:false});
  const pads=action('pad-view','Pad view'),chains=action('pad-list','Pad list');
  function layout(showList){
    list=showList;
    pads.setAttribute('aria-pressed',String(!list));chains.setAttribute('aria-pressed',String(list));
    paint();
  }
  pads.addEventListener('click',()=>layout(false));chains.addEventListener('click',()=>layout(true));
  const home=action('pad-home','Show selected pad');
  home.addEventListener('click',()=>{from=bank(selected);layout(false);});
  rail.append(pads,chains);
  if(rack.limitations.length){
    const details=action('pad-info','Kit details','i'),dialog=make('dialog','drum-rack-dialog');
    dialog.setAttribute('aria-label','Kit details');
    const lines=make('ul','');for(const line of rack.limitations)lines.append(make('li','',line));
    const close=action('','Close','Close');close.addEventListener('click',()=>dialog.close());
    dialog.append(lines,close);details.addEventListener('click',()=>dialog.showModal());rail.append(details);root.append(dialog);
  }
  rail.append(home);root.append(rail,map,grid);layout(false);
  return {element:root,publish,dispose:()=>release()};
}
