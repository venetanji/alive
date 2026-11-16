import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {ordinaryPanelPage,ordinaryCanvasPage} from './live-ordinary-panel-helper.mjs';

async function hitCenter(page,target){
  await expect(target).toBeInViewport({ratio:.99});
  const box=await target.boundingBox();
  const point={x:box.x+box.width/2,y:box.y+box.height/2};
  expect(await target.evaluate((element,point)=>element.contains(document.elementFromPoint(point.x,point.y)),point)).toBe(true);
  return point;
}

async function wheelPanelTo(page,target,{item=false}={}){
  const viewport=page.locator('#instrument-controls .presentation-viewport');
  const visible=await viewport.boundingBox(),outer=item?await page.locator('#instrument-controls .presentation-item').evaluate(element=>{
    const rect=element.getBoundingClientRect();return{x:rect.x,y:rect.y,height:element.clientHeight};
  }):visible;
  const box=await target.boundingBox();
  const dx=box.x<visible.x?box.x-visible.x:Math.max(0,box.x+box.width-visible.x-visible.width);
  const dy=box.y<outer.y?box.y-outer.y:Math.max(0,Math.ceil(box.y+box.height-outer.y-outer.height));
  await page.mouse.move(visible.x+visible.width/2,visible.y+visible.height/2);
  await page.mouse.wheel(dx,0);
  if(dy)await page.mouse.wheel(0,dy);
  await expect(target).toBeInViewport({ratio:.99});
}

for(const viewport of [{width:800,height:600},{width:1280,height:800},{width:1440,height:900}]){
  test(`ordinary installed panel remains reachable at ${viewport.width}x${viewport.height}`,async({page},testInfo)=>{
    await page.setViewportSize(viewport);
    await ordinaryCanvasPage(page,{writable:false});
    await page.locator('#show-instrument').click();
    const controls=page.locator('#instrument-controls'),noise=controls.getByRole('button',{name:'Noise',exact:true});
    await expect(noise).toBeEnabled();
    const before=await page.evaluate(()=>{
      window.reachablePanel=document.querySelector('#instrument-controls .live-device-view');
      return owner.patch;
    });
    const geometry=await page.evaluate(()=>Object.fromEntries(['#instrument-panel','.presentation-viewport','.presentation-surface','.presentation-item','.live-device-view'].map(selector=>{
      const element=document.querySelector(selector),rect=element.getBoundingClientRect(),style=getComputedStyle(element);
      return[selector,{x:rect.x,y:rect.y,width:rect.width,height:rect.height,clientWidth:element.clientWidth,clientHeight:element.clientHeight,
        scrollWidth:element.scrollWidth,scrollHeight:element.scrollHeight,overflowX:style.overflowX,overflowY:style.overflowY}];
    })));
    expect(geometry['.presentation-surface']).toMatchObject({width:1100,height:220});
    expect(geometry['.presentation-viewport'].scrollWidth).toBeGreaterThan(geometry['.presentation-viewport'].clientWidth);
    expect(geometry['.presentation-viewport'].overflowX).toBe('auto');
    expect(geometry['#instrument-panel'].overflowY).toBe('auto');
    await testInfo.attach('initial-panel',{body:await page.screenshot(),contentType:'image/png'});

    // Wheel the existing viewport before hit testing; locator.click() alone could auto-scroll a clipped target.
    const rate=controls.getByRole('button',{name:'Show Rate details',exact:true}),module=rate.locator('..');
    await expect(controls.getByRole('button',{name:'Legato',exact:true})).not.toBeInViewport();
    await wheelPanelTo(page,module);
    const legato=controls.getByRole('button',{name:'Legato',exact:true});
    await expect(legato).toBeDisabled();await hitCenter(page,legato);
    await hitCenter(page,module);
    const moduleBox=await module.boundingBox();
    await page.mouse.click(moduleBox.x+moduleBox.width-4,moduleBox.y+4);
    await expect(rate).toHaveAttribute('aria-pressed','true');
    await rate.focus();await page.keyboard.press('Space');await expect(rate).toBeFocused();
    await expect(rate).toBeInViewport({ratio:.99});
    await testInfo.attach('rightmost-module',{body:await page.screenshot(),contentType:'image/png'});

    const mpe=controls.getByRole('radio',{name:'MPE',exact:true});
    await wheelPanelTo(page,mpe);const mpePoint=await hitCenter(page,mpe);
    await page.mouse.click(mpePoint.x,mpePoint.y);await expect(mpe).toHaveAttribute('aria-checked','true');
    const bend=controls.getByRole('spinbutton',{name:'PerNotePitchBendRange',exact:true});
    await expect(bend).toBeDisabled();
    expect(await page.evaluate(()=>owner.patch)).toEqual(before);
    expect(await page.evaluate(()=>owner.calls.filter(call=>call.name==='document_commit').length)).toBe(0);

    await wheelPanelTo(page,noise);await hitCenter(page,noise);await noise.click();
    await expect.poll(()=>page.evaluate(()=>owner.history.length)).toBe(1);
    await expect(noise).toBeEnabled();await expect(noise).toHaveAttribute('aria-pressed','true');
    const accepted=structuredClone(before);accepted.nodes[0].params.state.values[24]=1;
    expect(await page.evaluate(()=>owner.patch)).toEqual(accepted);

    // Unsupported numeric controls cannot author invalid text; a rejected Boolean edit is the retained draft available here.
    await page.evaluate(()=>{owner.hook=name=>name==='document_commit'?Promise.reject(Error('reachability draft rejection')):undefined;});
    await noise.click();
    const cancel=controls.getByRole('button',{name:'Cancel draft',exact:true});
    await expect(cancel).toBeVisible();await expect(noise).toHaveAttribute('aria-pressed','false');
    await page.locator('#show-instrument').click();await expect(page.locator('#instrument-panel')).toBeHidden();
    await page.locator('#show-instrument').click();
    await expect(cancel).toBeVisible();await expect(noise).toHaveAttribute('aria-pressed','false');
    await expect(mpe).toHaveAttribute('aria-checked','true');
    expect(await page.evaluate(()=>document.querySelector('#instrument-controls .live-device-view')===reachablePanel)).toBe(true);
    expect(await page.evaluate(()=>owner.patch)).toEqual(accepted);
    await wheelPanelTo(page,cancel,{item:true});await hitCenter(page,cancel);
    expect(await controls.locator('.presentation-item').evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
    await testInfo.attach('restored-rejected-draft',{body:await page.screenshot(),contentType:'image/png'});
    await cancel.click();
    await expect(cancel).toBeHidden();await expect(noise).toHaveAttribute('aria-pressed','true');

    const sidebar=page.locator('#instrument-panel'),action=page.locator('#instrument-package');
    const sidebarBox=await sidebar.boundingBox();
    await page.mouse.move(sidebarBox.x+sidebarBox.width-5,sidebarBox.y+sidebarBox.height/2);
    await page.mouse.wheel(0,geometry['#instrument-panel'].scrollHeight);
    await hitCenter(page,action);await action.focus();await expect(action).toBeFocused();
    await action.click({trial:true});
    const final=await page.evaluate(()=>({sameMount:document.querySelector('#instrument-controls .live-device-view')===reachablePanel,
      patch:owner.patch,commits:owner.calls.filter(call=>call.name==='document_commit').length,history:owner.history.length,
      sidebarScroll:document.querySelector('#instrument-panel').scrollTop,panelScroll:document.querySelector('.presentation-viewport').scrollLeft}));
    expect(final).toMatchObject({sameMount:true,patch:accepted,commits:2,history:1});
    if(viewport.height===600)expect(final.sidebarScroll).toBeGreaterThan(0);
    await testInfo.attach('bottom-sidebar-action',{body:await page.screenshot(),contentType:'image/png'});
    await testInfo.attach('reachability-measurements',{body:JSON.stringify({viewport,geometry,final},null,2),contentType:'application/json'});
  });
}

test('combined installed panel resources retain the exact source resource pair',async({page})=>{
  test.skip(!process.env.ALIVE_RESOURCE_PACK_FIXTURES,'Requires private qualified installed resource pack fixtures.');
  const fixtures=JSON.parse(await readFile(process.env.ALIVE_RESOURCE_PACK_FIXTURES,'utf8'));
  const paths=fixtures['current-20261102'];
  for(const kind of ['GUI','Graphics']){
    const body=await readFile(paths[kind]);
    await page.route(`**/fixture-${kind}`,route=>route.fulfill({body,contentType:'application/octet-stream'}));
  }
  await page.goto('/canvas.html');
  const result=await page.evaluate(async()=>{
    const {readLiveDeviceResources}=await import('/live-device-resources.mjs');
    const [guiBytes,graphicsBytes]=await Promise.all(['GUI','Graphics'].map(async kind=>new Uint8Array(await(await fetch(`/fixture-${kind}`)).arrayBuffer())));
    const source={guiSha256:'75940fa314699a5fe0f37a6b0ee904bd7cc2ee87fc42acce2c8cea61df55563f',graphicsSha256:'ec6ed560b42b1497fd976beff38d86424aa0c2ef59e4995e3d10ba9b68535c9d'};
    const resource=await readLiveDeviceResources({guiBytes,graphicsBytes,path:'Devices/UltraAnalog/Contents.xml',identity:source});
    let wrongSource=false,missingGraphics=false;
    try{await readLiveDeviceResources({guiBytes,graphicsBytes,identity:{...source,guiSha256:'0'.repeat(64)}});}catch(error){wrongSource=/identity/.test(error.message);}
    try{await readLiveDeviceResources({guiBytes,identity:source});}catch(error){missingGraphics=/Graphics/.test(error.message);}
    return{identity:resource.identity,resources:resource.layout.documents.length,nodes:resource.layout.nodeCount,wrongSource,missingGraphics};
  });
  expect(result).toEqual({identity:{guiSha256:'75940fa314699a5fe0f37a6b0ee904bd7cc2ee87fc42acce2c8cea61df55563f',graphicsSha256:'ec6ed560b42b1497fd976beff38d86424aa0c2ef59e4995e3d10ba9b68535c9d',resourceRelease:'current-20261102'},resources:17,nodes:719,wrongSource:true,missingGraphics:true});
});


test('ordinary shared host mounts the installed read-only panel and preserves source and pages',async({page})=>{
  await ordinaryPanelPage(page);
  const result=await page.evaluate(async()=>{
    const h=await window.createOrdinaryPanelHarness();
    try{
      const acquired=await h.acquire(),view=h.mount();
      while(!document.querySelector('.live-device-view')&&!h.errors.length)await new Promise(resolve=>setTimeout(resolve,10));
      if(h.errors.length)throw Error(h.errors.join('; '));
      const element=document.querySelector('.live-device-view'),buttons=[...element.querySelectorAll('button')];
      const mpe=buttons.find(button=>button.textContent==='MPE');
      for(const button of element.querySelectorAll('.live-device-finger')){button.click();if(mpe.checkVisibility())break;}
      mpe.click();
      h.publish(patch=>{patch.nodes[0].params.state.values[26]=.75;});
      const inputs=[...element.querySelectorAll('.live-device-control input,.live-device-control select,.live-device-control button')];
      const handles=[...element.querySelectorAll('.live-envelope-editor [role=slider]')];
      for(const input of [...inputs,...handles]){
        if(input.tagName==='INPUT')input.value='1';
        for(const type of ['input','change','click'])input.dispatchEvent(new Event(type,{bubbles:true}));
        input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}));
        for(const type of ['pointerdown','pointermove','pointerup'])input.dispatchEvent(new PointerEvent(type,{pointerId:1,clientX:30,clientY:30,bubbles:true}));
      }
      await Promise.resolve();
      return{documents:acquired.resources.layout.documents.length,nodes:acquired.resources.layout.nodeCount,
        identity:acquired.resources.identity,raw194:h.controller.readLiveSource(7).expected.state.values[194],
        sourceBalance:acquired.bindings.snapshot().values.NoiseBalance,mpeSelected:mpe.getAttribute('aria-checked'),
        sameElement:document.querySelector('.live-device-view')===element,inputs:inputs.length,handles:handles.length,
        enabled:inputs.filter(input=>!input.disabled).length+handles.filter(handle=>handle.getAttribute('aria-disabled')!=='true').length,
        draft:view.hasDraft(),errors:h.errors,writes:h.calls.filter(call=>!['document_current','live_device_resource_pack','live_device_parameters'].includes(call.name))};
    }finally{await h.dispose();}
  });
  expect(result).toMatchObject({documents:17,nodes:719,raw194:12.1,sourceBalance:.25,mpeSelected:'true',sameElement:true,enabled:0,draft:false,errors:[],writes:[]});
  expect(result.inputs).toBeGreaterThan(100);expect(result.handles).toBeGreaterThan(0);
  expect(result.identity.resourceRelease).toBe('current-20261102');
});

test('ordinary panel disconnect and reacquire retain the 250ms observation bound',async({page})=>{
  await ordinaryPanelPage(page);
  const result=await page.evaluate(async()=>{
    const h=await window.createOrdinaryPanelHarness();
    try{
      const first=await h.acquire();first.bindings.disconnect();
      const second=await h.acquire();second.bindings.disconnect();
      const calls=h.calls.filter(call=>call.name==='live_device_parameters');
      return{reads:calls.length,interval:calls[1].at-calls[0].at};
    }finally{await h.dispose();}
  });
  expect(result.reads).toBe(2);expect(result.interval).toBeGreaterThanOrEqual(250);
});

test('ordinary host disposal cancels a pending observation delay',async({page})=>{
  await ordinaryPanelPage(page);
  const result=await page.evaluate(async()=>{
    const h=await window.createOrdinaryPanelHarness();
    try{
      const first=await h.acquire();first.bindings.disconnect();
      h.publish(patch=>{patch.nodes[0].params.state.values[26]=.75;});
      const pending=h.acquire().then(()=>({accepted:true}),error=>({error:error.message}));
      await new Promise(resolve=>setTimeout(resolve,10));h.host.dispose();
      const reply=await Promise.race([pending,new Promise(resolve=>setTimeout(()=>resolve({timeout:true}),80))]);
      await new Promise(resolve=>setTimeout(resolve,275));
      return{...reply,reads:h.calls.filter(call=>call.name==='live_device_parameters').length};
    }finally{await h.dispose();}
  });
  expect(result.timeout).toBeUndefined();expect(result.accepted).toBeUndefined();
  expect(result.error).toMatch(/disconnect|scope|disposed/i);expect(result.reads).toBe(1);
});

for(const change of ['source','deletion','disposal'])test(`ordinary acquisition discards native replies after ${change}`,async({page})=>{
  await ordinaryPanelPage(page);
  const result=await page.evaluate(async change=>{
    const h=await window.createOrdinaryPanelHarness();let resolve,started=false;
    const gate=new Promise(done=>{resolve=done;}),catalog=h.catalog();
    h.hook=name=>{if(name==='live_device_parameters'){started=true;return gate;}};
    try{
      const pending=h.acquire().then(()=>({accepted:true}),error=>({error:error.message}));
      while(!started)await new Promise(done=>setTimeout(done,10));
      if(change==='disposal')h.host.dispose();
      else h.publish(patch=>{if(change==='source')patch.nodes[0].params.state.values[194]=12.2;else{patch.nodes=[];patch.presentation=null;}});
      resolve(catalog);return await pending;
    }finally{resolve(catalog);await h.dispose();}
  },change);
  expect(result.accepted).toBeUndefined();expect(result.error).toMatch(/changed|unavailable|disconnect|scope/i);
});
