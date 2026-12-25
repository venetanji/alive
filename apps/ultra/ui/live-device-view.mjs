import {createDial,createNumber,createToggle,createMenu,createRadioGroup} from './live-controls.mjs';
import {propertyPoint,propertyValue as value} from './live-device-layout.mjs';
import {createLiveEnvelopeEditor} from './live-envelope-editor.mjs';
import {createLiveDeviceRaster,decodeLiveRasterPNG} from './live-device-raster.mjs';
import {assertLiveResourcePair} from './live-resource-pack.mjs';

const continuous=new Set(['LoadableCombiSliderSmall','LoadableSliderEditField','LoadableBipolSliderEditField','LoadableDisplayStyleEditField']);
const toggles=new Set(['LoadableCheckControlText','LoadableDisplayCheckControl','RadioButtonControlModulated','LoadableAnimationButtonControl']);
const menus=new Set(['LoadableChooserControl','LoadableDisplayChooser']);
const containers=new Set(['LoadableView','EmbeddedLoadableView','VoidView','HorizBoxView','VertBoxView','BorderLayoutView','BorderedCellView','ExpandableCellView','CardView','FingerView','SplashCellView','StackView','GridLayoutView','ControlManager','']);
const colorTokens=new Map([['RetroDisplayBackground','--live-well'],['RetroDisplayForeground2','--live-accent'],['RetroDisplayForegroundDisabled','--live-muted'],['RetroDisplayBackgroundLine','--live-edge']]);
// These aliases are established by the retained/current resource XML comparison.
const borderColors=new Map([['56','Black'],['63','RetroDisplayForegroundDisabled']]);
const cornerColors=new Map([['1','UseBackground']]);
const analogModuleNames=['Osc 1','Osc 2','Filter 1','Filter 2','Amp 1','Amp 2','LFO','Global'];
const key=connection=>JSON.stringify([connection?.scope??[],connection?.expression??'']);
const make=(doc,tag,cls,text)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const visibilityReference=node=>{
  const expression=node.properties.ShowWhen;if(expression?.tag!=='ViewExpressionProperty')return null;
  const match=String(expression.attributes.Value).trim().match(/^(!?)\s*([A-Za-z_]\w*(?:\[\d+\])?(?:\.[A-Za-z_]\w*(?:\[\d+\])?)*)$/);
  return match?{name:match[2],negated:!!match[1]}:null;
};
function electricSchematicLayers(node){
  if(node.className!=='BorderedCellView'||node.children.length!==1)return null;
  const stack=node.children[0];if(stack.className!=='StackView'||stack.children.length!==3)return null;
  const [clickMap,base,mask]=stack.children,nodes=[node,stack,clickMap,base,mask];
  if(nodes.some(n=>n.resource!=='Devices/LoungeLizard/Contents.xml'||n.embedded||n.connection||['Position','HorizResizePolicy','VertResizePolicy','DefaultHorizResizePolicy'].some(p=>n.properties[p])))return null;
  const size=(n,x,y)=>{const point=propertyPoint(n,'Size');return point?.x===x&&point.y===y;};
  const border=node.properties.Border,b=border?.attributes;
  if(!size(node,106,98)||!size(stack,106,95)||value(node,'BackgroundColor')!=='RetroDisplayBackground'||value(node,'IsHorizExpandable')!=='false'||value(node,'IsVertExpandable')!=='false')return null;
  if(!b||!['Left','Right','Top','Bottom'].every(p=>b[p]==='0')||b.ColorString!=='Black'||b.CornerColorString!=='UseBackground'||b.RoundedCornerSize!=='2'||b.RoundedCorners!=='5'||b.EdgesToDraw!=='15'
    ||border.children?.length!==1||border.children[0].tag!=='BorderType'||border.children[0].attributes.Value!=='4')return null;
  if(clickMap.className!=='ClickMapView'||!size(clickMap,106,98)||value(clickMap,'ViewId')!=='DeviceSchemaClickMap')return null;
  if(base.className!=='BitmapView'||!size(base,90,90)||value(base,'BitmapName')!=='Devices/Electric/DeviceSchemaBase.png')return null;
  if(mask.className!=='LoadableAnimationView'||!size(mask,90,90)||value(mask,'ViewId')!=='DeviceSchemaAnimation'||value(mask,'AnimationName')!=='Devices/Electric/DeviceSchema00.png'
    ||value(mask,'BitmapColor')!=='RetroDisplayForeground2'||value(mask,'BackgroundColor')!=='Transparent'||[clickMap,base,mask].some(n=>n.children.length))return null;
  return [base,mask];
}

export function createLiveDeviceView(doc,{layout,gui=null,graphics=null,electricSchematicFamily='normal',isCurrent=()=>true,exposePages=false,resolveBinding=()=>null,evaluateExpression=null,onError=()=>{}}={}){
  let disposed=false,raster=null,tintContext=null;const cleanup=[],refreshers=[],drafts=[],cards=new Map(),fingers=[],selectors=[],schematics=[],artwork=[],unsupported=new Set(),borders=[],unsupportedProperties=[],centeredSchematicLayers=new WeakSet();let unresolved=0,controls=0;
  const textMeasure=doc.createElement('canvas').getContext('2d');if(textMeasure)textMeasure.font='11px "Liberation Sans"';
  const guard=fn=>(...args)=>{if(disposed)return false;try{const result=fn?.(...args);if(result?.then)result.catch(onError);return result;}catch(e){onError(e);return false;}};
  const label=node=>node.text('Label')||node.text('Text')||node.text('TrueText')||node.text('InfoTextHeader').replace(/^@/,'')||node.connection?.expression||node.className;
  // These are reference diagrams. The host does not yet bind the routing commands.
  function routingDiagram(button, node){
    const name = value(node,'AnimationName');
    const match = /^Analog(Dual|Parallel|Single|Serial)00\.png$/.exec(name);
    if(!match || node.resource!=='Devices/UltraAnalog/GlobalDetail.xml')return;
    button.textContent=match[1];
    button.setAttribute('aria-label',match[1]+' routing');
    button.title=match[1]+' routing is unavailable';
    if(!graphics || !gui)return;
    // The standard 44 x 23 RGBA icons match the button exactly. Large uses a
    // different indexed format. The normal artwork lives in the pack root.
    assertLiveResourcePair(gui,graphics);
    const abort=new AbortController();cleanup.push(()=>abort.abort());
    decodeLiveRasterPNG(graphics.read(name),{signal:abort.signal}).then(image=>{
      if(disposed || !isCurrent() || image.width!==44 || image.height!==23)return;
      const canvas=doc.createElement('canvas');
      canvas.width=image.width;canvas.height=image.height;canvas.setAttribute('aria-hidden','true');
      const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(image.width,image.height);
      pixels.data.set(image.copyPixels());ctx.putImageData(pixels,0,0);
      button.classList.add('analog-routing');button.replaceChildren(canvas);
    }).catch(error=>{if(!disposed&&isCurrent())onError(error);});
  }
  function rasterOwner(){
    if(!['normal','large'].includes(electricSchematicFamily))throw Error('Electric schematic: unsupported explicit artwork family.');
    if(!raster){
      raster=createLiveDeviceRaster(gui,graphics);
      raster.selectFamily(`Devices/Electric${electricSchematicFamily==='large'?'/Large':''}`);cleanup.push(()=>raster.dispose());
    }
    return raster;
  }
  function tintColor(element,node){
    const token=colorTokens.get(value(node,'BitmapColor'));
    const css=token&&doc.defaultView?.getComputedStyle(element).getPropertyValue(token).trim();
    if(!css)throw Error('Electric schematic: artwork theme color is unavailable.');
    if(!tintContext){const canvas=doc.createElement('canvas');canvas.width=canvas.height=1;tintContext=canvas.getContext('2d');cleanup.push(()=>{canvas.width=canvas.height=0;tintContext=null;});}
    if(!tintContext)throw Error('Electric schematic: canvas drawing is unavailable.');
    // Invalid CSS colors preserve fillStyle; two sentinels distinguish rejection.
    tintContext.fillStyle='#010203';tintContext.fillStyle=css;const first=tintContext.fillStyle;
    tintContext.fillStyle='#040506';tintContext.fillStyle=css;
    if(first!==tintContext.fillStyle)throw Error('Electric schematic: artwork theme color is invalid.');
    tintContext.clearRect(0,0,1,1);tintContext.fillRect(0,0,1,1);
    return [...tintContext.getImageData(0,0,1,1).data];
  }
  function mountSchematicLayer(element,node,mask){
    const family=`Devices/Electric${electricSchematicFamily==='large'?'/Large':''}`,mode=mask?'coverage':'rgba';
    const record={resource:node.resource,id:node.id,scope:[...node.scope],family,mode,status:'loading',path:null,error:null};artwork.push(record);
    const identity={resource:node.resource,id:node.id,scope:[...node.scope]},centered=centeredSchematicLayers.has(node);
    unsupportedProperties.push({...identity,property:'Artwork.Placement',status:centered?'inferred':'unknown',reason:centered?'Aggregate cell-relative origin (8,4) inferred from original Electric at one recorded display configuration.':'Provisional XML origin; native parent alignment remains unqualified.'});
    for(const [property,reason]of [
      ['Artwork.DpiFamily','Runtime raster-family selection and automatic DPI policy remain unqualified; explicit family retained.'],
      ['Artwork.Resampling','Native resampling, pixel rounding and color handling remain unqualified.'],
      ['Artwork.NativeLayout','Native StackView origin, assigned dimensions and allocator decomposition remain unqualified.'],
      ['Artwork.OtherScales','Artwork placement at other original-host display scales remains unqualified.'],
    ])unsupportedProperties.push({...identity,property,reason});
    let frame=0,serial=0,desired=null,canvas=null;
    const paint=()=>{
      if(disposed||!isCurrent())return;
      const name=mask?`DeviceSchema0${frame}.png`:'DeviceSchemaBase.png',path=`${family}/${name}`;
      let owner;
      try{owner=rasterOwner();}catch(error){unavailable(error,path);return;}
      let tint;
      // Resolve inherited theme values after mounting, including an initial async load.
      try{tint=mask&&element.isConnected?tintColor(element,node):null;}catch(error){unavailable(error,path);return;}
      const renderKey=JSON.stringify([path,tint]);if(desired===renderKey)return;desired=renderKey;
      const ticket=++serial;element.dataset.artworkPath=path;element.dataset.artworkState='loading';record.path=path;record.status='loading';
      if(canvas)canvas.width=canvas.height=0;
      owner.load(name,{mode}).then(image=>{
        if(disposed||ticket!==serial||!isCurrent())return;
        const expected=electricSchematicFamily==='large'?180:90;
        if(image.width!==expected||image.height!==expected)throw Error('Electric schematic: artwork dimensions do not match the selected family.');
        const currentTint=mask?tintColor(element,node):null,source=mask?image.tint(currentTint):image;
        if(!canvas){canvas=make(doc,'canvas');canvas.setAttribute('aria-hidden','true');Object.assign(canvas.style,{display:'block',width:'100%',height:'100%',pointerEvents:'none'});}
        canvas.width=source.width;canvas.height=source.height;
        const context=canvas.getContext('2d');if(!context)throw Error('Electric schematic: canvas drawing is unavailable.');
        const pixels=context.createImageData(source.width,source.height);pixels.data.set(source.copyPixels());
        element.replaceChildren(canvas);context.putImageData(pixels,0,0);
        element.classList.remove('live-device-unimplemented');element.removeAttribute('title');element.dataset.artworkState='ready';
        record.status='ready';record.error=null;desired=JSON.stringify([path,currentTint]);
      }).catch(error=>{if(!disposed&&ticket===serial&&isCurrent())unavailable(error,path);});
    };
    function unavailable(error,path){
      const message=String(error.message??error);if(record.status==='unavailable'&&record.error===message&&record.path===path)return;
      serial++;desired=null;if(canvas)canvas.width=canvas.height=0;
      element.dataset.artworkPath=path;element.dataset.artworkState='unavailable';element.classList.add('live-device-unimplemented');
      element.replaceChildren(make(doc,'span','','Schematic artwork unavailable'));element.title=message;
      record.path=path;record.status='unavailable';record.error=message;onError(error);
    }
    element.style.pointerEvents='none';
    if(mask)schematics.push({group:key({scope:node.scope,expression:'SelectedFinger'}),select(index){if(Number.isInteger(index)&&index>=0&&index<=3&&index!==frame){frame=index;desired=null;paint();}}});
    refreshers.push(paint);cleanup.push(()=>{serial++;if(canvas)canvas.width=canvas.height=0;});
  }
  function render(node,ancestorExpressions=[],naturalText=false){
    const type=node.className,e=make(doc,'div','live-device-node');e.dataset.viewClass=type;
    // The evidence qualifies this aggregate cell relation, not generic Stack allocation.
    for(const layer of electricSchematicLayers(node)??[])centeredSchematicLayers.add(layer);
    const poti=node.children[0],potiSize=poti?.className==='ModulatedPoti'?propertyPoint(poti,'Size'):null;
    const combi=type==='LoadableCombiSlider'&&node.children.length===1&&poti.id==='Slider'&&!poti.connection&&!poti.embedded&&!poti.children.length
      &&Object.keys(poti.properties).every(name=>name==='Size'||name==='BackgroundColor')&&potiSize?.x>0&&potiSize.x<=64&&potiSize.y>0&&potiSize.y<=64;
    const buttonSize=type==='RadioButtonControlManager'?propertyPoint(node,'ButtonSize'):null;
    const pickupRadio=type==='RadioButtonControlManager'&&node.resource==='Devices/LoungeLizard/Contents.xml'&&node.connection?.expression==='PickupModel.Current'
      &&!node.children.length&&value(node,'IsVertical')==='true'&&buttonSize?.x>0&&buttonSize.x<=64&&buttonSize.y>0&&buttonSize.y<=64;
    const color=name=>{const token=colorTokens.get(value(node,name));return token?`var(${token})`:null;};
    const background=color('BackgroundColor'),foreground=color('TextColor'),controlInk=color('Color')??color('Color Scheme');
    if(background)e.style.backgroundColor=background;if(foreground)e.style.color=foreground;
    if(controlInk)e.style.setProperty('--live-device-control-ink',controlInk);
    const viewId=value(node,'ViewId');if(viewId)e.dataset.viewId=viewId;
    if(node.connection)e.dataset.binding=key(node.connection);
    const ownExpressions=Object.entries(node.properties).filter(([name,p])=>p.tag==='ViewExpressionProperty'&&name!=='IndexExpression').map(([name,p])=>({name,value:p.attributes.Value,scope:node.scope,resource:node.resource,connection:node.connection}));
    const stateExpressions=[...ancestorExpressions,...ownExpressions];
    let children=node.embedded?[node.embedded]:node.children;
    // The child supplies the composite's dial geometry, not another parameter.
    if(combi)children=[];
    if(type==='GridLayoutView')children=node.children.find(n=>n.id==='ViewChildren')?.children??[];
    const horizontal=type==='HorizBoxView',vertical=type==='VertBoxView';
    const compactToolbar=horizontal&&children.some(child=>child.className==='RadioButtonControlModulated'&&child.connection?.expression==='ExponentialSlope');
    let childViews=children.map(child=>render(child,stateExpressions,compactToolbar)),width=0,height=0,fitWidth=null;
    if(horizontal||vertical){
      const slots=[];
      for(let i=0;i<childViews.length;i++){
        const first=childViews[i],second=childViews[i+1],a=visibilityReference(first.node),b=second&&visibilityReference(second.node);
        if(!a||!b||a.name!==b.name||a.negated===b.negated||first.node.resource!==second.node.resource||JSON.stringify(first.node.scope)!==JSON.stringify(second.node.scope)){slots.push(first);continue;}
        // Exact complementary references are alternate drawings of one native box slot.
        const element=make(doc,'div','live-device-node live-device-choice'),width=Math.max(first.width,second.width),height=Math.max(first.height,second.height);
        element.style.width=width+'px';element.style.height=height+'px';
        for(const variant of [first,second]){variant.element.style.position='absolute';variant.element.style.left='0';variant.element.style.top='0';element.append(variant.element);}
        slots.push({element,width,height,node:first.node,fitWidth:null});i++;
      }
      childViews=slots;
    }
    if(type==='GridLayoutView'){
      const cells=childViews.map(c=>{const at=propertyPoint(c.node,'GridPosition')??{x:0,y:0},span=propertyPoint(c.node,'GridSize')??{x:1,y:1};
        if(![at.x,at.y,span.x,span.y].every(Number.isInteger)||at.x<0||at.y<0||span.x<1||span.y<1||at.x+span.x>64||at.y+span.y>64)throw Error('Live device layout: invalid grid coordinates.');
        return{...c,at,span};
      });
      const columns=node.children.find(n=>n.id==='Columns'),rows=node.children.find(n=>n.id==='Rows');
      const gap=n=>Math.min(64,Math.max(0,Number(n?value(n,'Gap','0'):0)||0)),gx=gap(columns),gy=gap(rows);
      const widths=Array(Math.max(0,...cells.map(c=>c.at.x+c.span.x))).fill(0),heights=Array(Math.max(0,...cells.map(c=>c.at.y+c.span.y))).fill(0);
      for(const c of cells){for(let x=c.at.x;x<c.at.x+c.span.x;x++)widths[x]=Math.max(widths[x],(c.width-gx*(c.span.x-1))/c.span.x);for(let y=c.at.y;y<c.at.y+c.span.y;y++)heights[y]=Math.max(heights[y],(c.height-gy*(c.span.y-1))/c.span.y);}
      if(columns&&value(columns,'TryKeepSameLength')==='true')widths.fill(Math.max(0,...widths));
      if(rows&&value(rows,'TryKeepSameLength')==='true')heights.fill(Math.max(0,...heights));
      const before=(tracks,end,g)=>tracks.slice(0,end).reduce((a,b)=>a+b,0)+g*end;
      const positionCells=()=>{for(const c of cells){c.element.style.position='absolute';c.element.style.left=before(widths,c.at.x,gx)+'px';c.element.style.top=before(heights,c.at.y,gy)+'px';
        const available=widths.slice(c.at.x,c.at.x+c.span.x).reduce((a,b)=>a+b,0)+gx*(c.span.x-1);
        const numericField=continuous.has(c.node.className)&&c.node.className!=='LoadableCombiSliderSmall';
        if(numericField||c.width>available){if(c.fitWidth)c.fitWidth(available);else c.element.style.width=available+'px';}
      }};
      positionCells();
      width=widths.reduce((a,b)=>a+b,0)+gx*Math.max(0,widths.length-1);height=heights.reduce((a,b)=>a+b,0)+gy*Math.max(0,heights.length-1);
      fitWidth=available=>{const ratio=Math.max(0,available-gx*Math.max(0,widths.length-1))/widths.reduce((a,b)=>a+b,0);for(let i=0;i<widths.length;i++)widths[i]*=ratio;positionCells();};
    }else if(horizontal||vertical){
      e.classList.add(horizontal?'live-device-horizontal':'live-device-vertical');
      const gap=Math.min(64,Math.max(0,Number(value(node,'Gap','0'))||0));e.style.gap=gap+'px';
      width=horizontal?childViews.reduce((n,c)=>n+c.width,0)+gap*Math.max(0,childViews.length-1):Math.max(0,...childViews.map(c=>c.width));
      height=vertical?childViews.reduce((n,c)=>n+c.height,0)+gap*Math.max(0,childViews.length-1):Math.max(0,...childViews.map(c=>c.height));
      const flexible=childViews.filter(c=>c.fitWidth);
      if(flexible.length)fitWidth=available=>{
        if(vertical){for(const c of flexible)c.fitWidth(Math.min(c.width,available));}
        else{const excess=Math.max(0,width-available),total=flexible.reduce((sum,c)=>sum+c.width,0);for(const c of flexible)c.fitWidth(Math.max(0,c.width-excess*c.width/total));}
      };
    }else{
      width=Math.max(0,...childViews.map(c=>c.width+(propertyPoint(c.node,'Position')?.x??0)));
      height=Math.max(0,...childViews.map(c=>c.height+(propertyPoint(c.node,'Position')?.y??0)));
    }
    for(const c of childViews){
      if(type==='VoidView'||type==='CardView'||type==='StackView'||type==='ControlManager'){
        const point=centeredSchematicLayers.has(c.node)?{x:8,y:4}:propertyPoint(c.node,'Position')??{x:0,y:0};c.element.style.position='absolute';c.element.style.left=point.x+'px';c.element.style.top=point.y+'px';
      }
      e.append(c.element);
    }
    if(type==='CardView'&&node.connection){
      const group=key(node.connection),initial=Math.max(0,children.findIndex(n=>value(n,'IsVisible')!=='false'));
      const select=index=>{childViews.forEach((c,i)=>{c.element.dataset.cardSelected=String(i===index);c.element.hidden=i!==index;});};select(initial);
      if(!cards.has(group))cards.set(group,[]);cards.get(group).push({select,count:children.length,initial});
    }
    if(type==='FingerView'&&node.connection){
      const index=Number(value(node,'IndexExpression','-1'));
      if(Number.isInteger(index)&&index>=0){
        const title=e.querySelector('[data-view-class=TextField]')?.textContent.trim()||viewId||`Module ${index+1}`;
        const button=make(doc,'button','live-device-finger',title);button.type='button';
        button.setAttribute('aria-label',`Show ${title} details`);e.prepend(button);
        e.classList.add('live-device-module');
        fingers.push({button,element:e,group:key(node.connection),index,title,node});
      }
    }
    if(continuous.has(type)||toggles.has(type)||menus.has(type)||combi||pickupRadio){
      controls++;e.classList.add('live-device-control');
      const binding=node.connection?resolveBinding(node.connection,node,{stateExpressions}):null;
      if(binding?.displayValue)e.dataset.parameter=binding.bindingId;
      const verified=binding?.verified===true&&(!stateExpressions.length||binding.handlesExpressions===true);
      const read=()=>binding?.getState?.()??{enabled:verified,known:verified,value:binding?.value,initial:binding?.value};
      let state=read(),enabled=verified&&state.enabled;
      const title=combi?node.text('Name')||label(node):label(node),numeric=continuous.has(type)||combi;
      const validRange=Number.isFinite(binding?.min)&&Number.isFinite(binding?.max)&&binding.min<binding.max;
      const validOptions=Array.isArray(binding?.options)&&binding.options.length>0;
      const pickupOptions=pickupRadio&&validOptions&&binding.options.length===2&&binding.options.every((option,index)=>option?.label===['R','W'][index]&&Object.hasOwn(option,'value'));
      let control;
      const change=guard(v=>enabled&&(!binding?.allowUnknown||v!=='')&&binding.onChange?.(v));
      if(type==='LoadableCombiSliderSmall'||combi){
        control=createDial(doc,{label:title,min:validRange?binding.min:0,max:validRange?binding.max:1,value:state.known?state.value:0,step:validRange?binding.step??'any':'any',unit:binding?.unit??'',display:binding?.display,disabled:!enabled,drag:exposePages,onInput:guard(v=>enabled&&binding.onInput?.(v)),onChange:change,onCancel:guard(v=>binding.onCancel?.(v))});
        if(combi){
          e.classList.add('live-device-combi');e.style.setProperty('--live-device-dial-width',potiSize.x+'px');e.style.setProperty('--live-device-dial-height',potiSize.y+'px');
          width=Math.max(width,potiSize.x);height=Math.max(height,11+potiSize.y+10);
          if(!verified)unsupportedProperties.push({resource:node.resource,id:node.id,scope:[...node.scope],property:'Dial.Position',reason:'Model-to-dial position is unqualified; indicator hidden.'});
        }
      }else if(pickupRadio){
        // The capture establishes labels/order; values require explicit binding options.
        control=createRadioGroup(doc,{label:'Pickup type',options:pickupOptions?binding.options:[{value:'R',label:'R'},{value:'W',label:'W'}],value:pickupOptions&&state.known?state.value:undefined,vertical:true,disabled:!enabled||!pickupOptions,onChange:change});
        e.classList.add('live-device-pickup-type');e.style.setProperty('--live-device-radio-width',buttonSize.x+'px');e.style.setProperty('--live-device-radio-height',buttonSize.y+'px');
        width=Math.max(width,buttonSize.x);height=Math.max(height,buttonSize.y*2+2);
        if(!pickupOptions)unsupportedProperties.push({resource:node.resource,id:node.id,scope:[...node.scope],property:'Radio.Options',reason:'R/W labels and order are observed; model values and selection are unqualified.'});
      }else if(numeric){control=createNumber(doc,{label:title,min:validRange?binding.min:undefined,max:validRange?binding.max:undefined,value:state.known?state.value:0,step:binding?.step??'any',display:binding?.display,disabled:!enabled,drag:exposePages,onInput:guard(v=>enabled&&binding.onInput?.(v)),onChange:change,onCancel:guard(v=>binding.onCancel?.(v))});}
      else if(type==='RadioButtonControlModulated'&&node.text('FalseText')&&node.text('TrueText')){control=createRadioGroup(doc,{label:title,options:[{value:0,label:node.text('FalseText')},{value:1,label:node.text('TrueText')}],value:Number(!!state.value),disabled:!enabled,onChange:change});}
      else if(type==='RadioButtonControlModulated'&&node.connection?.expression.endsWith('LFOSyncToggle')){
        control=createRadioGroup(doc,{label:title,options:[{value:0,label:'Hz'},{value:1,label:'Tempo sync'}],value:Number(!!state.value),vertical:true,disabled:!enabled,onChange:change});
        const sync=control.element.lastElementChild,note=doc.createElementNS('http://www.w3.org/2000/svg','svg'),path=doc.createElementNS('http://www.w3.org/2000/svg','path');
        note.setAttribute('viewBox','0 0 12 12');note.setAttribute('aria-hidden','true');path.setAttribute('d','M7 1v7.3a2 1.4 0 1 1-1-1.2V1zm0 0c0 2 3 1.4 3 4H9C9 3.5 7 3.8 7 2Z');path.setAttribute('fill','currentColor');note.append(path);sync.replaceChildren(note);
      }
      else if(toggles.has(type)){
        const small=propertyPoint(node,'Size'),checkbox=!node.text('TrueText')&&small?.x<=14&&small?.y<=14;
        control=createToggle(doc,{label:checkbox?'':node.text('TrueText')||title,checked:state.known?!!state.value:false,disabled:!enabled,onChange:change});
        if(type==='LoadableAnimationButtonControl'&&!verified)routingDiagram(control.element,node);
        if(checkbox){control.element.setAttribute('aria-label',title);control.element.classList.add('live-device-checkbox');}
      }
      else control=createMenu(doc,{label:title,options:validOptions?(binding.allowUnknown?[{value:'',label:binding.unknownLabel,disabled:true},...binding.options]:binding.options):['--'],value:state.known?state.value:binding?.allowUnknown?'':'--',disabled:!enabled,onChange:change});
      if(binding?.displayValue){
        const name=binding.accessibleName??title;
        (control.input??control.element).setAttribute('aria-label',name);
        control.number?.setAttribute('aria-label',`${name} value`);
      }
      if(!verified)unresolved++;
      const refresh=()=>{
        state=read();enabled=verified&&state.enabled;
        if(numeric)enabled=enabled&&validRange&&Number.isFinite(state.value)&&state.value>=binding.min&&state.value<=binding.max;
        if(menus.has(type))enabled=enabled&&validOptions;
        if(pickupRadio)enabled=enabled&&pickupOptions;
        if(control.setDisabled)control.setDisabled(!enabled);else (control.input??control.element).disabled=!enabled;
        e.classList.toggle('live-device-unresolved',!state.known);
        e.classList.toggle('live-device-pending',!!state.pending);
        if(binding?.contextualHelp===true){
          e.removeAttribute('title');
          control.element.setAttribute('data-help-live','');
          const label=binding.accessibleName??title;
          const help=state.known?`${label}: ${binding.display.format(state.value)}.${binding.hint?` ${binding.hint}.`:''}`:`${label}: state unavailable.`;
          if(control.element.getAttribute('data-help')!==help)control.element.setAttribute('data-help',help);
        }else e.title=!verified?`${title}: mapping or conversion is unresolved.`:!state.known?`${title}: start audio to connect.`:binding?.display?.format?`${title}: ${binding.display.format(state.value)}`:binding?.unit?title:`${title}: native parameter scale ${binding.min} to ${binding.max}.`;
        if(binding?.displayValue&&state.unavailableReason)e.title=state.unavailableReason;
        if(state.known){control.update(state.value);control.setDefaultValue?.(state.initial);}
        else{
          if(menus.has(type)&&binding?.allowUnknown)control.update('');
          if(control.number&&!control.hasDraft?.())control.number.value='';
          else if(numeric&&!control.hasDraft?.()){control.input.value='';control.input.placeholder='--';}
          if(control.input?.type==='range')control.input.setAttribute('aria-valuetext','Unresolved model binding');
        }
        if(pickupRadio&&!pickupOptions)control.update(undefined);
        if(combi){
          const positionKnown=verified&&validRange&&state.known&&Number.isFinite(state.value)&&state.value>=binding.min&&state.value<=binding.max;
          e.classList.toggle('live-device-position-unresolved',!positionKnown);
          if(!positionKnown)control.input.setAttribute('aria-valuetext','Unresolved dial position');
          if(!verified){
            control.number.removeAttribute('aria-valuenow');
            if(typeof binding?.display?.format!=='function'||typeof binding?.display?.parse!=='function'){control.number.value='';control.number.placeholder='--';}
          }
        }
      };
      refreshers.push(refresh);refresh();
      e.append(control.element);cleanup.push(()=>control.dispose?.());drafts.push(()=>control.hasDraft?.()??false);
    }else if(type==='AnalogAdsrEnvelopeDisplay'||type==='AnalogPitchEnvelopeDisplay'){
      const pitch=type==='AnalogPitchEnvelopeDisplay',names=pitch?{Initial:'OscillatorEnvAmount',Time:'OscillatorEnvTime'}:Object.fromEntries(['AttackTime','DecayTime','SustainLevel','SustainTime','ReleaseTime','ExponentialSlope','Loop','FreeRun'].map(name=>[name,name]));
      const scope=node.connection&&node.connection.expression!=='doc'?[...node.scope,node.connection.expression]:node.scope;
      const bindings=Object.fromEntries(Object.entries(names).map(([name,expression])=>[name,resolveBinding({scope,expression,resource:node.resource},node,{stateExpressions})]));
      const graph=createLiveEnvelopeEditor(doc,{kind:pitch?'pitch':'adsr',bindings,onError});
      e.append(graph.element);refreshers.push(graph.refresh);cleanup.push(graph.dispose);drafts.push(graph.hasDraft);
    }else if(type==='RadioButtonControlManager'&&node.resource==='Devices/UltraAnalog/GlobalDetail.xml'&&node.connection?.expression==='SelectedGlobalMpeFinger'){
      const group=key(node.connection),control=createRadioGroup(doc,{label:'Global details',options:[{value:0,label:'Global'},{value:1,label:'MPE'}],value:0,onChange:index=>selectPage(group,index)});
      e.classList.add('live-device-navigation');e.append(control.element);selectors.push({group,control});cleanup.push(control.dispose);
    }else if(type==='TextField'){e.classList.add('live-device-text');e.textContent=node.text('Text');width=width||Math.ceil(textMeasure?.measureText(e.textContent).width??e.textContent.length*6);height=height||11;}
    else if(type==='SeparatorView')e.classList.add('live-device-separator');
    else if(node.resource==='Devices/LoungeLizard/Contents.xml'&&(
      type==='BitmapView'&&value(node,'BitmapName')==='Devices/Electric/DeviceSchemaBase.png'||
      type==='LoadableAnimationView'&&viewId==='DeviceSchemaAnimation'&&value(node,'AnimationName')==='Devices/Electric/DeviceSchema00.png'&&value(node,'BitmapColor')==='RetroDisplayForeground2'
    ))mountSchematicLayer(e,node,type==='LoadableAnimationView');
    else if(type==='ClickMapView'&&node.resource==='Devices/LoungeLizard/Contents.xml'&&viewId==='DeviceSchemaClickMap'){
      unsupported.add(type);e.setAttribute('aria-hidden','true');e.style.pointerEvents='none';
      unsupportedProperties.push({resource:node.resource,id:node.id,scope:[...node.scope],property:'ClickMap.Interaction',reason:'Schematic pointer navigation is not implemented; use the existing module navigation.'});
    }else if(type==='BitmapView'){
      const bitmap=value(node,'BitmapName');
      if(bitmap&&graphics?.has(bitmap)&&bitmap.endsWith('.png')){
        const url=URL.createObjectURL(new Blob([graphics.read(bitmap)],{type:'image/png'})),image=make(doc,'img');image.src=url;image.alt='';e.append(image);cleanup.push(()=>URL.revokeObjectURL(url));
      }else{e.classList.add('live-device-unimplemented');e.textContent=bitmap||'Image';unsupported.add(type);}
    }else if(type==='HorizSpacingView'||type==='VertSpacingView'){
      width=type==='HorizSpacingView'?4:0;height=type==='VertSpacingView'?4:0;
    }else if(!containers.has(type)){
      unsupported.add(type);e.classList.add('live-device-unimplemented');e.textContent=type==='RadioButtonControlManager'?'Tabs unavailable':type.replace(/^Analog/,'').replace(/Display$/,'');e.title=`${type}: compiled Live drawing behavior is not implemented.`;
    }
    const borderProperty=node.properties.Border,border=borderProperty?.attributes;
    if(border){
      const identity={resource:node.resource,id:node.id,scope:[...node.scope]},colorValue=border.ColorString??border.ColorName,cornerValue=border.CornerColorString??border.CornerColorName;
      const color=border.ColorString!==undefined?(border.ColorString==='Black'||border.ColorString==='RetroDisplayForegroundDisabled'?border.ColorString:null):borderColors.get(border.ColorName)??null;
      const cornerColor=border.CornerColorString!==undefined?(border.CornerColorString==='UseBackground'?border.CornerColorString:null):cornerColors.get(border.CornerColorName)??null;
      borders.push({...identity,color,cornerColor});
      const unsupportedBorder=(property,value,reason)=>unsupportedProperties.push({...identity,property:`Border.${property}`,value,reason});
      // Serialization equivalence does not qualify native border drawing semantics.
      if(colorValue!==undefined)unsupportedBorder('Color',colorValue,color?'Native border color drawing is unqualified; generic outline retained.':'Unknown border color; generic outline retained.');
      if(cornerValue!==undefined)unsupportedBorder('CornerColor',cornerValue,cornerColor?'Native corner color drawing is unqualified.':'Unknown corner color.');
      for(const name of ['RoundedCorners','EdgesToDraw'])if(border[name]!==undefined)unsupportedBorder(name,border[name],'Native border geometry is unqualified.');
      for(const child of borderProperty.children)if(child.tag==='BorderType')unsupportedBorder('BorderType',child.attributes.Value,'Native border type drawing is unqualified.');
    }
    if(type==='BorderedCellView'){
      e.classList.add('live-device-cell');
      const padding=['Top','Right','Bottom','Left'].map(k=>{
        const requested=Number(border?.[k]),applied=Number.isFinite(requested)?Math.min(64,Math.max(0,requested)):0;
        if(border?.[k]!==undefined&&(!Number.isFinite(requested)||requested!==applied))unsupportedProperties.push({resource:node.resource,id:node.id,scope:[...node.scope],property:`Border.${k}`,value:border[k],applied,reason:'Padding is bounded to finite 0..64 CSS pixels.'});
        return applied;
      });
      e.style.padding=padding.map(n=>n+'px').join(' ');width+=padding[1]+padding[3];height+=padding[0]+padding[2];
    }
    if(!fitWidth&&['LoadableView','EmbeddedLoadableView','BorderedCellView','CardView'].includes(type)){
      const flexible=childViews.filter(c=>c.fitWidth),inset=type==='BorderedCellView'?parseFloat(e.style.paddingLeft)+parseFloat(e.style.paddingRight):0;
      if(flexible.length)fitWidth=available=>{for(const c of flexible)c.fitWidth(Math.max(0,Math.min(c.width,available-inset)));};
    }
    const size=propertyPoint(node,'Size');
    // Box/embedded heights retain preferred content; FixedLength is authoritative.
    width=naturalText&&type==='TextField'?Math.ceil(textMeasure?.measureText(e.textContent).width??e.textContent.length*6):horizontal||vertical?Math.max(size?.x||0,width):size?.x||width;
    height=horizontal||vertical||pickupRadio||type==='EmbeddedLoadableView'?Math.max(size?.y||0,height):size?.y||height;
    if(type==='ControlManager'&&size?.x){for(const c of childViews){const available=size.x-(propertyPoint(c.node,'Position')?.x??0);if(c.fitWidth&&c.width>available)c.fitWidth(available);}}
    for(const [name,dimension]of [['HorizResizePolicy','width'],['VertResizePolicy','height']]){
      // Electric row-title containers use this default when no explicit width policy exists.
      const fallback=type==='BorderLayoutView'&&name==='HorizResizePolicy'?node.properties.DefaultHorizResizePolicy:null;
      const policy=(node.properties[name]??fallback)?.attributes,length=Number(policy?.Value1);
      if(policy?.PolicyName==='FixedLength'&&Number.isFinite(length)&&length>=0&&length<=4096){if(dimension==='width')width=length;else height=length;}
    }
    if(type==='EmbeddedLoadableView'&&size?.x&&fitWidth)fitWidth(width);
    if(type==='EmbeddedLoadableView'&&(size?.x||size?.y))e.style.overflow='auto';
    // A declared zero is the native layout's natural-size request.
    if(!width&&(continuous.has(type)||toggles.has(type)||menus.has(type)))width=40;
    if(!height&&(continuous.has(type)||toggles.has(type)||menus.has(type)))height=type==='LoadableCombiSliderSmall'?36:15;
    if(width)e.style.width=width+'px';if(height)e.style.height=height+'px';
    if(value(node,'IsVisible')==='false')e.hidden=true;
    const visibility=ownExpressions.filter(expression=>expression.name==='ShowWhen');
    if(evaluateExpression&&visibility.length)refreshers.push(()=>{e.hidden=e.dataset.cardSelected==='false'||!visibility.every(expression=>{
      const answer=evaluateExpression(expression,{connection:node.connection});
      return answer===undefined&&exposePages?value(node,'IsVisible')!=='false':!!answer;
    });});
    return{element:e,width,height,node,fitWidth:fitWidth?function(available){fitWidth(available);width=available;this.width=available;e.style.width=available+'px';}:null};
  }
  function selectPage(group,index){
    for(const target of cards.get(group)??[])if(index>=0&&index<target.count)target.select(index);
    for(const finger of fingers)if(finger.group===group){finger.button.setAttribute('aria-pressed',String(finger.index===index));finger.pageButton?.setAttribute('aria-pressed',String(finger.index===index));finger.element.classList.toggle('is-selected',finger.index===index);}
    for(const selector of selectors)if(selector.group===group)selector.control.update(index);
    for(const schematic of schematics)if(schematic.group===group)schematic.select(index);
  }
  const result=render(layout.root),element=make(doc,'div','live-device-view');element.append(result.element);
  const pageNavigation=exposePages?make(doc,'div','alive-analog-modules'):null;
  if(pageNavigation)pageNavigation.setAttribute('aria-label','Analog module pages');
  for(const finger of fingers){
    const targets=cards.get(finger.group)??[];
    const select=()=>selectPage(finger.group,finger.index);
    finger.button.disabled=!targets.length;finger.button.setAttribute('aria-pressed',String(targets.some(t=>t.initial===finger.index)));
    finger.element.classList.toggle('is-selected',targets.some(t=>t.initial===finger.index));
    if(pageNavigation&&targets.length){
      const text=finger.node.resource==='Devices/UltraAnalog/Contents.xml'?analogModuleNames[finger.index]??finger.title:finger.title;
      const button=make(doc,'button','alive-analog-tab',text);button.type='button';
      button.setAttribute('aria-label',`Show ${text} details`);
      button.setAttribute('aria-pressed',String(targets.some(target=>target.initial===finger.index)));
      button.addEventListener('click',select);cleanup.push(()=>button.removeEventListener('click',select));
      finger.pageButton=button;
    }
    finger.button.addEventListener('click',select);cleanup.push(()=>finger.button.removeEventListener('click',select));
    if(targets.length){
      finger.element.addEventListener('pointerdown',select,true);finger.element.addEventListener('focusin',select);
      cleanup.push(()=>{finger.element.removeEventListener('pointerdown',select,true);finger.element.removeEventListener('focusin',select);});
    }
  }
  const globalPage = fingers.find(finger=>finger.pageButton && finger.index===7 &&
    finger.node.resource==='Devices/UltraAnalog/Contents.xml');
  if(globalPage){
    selectPage(globalPage.group,globalPage.index);
    // The inactive splash card is taller than the editor. Fit to the full-height
    // Global strip, keeping the lower oscillator row visible at 100% zoom.
    const height=parseFloat(globalPage.element.style.height);
    if(height>0 && height<result.height){
      result.height=height;
      element.style.height=height+'px';element.style.overflow='clip';
    }
  }
  if(pageNavigation)pageNavigation.append(...fingers.filter(finger=>finger.pageButton).sort((a,b)=>a.index-b.index).map(finger=>finger.pageButton));
  for(const selector of selectors){const targets=cards.get(selector.group)??[];selector.control.setDisabled(!targets.length);selector.control.update(targets[0]?.initial??0);}
  for(const schematic of schematics)schematic.select(cards.get(schematic.group)?.[0]?.initial??0);
  const refresh=()=>{if(!disposed)for(const update of refreshers)update();};refresh();
  return{element,pageNavigation,width:result.width,height:result.height,refresh,hasDraft:()=>drafts.some(read=>read()),report:{controls,unresolved,unsupportedClasses:[...unsupported].sort(),borders,unsupportedProperties,artwork,warnings:layout.warnings},dispose(){if(disposed)return;disposed=true;for(const release of cleanup)release();}};
}
