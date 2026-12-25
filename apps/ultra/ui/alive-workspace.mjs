// Workspace navigation owns only presentation. Native state and editor nodes stay mounted.
export function mountWorkspace({doc,win,onNavigate=()=>{}}){
  const $=id=>doc.getElementById(id);
  // One rail for every chain. Only the editor above it may grow or shrink.
  const detailGap=5,deviceHeight=190+2*detailGap;
  let view='session',detail='clip',previousDetail='clip',expanded=true,browser=true,height=310,resize=null,browserWidth=334,browserResize=null,mixer=true;
  let clipOpen=true,deviceOpen=false,masterOpen=false,previousPanels=null,lowerPanels={clip:true,devices:false};
  let requestedHeight=height,maximized=false,manualHeight=false,lowerCollapsed=false;
  let requestedBrowserWidth=browserWidth;
  let extension=null;
  const extra=$('device-expansion');
  const handle=$('detail-resizer'),shell=$('workspace-shell');
  const parked=new Map(),scopedDrafts=new Map();
  const maxBrowserWidth=()=>Math.max(180,Math.min(win?.innerWidth<=1000?290:420,(shell.clientWidth||900)-440));
  const detailBudget=()=>shell.clientHeight-($('detail-panel').getBoundingClientRect().height-$('detail-content').getBoundingClientRect().height);
  const workspaceMinimum=()=>{
    if(view==='arrangement')return $('timeline').querySelector('.timeline-tools').getBoundingClientRect().height+$('master-arrangement-lane').getBoundingClientRect().height+96;
    const session=$('session-workspace'),track=session.querySelector('.track'),header=track?.querySelector('.track-name'),bank=track?.querySelector('.clip-bank'),rack=track?.querySelector('.track-mixer');
    if(!win?.getComputedStyle)return 96;
    const minimum=win.innerHeight<700?180:190;
    // Reserve the rack before the first native snapshot mounts its track nodes.
    if(!header||!bank||!rack)return minimum;
    // Compression must not reduce the minimum needed to show the mixer again.
    const minHeight=element=>parseFloat(win.getComputedStyle(element).minHeight)||0;
    return Math.max(minimum,Math.ceil(minHeight(header)+minHeight(bank)+(mixer?minHeight(rack):0)+Math.max(0,session.offsetHeight-session.clientHeight)));
  };
  const clipVisible=()=>expanded&&clipOpen&&!masterOpen;
  const minHeight=()=>deviceHeight;
  // An expanded device contributes a separate editor between Clip and the
  // chain. Its space comes from the upper workspace, never from the cards.
  const extraHeight=()=>{
    if(!extension||!expanded||masterOpen||!deviceOpen)return 0;
    const reserve=clipVisible()?minHeight()+detailGap:workspaceMinimum();
    return Math.max(0,Math.min(260,detailBudget()-deviceHeight-detailGap-reserve));
  };
  const extraSpace=()=>{
    const editor=extraHeight();
    return editor?editor+detailGap:0;
  };
  const maxHeight=()=>Math.max(minHeight(),detailBudget()-(deviceOpen?deviceHeight+detailGap+extraSpace():0));
  const fitHeight=()=>{
    if(!clipVisible()){height=deviceHeight;maximized=false;return;}
    const limit=manualHeight||maximized?maxHeight():Math.max(minHeight(),maxHeight()-workspaceMinimum());
    height=Math.round(Math.max(minHeight(),Math.min(limit,maximized?Infinity:requestedHeight)));
  };
  function park(root){const element=doc.activeElement;if(root.contains?.(element)&&element.matches?.('input,select,textarea'))parked.set(element,{root,value:element.value,visible:false,changed:parked.get(element)?.changed??false});}
  // Cached rack controls can be detached while another track is selected.
  function restore(root){for(const [element,state]of parked){if(element.isConnected===false){if(!element.closest?.('.chain-device'))parked.delete(element);continue;}if(state.root!==root||state.visible||element.closest?.('[hidden]'))continue;element.value=state.value;state.visible=true;if(!doc.activeElement?.closest?.('input,select,textarea,button,[contenteditable]'))element.focus();}}
  function stashPreserved(key,elements){const bucket=new Map();for(const element of elements){const state=parked.get(element);if(state){bucket.set(element,state);parked.delete(element);}}if(bucket.size)scopedDrafts.set(key,bucket);return [...bucket.keys()];}
  function recallPreserved(key){const bucket=scopedDrafts.get(key);if(!bucket)return;scopedDrafts.delete(key);for(const [element,state]of bucket)parked.set(element,{...state,visible:false});}
  function discardPreserved(elements){for(const element of elements){parked.delete(element);for(const bucket of scopedDrafts.values())bucket.delete(element);}}
  function resetPreserved(){parked.clear();scopedDrafts.clear();}
  function uncommitted(){const entry=[...parked].find(([element,state])=>(element.isConnected!==false||element.closest?.('.chain-device'))&&state.changed);if(entry)return entry[0];for(const bucket of scopedDrafts.values())for(const [element,state]of bucket)if(state.changed)return element;}
  function preserveFocused(){
    const element=doc.activeElement;if(!element?.matches?.('input,select,textarea')||element.id==='seek')return;
    park(element.parentElement);const state=parked.get(element);
    // Browser navigation moves focus without accepting the previous field's unfinished value.
    if(state)state.resumeOnFocus=true;
  }
  // display:none blurs inputs and emits change. Keep that navigation local,
  // then publish a suppressed change only on a later user change or blur.
  const change=event=>{const state=parked.get(event.target);if(!state)return;if(!state.visible){state.changed=true;event.stopImmediatePropagation();}else parked.delete(event.target);};
  const blur=event=>{const state=parked.get(event.target);if(state&&!state.visible){event.stopImmediatePropagation();return;}if(!state?.visible)return;parked.delete(event.target);if(state.changed)event.target.dispatchEvent(new win.Event('change',{bubbles:true}));};
  const focus=event=>{
    if(event.target.closest?.('#clip-detail'))detail='clip';
    if(event.target.closest?.('#device-detail,#device-expansion'))detail='devices';
    const state=parked.get(event.target);if(state?.resumeOnFocus)state.visible=true;};
  doc.addEventListener('change',change,true);doc.addEventListener('blur',blur,true);doc.addEventListener('focus',focus,true);
  function paint(){
    if(expanded&&!masterOpen&&(clipOpen||deviceOpen))lowerPanels={clip:clipOpen,devices:deviceOpen};
    const full=maximized&&clipVisible();
    const compressed=clipVisible()&&!full&&maxHeight()-height<workspaceMinimum();
    if(compressed&&!shell.classList.contains('detail-compressed'))park($(view+'-workspace'));
    $('session-workspace').hidden=full||view!=='session';$('arrangement-workspace').hidden=full||view!=='arrangement';
    shell.classList.toggle('detail-maximized',full);
    shell.classList.toggle('detail-compressed',compressed);
    const expandedHeight=extraHeight();
    if(!expandedHeight&&!extra.hidden)park(extra);
    extra.hidden=!expandedHeight;
    shell.classList.toggle('device-expanded',!!expandedHeight);
    shell.style.setProperty('--device-expansion-height',expandedHeight+'px');
    if(expandedHeight)restore(extra);
    shell.classList.toggle('detail-both',expanded&&!masterOpen&&clipOpen&&deviceOpen);
    shell.classList.toggle('mixer-hidden',!mixer);
    const maximize=$('maximize-detail'),label=full?'Restore detail size':'Maximize detail';
    maximize.setAttribute('aria-label',label);maximize.setAttribute('aria-pressed',String(full));maximize.title=label;
    maximize.disabled=!clipVisible();
    for(const name of ['session','arrangement'])$('view-'+name).setAttribute('aria-pressed',String(view===name));
    $('workspace-browser').hidden=full||!browser;$('browser-resizer').hidden=full||(!browser&&!browserResize);shell.classList.toggle('browser-drag-collapsed',!browser&&!!browserResize);$('toggle-browser').setAttribute('aria-expanded',String(browser));$('timeline-inspector').hidden=view!=='arrangement';
    shell.style.setProperty('--browser-width',`${browserWidth}px`);$('browser-resizer').setAttribute('aria-valuenow',browserWidth);$('browser-resizer').setAttribute('aria-valuemax',maxBrowserWidth());
    shell.classList.toggle('detail-collapsed',!expanded);shell.classList.toggle('lower-drag-collapsed',lowerCollapsed);handle.hidden=masterOpen;
    if($('toggle-help')&&$('info-view'))$('toggle-help').setAttribute('aria-expanded',String(!lowerCollapsed&&!$('info-view').hidden));
    $('toggle-detail').setAttribute('aria-expanded',String(expanded));
    $('clip-detail').hidden=!expanded||masterOpen||!clipOpen;$('device-detail').hidden=!expanded||masterOpen||!deviceOpen;
    $('detail-clip').setAttribute('aria-pressed',String(expanded&&!masterOpen&&clipOpen));$('detail-devices').setAttribute('aria-pressed',String(expanded&&!masterOpen&&deviceOpen));
    $('master-detail').hidden=!expanded||!masterOpen;for(const id of ['master-select-session','master-select-arrangement'])$(id).setAttribute('aria-pressed',String(masterOpen));
    // Clip keeps its own requested height; the rack never borrows from it.
    const total=(clipVisible()?height+(deviceOpen?deviceHeight+detailGap:0):deviceHeight)
      +(expandedHeight?expandedHeight+detailGap:0);
    shell.style.setProperty('--device-row-height',`${deviceHeight}px`);
    shell.style.setProperty('--detail-row-gap',`${detailGap}px`);
    shell.style.setProperty('--detail-height',`${total}px`);handle.setAttribute('aria-valuenow',lowerCollapsed?0:height);handle.setAttribute('aria-valuemin',lowerCollapsed?0:clipVisible()?minHeight():deviceHeight);handle.setAttribute('aria-valuemax',lowerCollapsed?detailBudget():clipVisible()?maxHeight():deviceHeight);
    handle.setAttribute('aria-valuetext',!expanded?'Lower area closed; drag up or press Arrow Up to restore':`${height} pixels`);
    $('toggle-mixer').setAttribute('aria-pressed',String(mixer));
    if(!full&&!compressed)restore($(view+'-workspace'));
    if(expanded){if(clipOpen&&!masterOpen)restore($('clip-detail'));if(deviceOpen&&!masterOpen)restore($('device-detail'));if(masterOpen)restore($('master-detail'));if(view==='arrangement'&&clipOpen&&!masterOpen)restore($('timeline-inspector'));}
  }
  function setExpansion(next){
    if(extension===next)return;
    cancelResize();
    if(extension){
      park(extra);
      extension.setExpanded(false);
      extension.button.setAttribute('aria-expanded','false');
    }
    extension=next;
    extra.replaceChildren();
    if(next){
      extra.append(next.element);
      next.button.setAttribute('aria-expanded','true');
      next.setExpanded(true);
    }
    fitHeight();paint();
  }
  function setHeight(value){if(!clipVisible())return;const full=value>=maxHeight();if(full&&!maximized){park($(view+'-workspace'));requestedHeight=resize?.height??height;}manualHeight=true;maximized=full;if(!full)requestedHeight=value;fitHeight();paint();}
  function collapseLower(){if(!lowerCollapsed){park($('clip-detail'));park($('device-detail'));park($('master-detail'));}expanded=false;lowerCollapsed=true;maximized=false;paint();}
  function reopenLower(){lowerCollapsed=false;expanded=true;if(!masterOpen){clipOpen=lowerPanels.clip;deviceOpen=lowerPanels.devices;}paint();fitHeight();paint();}
  function cancelResize(){if(!resize)return;const old=resize;resize=null;if(!old.expanded){park($('clip-detail'));park($('device-detail'));}expanded=old.expanded;lowerCollapsed=old.lowerCollapsed;clipOpen=old.clipOpen;deviceOpen=old.deviceOpen;lowerPanels=old.panels;maximized=old.maximized;manualHeight=old.manualHeight;requestedHeight=old.requestedHeight;paint();fitHeight();paint();if(handle.hasPointerCapture?.(old.id))handle.releasePointerCapture(old.id);}
  function toggleMaximize(){if(!clipVisible())return;cancelResize();if(!maximized){park($(view+'-workspace'));requestedHeight=height;}maximized=!maximized;paint();fitHeight();paint();}
  function navigate(name){cancelResize();if(maximized){maximized=false;fitHeight();}const changed=name!==view;if(changed){park($(view+'-workspace'));if(view==='arrangement')park($('timeline-inspector'));}view=name;paint();fitHeight();paint();if(changed)onNavigate(name);}
  for(const name of ['session','arrangement'])$('view-'+name).addEventListener('click',()=>navigate(name));
  // A pointer navigation must not blur an unfinished field and publish its change.
  for(const id of ['view-session','view-arrangement','toggle-browser','toggle-detail','maximize-detail','detail-clip','detail-devices','clip-overview','footer-track-name'])$(id).addEventListener('pointerdown',event=>event.preventDefault());
  // The selectors switch editors. The adjacent triangles independently
  // expand or close each row, so the user can explicitly stack the two.
  function showPanels(clip,devices,active){
    cancelResize();
    if(expanded){
      if(masterOpen)park($('master-detail'));
      else {
        if(clipOpen&&!clip)park($('clip-detail'));
        if(deviceOpen&&!devices)park($('device-detail'));
      }
    }
    masterOpen=false;clipOpen=clip;deviceOpen=devices;
    detail=active;expanded=clip||devices;lowerCollapsed=!expanded;
    if(!clip)maximized=false;
    paint();fitHeight();paint();
  }
  function selectPanel(name,focusPanel=false){
    const both=expanded&&!masterOpen&&clipOpen&&deviceOpen;
    showPanels(both||name==='clip',both||name==='devices',name);
    // Painting can restore a parked edit. Focusing its container would
    // immediately blur the field and commit an unfinished draft.
    if(focusPanel&&!doc.activeElement?.matches?.('input,select,textarea,[contenteditable]'))$(name==='clip'?'clip-detail':'device-detail').focus({preventScroll:true});
  }
  function togglePanel(name,both=false){
    const visible=expanded&&!masterOpen;
    if(both){
      const open=!(visible&&(name==='clip'?clipOpen:deviceOpen));
      showPanels(open,open,name);
      return;
    }
    const clip=(visible&&clipOpen)!==(name==='clip');
    const devices=(visible&&deviceOpen)!==(name==='devices');
    showPanels(clip,devices,clip===devices?name:clip?'clip':'devices');
  }
  for(const name of ['clip','devices']){
    const selector=$(name==='clip'?'clip-overview':'footer-track-name');
    selector.addEventListener('click',()=>selectPanel(name,true));
    $('detail-'+name).addEventListener('click',event=>togglePanel(name,event.altKey));
  }
  $('toggle-browser').addEventListener('click',()=>{browser=!browser;paint();});
  $('toggle-mixer').addEventListener('click',()=>{preserveFocused();mixer=!mixer;paint();fitHeight();paint();});
  $('toggle-detail').addEventListener('click',()=>{cancelResize();if(expanded)collapseLower();else reopenLower();});
  const restoreHelp=()=>{if(lowerCollapsed){lowerCollapsed=false;$('info-view').hidden=true;paint();}};
  $('toggle-help')?.addEventListener('click',restoreHelp,true);
  $('maximize-detail').addEventListener('click',toggleMaximize);handle.addEventListener('dblclick',()=>expanded?toggleMaximize():reopenLower());handle.title='Drag Clip to resize; drag down to close the lower area and back up to restore; double-click to maximize or restore';
  handle.addEventListener('pointerdown',event=>{if(event.button!==0||resize||masterOpen)return;resize={id:event.pointerId,y:event.clientY,height:expanded?height:requestedHeight,requestedHeight,maximized,manualHeight,expanded,lowerCollapsed,clipOpen,deviceOpen,panels:{...lowerPanels},clip:expanded?clipVisible():lowerPanels.clip};handle.setPointerCapture?.(event.pointerId);event.preventDefault();});
  handle.addEventListener('pointermove',event=>{
    if(resize?.id!==event.pointerId)return;
    if(!resize.expanded){
      const distance=resize.y-event.clientY;
      if(distance>12){if(!expanded)reopenLower();if(resize.clip)setHeight(Math.max(minHeight(),distance-(deviceOpen?deviceHeight+detailGap+extraSpace():0)));}
      else{if(expanded){park($('clip-detail'));park($('device-detail'));}expanded=resize.expanded;lowerCollapsed=resize.lowerCollapsed;clipOpen=resize.clipOpen;deviceOpen=resize.deviceOpen;requestedHeight=resize.requestedHeight;manualHeight=resize.manualHeight;maximized=resize.maximized;paint();fitHeight();paint();}
      return;
    }
    const value=resize.height+resize.y-event.clientY,minimum=resize.clip?minHeight():deviceHeight;
    if(value<minimum-12){requestedHeight=resize.requestedHeight;manualHeight=resize.manualHeight;collapseLower();}
    else{expanded=resize.expanded;const wasCollapsed=lowerCollapsed;lowerCollapsed=resize.lowerCollapsed;if(wasCollapsed)paint();if(resize.clip)setHeight(value);else paint();}
  });
  handle.addEventListener('pointerup',event=>{if(resize?.id!==event.pointerId)return;resize=null;handle.releasePointerCapture?.(event.pointerId);paint();});
  handle.addEventListener('pointercancel',cancelResize);handle.addEventListener('lostpointercapture',cancelResize);
  handle.addEventListener('keydown',event=>{if(!expanded&&!masterOpen&&['ArrowUp','Enter',' '].includes(event.key)){event.preventDefault();reopenLower();return;}if(expanded&&!masterOpen&&event.key==='ArrowDown'&&(!clipVisible()||height<=minHeight())){event.preventDefault();collapseLower();return;}if(clipVisible()&&['ArrowUp','ArrowDown','Home','End'].includes(event.key)){event.preventDefault();setHeight(event.key==='Home'?minHeight():event.key==='End'?maxHeight():height+(event.key==='ArrowUp'?1:-1)*(event.shiftKey?50:20));}});
  const browserHandle=$('browser-resizer');
  function setBrowserWidth(value){requestedBrowserWidth=browserWidth=Math.round(Math.max(180,Math.min(maxBrowserWidth(),value)));paint();}
  function cancelBrowserResize(){if(!browserResize)return;const old=browserResize;browserResize=null;browser=old.open;requestedBrowserWidth=old.requestedWidth;browserWidth=Math.min(requestedBrowserWidth,maxBrowserWidth());paint();if(browserHandle.hasPointerCapture?.(old.id))browserHandle.releasePointerCapture(old.id);}
  browserHandle.addEventListener('pointerdown',event=>{if(event.button!==0)return;browserResize={id:event.pointerId,x:event.clientX,width:browserWidth,requestedWidth:requestedBrowserWidth,open:browser};browserHandle.setPointerCapture?.(event.pointerId);event.preventDefault();});
  browserHandle.addEventListener('pointermove',event=>{if(browserResize?.id!==event.pointerId)return;const width=browserResize.width+event.clientX-browserResize.x;
    // Collapse on drag only; reopening keeps the useful width from before the drag.
    if(width<180){browser=false;requestedBrowserWidth=browserResize.requestedWidth;browserWidth=Math.min(requestedBrowserWidth,maxBrowserWidth());paint();}
    else{browser=true;setBrowserWidth(width);}
  });
  browserHandle.addEventListener('pointerup',event=>{if(browserResize?.id!==event.pointerId)return;browserResize=null;browserHandle.releasePointerCapture?.(event.pointerId);paint();});
  browserHandle.addEventListener('pointercancel',cancelBrowserResize);browserHandle.addEventListener('lostpointercapture',cancelBrowserResize);
  browserHandle.addEventListener('keydown',event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();setBrowserWidth(event.key==='Home'?180:event.key==='End'?420:browserWidth+(event.key==='ArrowRight'?1:-1)*(event.shiftKey?20:5));}});
  $('track-width').addEventListener('input',event=>shell.style.setProperty('--track-width',`${event.target.value}px`));
  const interactive='input,select,textarea,button,summary,a,[contenteditable],[role]';
  const keydown=event=>{
    if(event.key==='Escape'){cancelResize();cancelBrowserResize();return;}
    if(event.defaultPrevented||doc.querySelector?.('dialog[open],[aria-modal="true"]:not([hidden])'))return;
    const swap=event.key==='F12'&&!event.shiftKey||(event.key==='Tab'||event.code==='Tab'||event.key==='ISO_Left_Tab')&&event.shiftKey;
    if(swap&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.target?.closest?.('input,textarea,select,[contenteditable]')){
      event.preventDefault();
      if(!event.repeat)selectPanel(detail==='clip'?'devices':'clip',true);
      return;
    }
    if(event.key!=='Tab'||event.shiftKey||event.ctrlKey||event.altKey||event.metaKey||event.target?.closest?.(interactive))return;
    event.preventDefault();navigate(view==='session'?'arrangement':'session');
    $(view+'-workspace').focus();
  };
  // Restoring a parked field can focus it mid-drag; divider Escape takes priority.
  const cancelGestureKey=event=>{if(event.key==='Escape'&&(resize||browserResize)){event.preventDefault();event.stopImmediatePropagation();cancelResize();cancelBrowserResize();}};
  const fit=()=>{cancelResize();cancelBrowserResize();browserWidth=Math.min(requestedBrowserWidth,maxBrowserWidth());fitHeight();paint();};doc.addEventListener('keydown',cancelGestureKey,true);doc.addEventListener('keydown',keydown);win?.addEventListener('blur',cancelResize);win?.addEventListener('resize',fit);paint();if(win?.innerHeight)fit();
  return{setExpansion,refreshLayout:fit,preserves:element=>parked.has(element),uncommitted,discardPreserved,resetPreserved,stashPreserved,recallPreserved,park,restore,preserveFocused,openMaster(){if(!masterOpen){previousDetail=detail;previousPanels={clip:clipOpen,devices:deviceOpen,expanded,lowerCollapsed};if(expanded){park($('clip-detail'));park($('device-detail'));}}lowerCollapsed=false;masterOpen=true;detail='master';expanded=true;paint();},returnMusic(){if(masterOpen){park($('master-detail'));masterOpen=false;clipOpen=previousPanels?.clip??true;deviceOpen=previousPanels?.devices??false;detail=previousDetail;expanded=previousPanels?.expanded??true;lowerCollapsed=previousPanels?.lowerCollapsed??false;paint();fitHeight();paint();}},openDevices(){selectPanel('devices');},openClip(){selectPanel('clip');},dispose(){$('toggle-help')?.removeEventListener('click',restoreHelp,true);doc.removeEventListener('keydown',cancelGestureKey,true);doc.removeEventListener('keydown',keydown);doc.removeEventListener('change',change,true);doc.removeEventListener('blur',blur,true);doc.removeEventListener('focus',focus,true);resetPreserved();win?.removeEventListener('blur',cancelResize);win?.removeEventListener('resize',fit);}};
}
