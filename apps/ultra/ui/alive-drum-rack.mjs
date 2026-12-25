// Drum racks use the same track-scoped MIDI audition as the piano roll.
export function mountDrumRack({doc,rack,audition}){
  const make=(tag,cls,text)=>{
    const el=doc.createElement(tag);el.className=cls;
    if(text!==undefined)el.textContent=text;
    return el;
  };
  const root=make('div','drum-rack-panel'),grid=make('div','drum-rack-pads'),tools=make('div','drum-rack-tools');
  const notes=new Map(rack.pads.map(p=>[p.note,p])),lowest=Math.min(...notes.keys());
  const starts=[...new Set([...notes.keys()].map(n=>lowest+16*Math.floor((n-lowest)/16)))].sort((a,b)=>a-b);
  const select=make('select','drum-rack-bank');
  select.setAttribute('aria-label','Drum pad bank');
  for(const from of starts){
    const option=make('option','',`MIDI ${from}-${Math.min(127,from+15)}`);option.value=String(from);select.append(option);
  }
  select.hidden=starts.length===1;
  const label=make('span','',`${rack.pads.length} pads`);
  tools.append(label,select);
  if(rack.limitations.length){
    const details=make('button','drum-rack-details','Kit details'),dialog=make('dialog','drum-rack-dialog');
    dialog.setAttribute('aria-label','Kit details');
    const list=make('ul','');for(const line of rack.limitations)list.append(make('li','',line));
    const close=make('button','','Close');close.addEventListener('click',()=>dialog.close());
    dialog.append(list,close);details.addEventListener('click',()=>dialog.showModal());tools.append(details,dialog);
  }
  let held=null;
  function release(button){
    if(!held||(button&&held!==button))return;
    held.classList.remove('sounding');held=null;audition.release();
  }
  function press(button,note){
    if(held===button)return;
    release();held=button;button.classList.add('sounding');audition.note({pitch:note,velocity:110},{keyboard:true});
  }
  function paint(from){
    release();grid.replaceChildren();
    for(let row=3;row>=0;row--)for(let col=0;col<4;col++){
      const note=from+row*4+col,pad=notes.get(note);
      if(!pad){grid.append(make('span','drum-rack-empty'));continue;}
      const button=make('button','drum-pad');
      button.setAttribute('aria-label',`Play ${pad.name} (MIDI ${note})`);
      button.title=`${pad.name} / MIDI ${note}`;
      button.append(make('small','',String(note)),make('span','',pad.name));
      button.addEventListener('pointerdown',e=>{
        if(e.button!==0)return;
        button.setPointerCapture(e.pointerId);press(button,note);
      });
      for(const event of ['pointerup','pointercancel','lostpointercapture','blur'])button.addEventListener(event,()=>release(button));
      button.addEventListener('keydown',e=>{
        if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)press(button,note);}
      });
      button.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();release(button);}});
      grid.append(button);
    }
  }
  root.append(tools,grid);
  select.addEventListener('change',()=>paint(Number(select.value)));paint(starts[0]);
  return {element:root,dispose:()=>release()};
}
