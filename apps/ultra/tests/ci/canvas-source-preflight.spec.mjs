import {test,expect} from '@playwright/test';

test.beforeEach(async({page})=>{
  await page.route('**/source-preflight-fixture',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><main id="root"></main><button id="elsewhere">Elsewhere</button><div id="outside">Outside</div>'}));
  await page.goto('/source-preflight-fixture');
  await page.evaluate(async()=>{
    const {mountPresentation}=await import('/canvas-presentation-view.mjs');
    const node={className:'LoadableDisplayStyleEditField',scope:[],resource:'fixture',properties:{},children:[],connection:{scope:[],expression:'a',resource:'fixture'},text:()=>''};
    const layout={version:1,size:{width:200,height:100},items:[{id:'panel',kind:'livePanel',target:{node:7,profile:'fixture'},rect:{x:0,y:0,width:200,height:100},included:true,visible:true,style:{accent:'default'}}]};
    let closing=false;const listeners=new Set();window.setClosing=value=>{closing=value;for(const fn of listeners)fn();};
    window.batchCount=0;const host={scope:{ownerId:'owner',generation:1,instanceId:'root',sourceRevision:'x'},subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},beginSourceGesture:()=>1,writeBatch:async()=>{window.batchCount++;return{outcome:'rejected',reason:'rejected'};},acquirePanel:async()=>({resources:{identity:'fixture',layout:{root:node,warnings:[]}},bindings:{snapshot:()=>({values:{a:.2}}),resolveBinding:()=>({bindingId:'a',verified:true,min:0,max:1,display:{format:v=>String(v),parse:s=>Number(s)},getState:()=>({enabled:!closing,known:true,value:.2})}),disconnect(){}}})};
    window.view=mountPresentation({doc:document,root:document.querySelector('#root'),presentation:layout,host});
    await new Promise(resolve=>setTimeout(resolve,0));
  });
});

test('invalid focused draft regains focus and selection after overlapping failed freezes',async({page})=>{
  const input=page.locator('#root input');await input.focus();await input.fill('bad');await input.evaluate(e=>e.setSelectionRange(1,2));
  const result=await page.evaluate(()=>{const input=document.querySelector('#root input'),first=view.freezeEdits(),second=view.freezeEdits();const accepted=view.captureDrafts(()=>input.commitDraft());first(true);const during=document.activeElement===input;second(false);return{accepted,during,focused:document.activeElement===input,start:input.selectionStart,end:input.selectionEnd,value:input.value,readOnly:input.readOnly};});
  expect(result).toEqual({accepted:false,during:false,focused:true,start:1,end:2,value:'bad',readOnly:false});
});

test('a later user focus change is not overwritten after rejection',async({page})=>{
  const input=page.locator('#root input');await input.focus();await input.fill('bad');
  const focused=await page.evaluate(()=>{const release=view.freezeEdits();document.querySelector('#elsewhere').focus();release(true);return document.activeElement.id;});
  expect(focused).toBe('elsewhere');
});
test('a later pointer action on a non-focusable target prevents focus restoration',async({page})=>{
  const input=page.locator('#root input');await input.focus();await input.fill('bad');
  const focused=await page.evaluate(()=>{const release=view.freezeEdits();document.querySelector('#outside').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));release(true);return document.activeElement===document.querySelector('#root input');});
  expect(focused).toBe(false);
});

test('asynchronous source rejection restores focus after preflight',async({page})=>{
  const input=page.locator('#root input');await input.focus();await input.fill('0.6');await input.evaluate(e=>e.setSelectionRange(1,2));
  const result=await page.evaluate(async()=>{
    const input=document.querySelector('#root input'),release=view.freezeEdits();
    view.captureDrafts(()=>input.commitDraft());let rejected=false;try{await view.settleDrafts();}catch{rejected=true;}finally{release(true);}
    return{rejected,focused:document.activeElement===input,start:input.selectionStart,end:input.selectionEnd};
  });
  expect(result).toEqual({rejected:true,focused:true,start:1,end:2});
});

for(const laterAction of ['none','focus','pointer','keyboard'])test(`delayed close barrier rejection respects ${laterAction}`,async({page})=>{
  const input=page.locator('#root input');await input.focus();await input.fill('bad');await input.evaluate(e=>e.setSelectionRange(1,2));
  const result=await page.evaluate(async laterAction=>{
    const input=document.querySelector('#root input'),release=view.freezeEdits();
    setClosing(true);if(release.forBarrier)release.forBarrier();else release(false);
    let reject;const barrier=new Promise((_,fail)=>reject=fail);
    if(laterAction==='focus')document.querySelector('#elsewhere').focus();
    if(laterAction==='pointer')document.querySelector('#outside').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
    if(laterAction==='keyboard')document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));
    reject(Error('barrier failed'));try{await barrier;}catch{release(true);}
    return{focused:document.activeElement===input,elsewhere:document.activeElement.id==='elsewhere',start:input.selectionStart,end:input.selectionEnd,readOnly:input.readOnly,writes:window.batchCount};
  },laterAction);
  expect(result).toEqual({focused:laterAction==='none',elsewhere:laterAction==='focus',start:1,end:2,readOnly:laterAction==='none',writes:0});
});
test('a newer request prevents an older rejected barrier from restoring focus',async({page})=>{
  const input=page.locator('#root input');await input.focus();await input.fill('bad');
  const focused=await page.evaluate(()=>{const old=view.freezeEdits();setClosing(true);old.forBarrier();const newer=view.freezeEdits();old(true);newer(false);return document.activeElement===document.querySelector('#root input');});
  expect(focused).toBe(false);
});
test('a superseded locked freeze is neutral when the newer close succeeds',async({page})=>{
  const input=page.locator('#root input');await input.focus();await input.fill('bad');
  const focused=await page.evaluate(()=>{const old=view.freezeEdits(),newer=view.freezeEdits();old(false);setClosing(true);newer.forBarrier();newer(false);return document.activeElement===document.querySelector('#root input');});
  expect(focused).toBe(false);
});

test('held A refuses capture of parked B without losing its text or selection',async({page})=>{
  await page.evaluate(async()=>{
    view.dispose();const {mountPresentation}=await import('/canvas-presentation-view.mjs');
    const field=expression=>({className:'LoadableDisplayStyleEditField',scope:[],resource:'fixture',properties:{},children:[],connection:{scope:[],expression,resource:'fixture'},text:()=>''});
    const root={className:'VertBoxView',scope:[],resource:'fixture',properties:{},children:[field('a'),field('b')],text:()=>''};
    const presentation={version:1,size:{width:240,height:160},items:[{id:'panel',kind:'livePanel',target:{node:7,profile:'fixture'},rect:{x:0,y:0,width:240,height:160},included:true,visible:true,style:{accent:'default'}}]};
    const values={a:.2,b:.3},scope={ownerId:'original',generation:10,instanceId:'root',sourceRevision:10};let id=0;
    window.requests=[];window.gates=[];
    const host={scope,subscribe:()=>()=>{},beginSourceGesture:()=>++id,writeBatch:request=>{
      requests.push(request);if(request.phase==='cancel')return Promise.resolve({phase:'cancel'});
      return new Promise(resolve=>gates.push(reply=>{if(reply.outcome==='accepted')Object.assign(values,request.values);resolve(reply);}));
    },acquirePanel:async()=>({resources:{identity:'fixture',layout:{root,warnings:[]}},bindings:{snapshot:()=>({values:{...values}}),resolveBinding:connection=>({bindingId:connection.expression,verified:true,min:0,max:1,display:{format:String,parse:Number},getState:()=>({enabled:true,known:true,value:values[connection.expression]})}),disconnect(){}}})};
    window.view=mountPresentation({doc:document,root:document.querySelector('#root'),presentation,host});
  });
  const inputs=page.locator('#root input');await expect(inputs).toHaveCount(2);
  await page.evaluate(()=>{
    const [a,b]=document.querySelectorAll('#root input');
    for(const [input,value]of [[a,'0.6'],[b,'0.7']]){input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));}
    b.focus();b.setSelectionRange(1,2);window.releaseFreeze=view.freezeEdits();view.captureDrafts(()=>a.commitDraft());
  });
  await expect.poll(()=>page.evaluate(()=>requests.length)).toBe(1);
  const capture=await page.evaluate(()=>view.captureDrafts(()=>document.querySelectorAll('#root input')[1].commitDraft()));
  expect(capture).toBe(false);await expect(inputs.nth(1)).toHaveValue('0.7');
  await page.evaluate(()=>gates[0]({outcome:'accepted'}));
  await expect.poll(()=>page.evaluate(()=>view.captureDrafts(()=>document.querySelectorAll('#root input')[1].commitDraft()))).toBe(true);
  await expect.poll(()=>page.evaluate(()=>requests.length)).toBe(2);
  const result=await page.evaluate(async()=>{
    const pending=view.settleDrafts().then(()=>false,()=>true);gates[1]({outcome:'rejected',reason:'B rejected'});
    const rejected=await pending;releaseFreeze(true);const b=document.querySelectorAll('#root input')[1];
    return{rejected,draft:view.hasDraft(),value:b.value,focused:document.activeElement===b,start:b.selectionStart,end:b.selectionEnd,requests};
  });
  expect(result).toMatchObject({rejected:true,draft:true,value:'0.7',focused:true,start:1,end:2});
  expect(result.requests.map(request=>({scope:request.scope,sourceNode:request.sourceNode,gestureId:request.gestureId,phase:request.phase,values:request.values}))).toEqual([
    {scope:{ownerId:'original',generation:10,instanceId:'root',sourceRevision:10},sourceNode:7,gestureId:1,phase:'commit',values:{a:.6}},
    {scope:{ownerId:'original',generation:10,instanceId:'root',sourceRevision:10},sourceNode:7,gestureId:2,phase:'commit',values:{b:.7}},
  ]);
  await page.getByRole('button',{name:'Cancel draft'}).click();
  await expect(inputs.nth(0)).toHaveValue('0.6');await expect(inputs.nth(1)).toHaveValue('0.3');
  expect(await page.evaluate(()=>view.hasDraft())).toBe(false);
});
