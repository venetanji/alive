import {createAnalogLibrary,mountAnalogPresetPicker,applyPresetState} from './alive-analog-presets.mjs';
import {presetParameters,withDevicePreset} from './canvas-device.mjs';
import {packageInstrument} from './canvas-instrument.mjs';
import {mountPresentation} from './canvas-presentation-view.mjs';
import {createUltraPresentationHost} from './canvas-presentation-hosts.mjs';

export function mountDevicePanel({doc,win,controller,invoke,beforeOpen=()=>{},drafts}){
  const $=id=>doc.querySelector('#'+id),panel=$('instrument-panel');
  const make=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  const guard=fn=>(...args)=>{try{return Promise.resolve(fn(...args)).catch(error=>controller.notice(error));}catch(error){controller.notice(error);return Promise.resolve();}};
  const current=()=>controller.getState().document??controller.getState().patch;
  const surfaceIdentity=state=>JSON.stringify([state.ownerId,state.revision,state.shared?state.revision:state.desiredRevision,(state.document??state.patch).presentation]);
  let identity='',presetsKey='',opened=false,surface=null,host=null,watched=[],freezes=new Set(),invalidated=false,disposed=false,buildVersion=0,staleSurface=false;
  const liveRoot=$('instrument-live-presets');
  const library=invoke&&createAnalogLibrary(invoke,profile=>invoke('live_device_presets',{profile}));
  let livePicker=null;
  function clearPicker(){
    livePicker=null;
    if(liveRoot){liveRoot.replaceChildren();liveRoot.hidden=true;}
  }
  function updatePicker(state,patch){
    const input=patch.device?.midi?.input;
    if(!liveRoot||!library||!state.shared||input?.kind!=='nativeInstrument'||!controller.readLiveSource){
      if(livePicker)clearPicker();
      return;
    }
    const {node,profile}=input;
    const scope=JSON.stringify([state.ownerId,state.revision,node,profile]);
    if(scope!==livePicker?.scope){
      clearPicker();
      const picker=mountAnalogPresetPicker({doc,library:library.forProfile(profile),
        onError:error=>{if(livePicker?.picker===picker)controller.notice(error);},
        async apply(preset){
          const now=controller.getState();
          if(disposed||!opened||!now.ready||livePicker?.picker!==picker||surface?.hasDraft()||freezes.size)
            throw Error('The instrument is busy or has changed. Select the preset again.');
          const {available,expected,reason}=controller.readLiveSource(node);
          if(!available||expected.ownerLabel!==state.ownerId||expected.runtimeRevision!==state.revision||
            expected.state.profile!==profile)throw Error(reason||'The native instrument changed.');
          const result=await controller.commitLiveSource({expected,nextState:applyPresetState(expected.state,preset)});
          if(livePicker?.picker!==picker)return;
          if(!['accepted','unchanged'].includes(result.outcome))throw Error(result.reason||'Preset recall failed.');
          controller.notice(`${preset.name} loaded.`);
        }});
      livePicker={scope,picker};liveRoot.replaceChildren(picker.element);liveRoot.hidden=false;
    }
    const source=controller.readLiveSource(node);
    livePicker.picker.update(source.expected?.state,!source.available||!state.ready||!!surface?.hasDraft());
  }
  function watchInputs(){
    const inputs=[...$('instrument-controls').querySelectorAll('input')].filter(input=>input.commitDraft);
    for(const input of watched)if(!inputs.includes(input))drafts?.forget(input);
    for(const input of inputs)if(!watched.includes(input))drafts?.watch(input,()=>input.hasDraft());
    watched=inputs;
  }
  function close(){clearPicker();opened=false;panel.hidden=true;$('show-instrument').setAttribute('aria-pressed','false');}
  function open(){beforeOpen();opened=true;panel.hidden=false;$('show-instrument').setAttribute('aria-pressed','true');update(controller.getState());}
  function build(state){
    const version=++buildVersion;staleSurface=false;surface?.dispose();host?.dispose();for(const input of watched)drafts?.forget(input);watched=[];
    surface=null;host=null;$('instrument-controls').replaceChildren();
    const presentation=(state.document??state.patch).presentation;if(!presentation)return;
    host=createUltraPresentationHost({controller,invoke});surface=mountPresentation({doc,root:$('instrument-controls'),presentation,host,mode:'preview',onError:error=>controller.notice(error),onControlsChanged:watchInputs,onDraftsCancelled:()=>update(controller.getState()),onInvalidated:()=>{if(!disposed&&version===buildVersion){invalidated=true;update(controller.getState());}}});
    for(const token of freezes)token.release=surface.freezeEdits();watchInputs();
  }
  function update(state){
    const patch=state.document??state.patch,device=patch.device,next=surfaceIdentity(state);
    if(identity!==next||invalidated){if(surface?.hasDraft()){staleSurface=true;surface.revoke();}else{invalidated=false;identity=next;build(state);presetsKey='';}}
    host?.publish();
    if(!opened)return;
    $('instrument-title').textContent=device?.name??'Presentation';
    $('instrument-empty').hidden=!!patch.presentation;$('instrument-playable').hidden=!patch.presentation;
    $('instrument-instance').disabled=!device||!invoke||state.closing||state.applying;
    $('instrument-package').disabled=state.closing||state.applying;
    for(const id of ['instrument-preset','instrument-recall','instrument-store','instrument-preset-name'])$(id).disabled=!device;
    updatePicker(state,patch);
    const nativeOnly=!!livePicker&&!device.parameters.length&&!device.presets.length;
    for(const key of ['instrument-preset','instrument-store']){
      const row=$(key).parentElement;if(row?.classList.contains('instrument-presets'))row.hidden=nativeOnly;
    }
    if(!device)return;
    const newPresets=JSON.stringify(device.presets.map(preset=>preset.name));
    if(presetsKey!==newPresets){const previous=$('instrument-preset').value;$('instrument-preset').replaceChildren(...device.presets.map(preset=>{const option=make('option','',preset.name);option.value=preset.name;return option;}));if(device.presets.some(preset=>preset.name===previous))$('instrument-preset').value=previous;presetsKey=newPresets;}
  }
  $('show-instrument').addEventListener('click',()=>opened?close():open());
  $('instrument-close').addEventListener('click',close);
  $('instrument-package').addEventListener('click',guard(async()=>{
    await controller.flush();const patch=current(),name=$('instrument-name').value.trim()||patch.device?.name||'Subtractive instrument';
    controller.load(packageInstrument(patch,{name,id:patch.device?.id??'org.alive.instrument'}));await controller.flush();open();
  }));
  $('instrument-recall').addEventListener('click',guard(async()=>{
    await controller.flush();const changes=presetParameters(current(),$('instrument-preset').value);
    for(const change of changes)controller.deviceParameter(change.node,change.key,change.value);
    await controller.flush();controller.notice(`Recalled ${$('instrument-preset').value}.`);
  }));
  $('instrument-store').addEventListener('click',guard(async()=>{
    await controller.flush();const name=$('instrument-preset-name').value.trim();
    controller.load(withDevicePreset(current(),name));await controller.flush();
    $('instrument-preset').value=name;controller.notice(`Stored ${name}. Save the patch to keep this preset.`);
  }));
  $('instrument-instance').addEventListener('click',guard(async()=>{await controller.flush();await invoke('document_instantiate');}));
  return{open,close,update,captureScope(){return{surface,owner:controller.getState().ownerId,identity:surfaceIdentity(controller.getState()),version:buildVersion};},assertScope(token){if(!disposed&&!token.surface&&!surface&&token.owner===controller.getState().ownerId&&!(controller.getState().document??controller.getState().patch).presentation)return;if(disposed||invalidated||staleSurface||token.surface!==surface||token.version!==buildVersion||token.identity!==surfaceIdentity(controller.getState()))throw Error('Device panel scope changed during preflight.');},captureDrafts:fn=>surface?surface.captureDrafts(fn):fn(),hasDraft:()=>!!surface?.hasDraft(),settleDrafts:async()=>{await surface?.settleDrafts();},freezeEdits(){const token={release:surface?.freezeEdits()};freezes.add(token);let finished=false;const finish=failed=>{if(finished)return;finished=true;freezes.delete(token);token.release?.(failed);};finish.forBarrier=()=>{if(finished)return;freezes.delete(token);token.release?.forBarrier();};return finish;},wouldRebuild:state=>identity!==surfaceIdentity(state)&&!surface?.hasDraft(),isOpen:()=>opened,dispose(){clearPicker();disposed=true;surface?.dispose();host?.dispose();for(const input of watched)drafts?.forget(input);}};
}
