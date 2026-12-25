// The audio owner issues a preview token. A committed drag is one undoable edit.
export function mountInstrumentPanel({doc, mount, edit, instanceId, node, read, invoke, refresh, onError}){
  let gesture=null, disposed=false, pending=Promise.resolve();
  const queue=work=>{const result=pending.then(work);pending=result.catch(()=>{});return result;};
  function begin(){
    if(disposed)throw Error('Instrument panel closed.');
    if(gesture&&!gesture.ending)return gesture;
    const origin=read();
    if(!origin.enabled||!origin.state)throw Error('Instrument controls are unavailable.');
    return gesture={origin,token:null,desired:null,flight:null,ending:false};
  }
  function args(g,key,value){
    const {generation,editRevision,state}=g.origin,now=read();
    if(disposed||!now.enabled||now.generation!==generation||now.editRevision!==editRevision)
      throw Error('Instrument changed during the edit.');
    return {generation,editRevision,instanceId,node,nextState:edit(state,{[key]:value}),gestureToken:g.token};
  }
  async function cancelToken(g){
    if(g.token){const token=g.token;g.token=null;await invoke('alive_native_panel_cancel',{gestureToken:token});}
  }
  function preview(key,value){
    const g=begin();
    g.desired=[key,value];
    if(!g.flight)g.flight=queue(async()=>{
      try{
        while(g.desired&&!g.ending){
          const pair=g.desired;g.desired=null;
          g.token=await invoke('alive_native_panel_preview',args(g,...pair));
        }
      }catch(error){
        g.desired=null;await cancelToken(g);if(gesture===g)gesture=null;throw error;
      }finally{g.flight=null;}
    });
    return g.flight;
  }
  function commit(key,value){
    const g=begin();g.ending=true;g.desired=null;
    return queue(async()=>{
      try{
        const changed=await invoke('alive_native_panel_commit',args(g,key,value));
        g.token=null;if(changed)await refresh();
      }finally{
        if(gesture===g)gesture=null;
        await cancelToken(g);
      }
    });
  }
  function cancel(){
    const g=gesture;if(!g||g.ending)return;
    gesture=null;g.ending=true;g.desired=null;
    return queue(()=>cancelToken(g));
  }
  const panel=mount({doc,readState:read,onPreview:preview,onCommit:commit,onCancel:cancel,onError});
  return {element:panel.element,expansion:panel.expansion,publish:()=>panel.refresh(),hasDraft:()=>panel.hasDraft?.(),dispose(){
    disposed=true;panel.dispose();Promise.resolve(cancel()).catch(onError);
  }};
}
