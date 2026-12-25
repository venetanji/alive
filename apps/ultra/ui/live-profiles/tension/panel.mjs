import {liveEnvelopeGeometry} from '../../live-envelope-editor.mjs';
import {compoundChoices} from '../aas-choices.mjs';
import {createDial, createNumber, createMenu, createToggle} from '../../live-controls.mjs';
import {validateTensionState} from './profile.mjs';
import {tensionGroups} from './factory-state.mjs';
import {encodeAasGroup} from '../aas-encoding.mjs';

// Retain the original four automation keys. New controls use the same model
// groups as preset import, including signed amounts stored in pairs of slots.
export const tensionPanelControls = Object.freeze([
  {key: 'Excitation', index: 38}, {key: 'Brightness', index: 68},
  {key: 'Decay', index: 71}, {key: 'Output', index: 119},
]);
const groups = new Map(tensionGroups.filter(row => row.index < 121).map(row => [row.index, row]));
const writable = new Map([...groups.values()].map(row => [row.model, row]));
for (const {key, index} of tensionPanelControls) writable.set(key, groups.get(index));

function read(values, row) {
  const {index, kind} = row, value = values[index];
  if (kind === 1) return values[index + 1] ? -value : value;
  if (kind === 3) return 2 * value + values[index + 1];
  if (kind === 4) return 1 - value;
  if (kind === 5) return values[row.extraIndex] ? value + 1 : 0;
  if (kind === 6) return Math.round((value - row.offset) / row.multiply);
  return value;
}

export function applyAliveTensionEdit(state, changes) {
  const entries = Object.entries(changes);
  if (!entries.length) return state;
  const next = validateTensionState(state);
  for (const [key, value] of entries) {
    const row = writable.get(key);
    if (!row) throw Error(`Tension parameter ${key} is unavailable for editing.`);
    // Combined choosers use 0 for Off, then one-based options.
    const max = row.kind === 2 ? row.max + 1 : row.max ?? 1;
    if (!Number.isFinite(value) || value < (row.min ?? 0) || value > max ||
        (row.kind >= 2 && !Number.isInteger(value))) throw Error(`Invalid Tension slot ${row.index}.`);
    const edits = row.kind === 2 ? encodeAasGroup(row, value - 1, value > 0) : encodeAasGroup(row, value);
    for (const entry of edits) next.values[entry.index] = entry.value;
  }
  return validateTensionState(next);
}

const percent = {
  min: 0, max: 100, toDisplay: v => v * 100,
  format: v => Math.round(v * 100) + '%',
  parse: text => /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)\s*%?$/.test(text.trim()) ? Number(text.replace('%','')) / 100 : NaN,
};
const bipolar = {...percent, min: -100};
const types = ['Bow', 'Hammer', 'Hammer B', 'Plectrum'];
const choices = new Map([
  [37, types], [114, ['Off','1','2','3','4']], [115, ['XS','S','M','L','XL']],
  [6, ['Off','2','4']], [8, ['High','Low','Last']],
  [85, ['Sine','Tri','Rect','Noise 1','Noise 2']], [91, compoundChoices.FilterType],
  [86, ['Free', ...compoundChoices.LFOSync]],
]);

// Diagrams use normalized control positions, without implying calibrated
// frequencies, timing or a measured transfer function.
function diagram(doc, block, kind, label) {
  const svg = tag => doc.createElementNS('http://www.w3.org/2000/svg', tag);
  const drawing = svg('svg'), line = svg('path'), point = svg('circle');
  drawing.setAttribute('viewBox','0 0 175 65');
  drawing.setAttribute('preserveAspectRatio','none');
  drawing.setAttribute('role','img');
  drawing.setAttribute('aria-label',label);
  drawing.setAttribute('class','ts-diagram');
  point.setAttribute('r','5');
  drawing.append(line);
  if (kind === 'filter') drawing.append(point);
  block.append(drawing);
  let previous;
  return values => {
    const parts = kind === 'env' ? values.slice(108,112) : kind === 'filter'
      ? [read(values,groups.get(91)),values[93],values[100]] : [values[85],values[88],values[86]];
    if (previous && previous.every((v,i)=>v===parts[i])) return;
    previous = parts;
    const [mode,amount,q] = parts;
    if (kind === 'env') {
      const field = position => ({known:true,position,value:position});
      const shape = liveEnvelopeGeometry('adsr',{
        AttackTime:field(parts[0]),DecayTime:field(parts[1]),SustainLevel:field(parts[2]),
        ReleaseTime:field(parts[3]),SustainTime:field(1),ExponentialSlope:field(1),FreeRun:field(0),Loop:field(0),
      });
      line.setAttribute('d', shape.segments.join(' '));
    } else if (kind === 'filter') {
      const x=8+159*amount, y=57-49*q, a=Math.max(0,x-23), b=Math.min(175,x+23);
      point.setAttribute('cx',x); point.setAttribute('cy',y);
      const low=mode<2, high=mode===6||mode===7, notch=mode===4||mode===5;
      const left=low||notch?27:63, right=high||notch?27:63, peak=notch?62:26-22*q;
      line.setAttribute('d',`M0 ${left} H${a} C${x} ${left} ${a} ${peak} ${x} ${peak} S${x} ${right} ${b} ${right} H175`);
    } else {
      const cycles=q ? 1+q/4 : 1+amount*7;
      const sample=i=>Math.sin(21.42*i+1.7)*.8;
      const path=[];
      for(let x=0;x<=175;x++) {
        const t=x*cycles/175, i=Math.floor(t), phase=t-i;
        const wave=mode===0?Math.sin(t*2*Math.PI):mode===1?1-4*Math.abs(phase-.5):
          mode===2?(phase<.5?1:-1):mode===3?sample(i):sample(i)*(1-phase)+sample(i+1)*phase;
        path.push((x?'L':'M')+x+' '+(32-27*wave).toFixed(1));
      }
      line.setAttribute('d',path.join(' '));
    }
  };
}

export function mountTensionPanel({doc, readState, onCommit, onPreview, onCancel, onError}) {
  const make = (tag, cls, text) => {
    const node = doc.createElement(tag); node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const element = make('section','alive-tension-panel');
  element.setAttribute('aria-label','Tension controls');
  const controls = [], tabs = make('div','tension-tabs');
  const string = make('div','tension-string'), global = make('div','tension-global');
  let disposed = false;
  element.append(tabs,string,global);
  const stringTab = make('button','','String'), filterTab = make('button','','Filter/Global');
  tabs.append(stringTab,filterTab);
  function show(filter) {
    string.hidden = filter; global.hidden = !filter;
    stringTab.setAttribute('aria-pressed',String(!filter));
    filterTab.setAttribute('aria-pressed',String(filter));
  }
  stringTab.addEventListener('click',()=>show(false));
  filterTab.addEventListener('click',()=>{show(true);refresh();});
  show(false);

  function error(reason) { if (!disposed) { refresh(); onError?.(reason); } }
  function edit(handler, args, repaint = false) {
    if (disposed) return false;
    try {
      const result = handler?.(...args);
      if (result === false) { queueMicrotask(refresh); return false; }
      Promise.resolve(result).then(repaint ? refresh : undefined,error);
      return true;
    } catch (reason) { error(reason); return false; }
  }

  function section(parent, cls, name) {
    const block = make('section',cls);
    block.setAttribute('aria-label',name);
    parent.append(block);
    return block;
  }
  function control(parent, index, label, kind = 'value', aria) {
    const row = groups.get(index), key = row.model;
    const cell = make('div','ts-'+kind), caption = make('span','ts-caption',label);
    cell.dataset.parameter = key;
    const options = choices.get(index);
    const initial = readState()?.state;
    const value = initial ? read(initial.values,row) : 0;
    const settings = {
      label:aria ?? (parent.getAttribute('aria-label')===label ? label+' enabled' :
        parent.getAttribute('aria-label')+' '+label), value,
      onChange:raw=>edit(onCommit,[key,Number(raw)],true),
    };
    let widget;
    if (kind === 'toggle') {
      widget = createToggle(doc,{...settings,label,checked:!!value});
      widget.element.setAttribute('aria-label',settings.label);
    } else if (options) {
      widget = createMenu(doc,{...settings,options:options.map((label,value)=>({label,value}))});
    } else {
      const construct = kind === 'dial' ? createDial : createNumber;
      const integer = row.kind >= 2;
      widget = construct(doc,{...settings,drag:true,min:row.min??0,max:row.max??1,step:integer?1:'any',
        display:integer?undefined:row.kind===1?bipolar:percent,
        onInput:raw=>edit(onPreview,[key,raw]),onCancel:()=>edit(onCancel,[],true)});
    }
    if (kind !== 'toggle' && label) cell.append(caption);
    cell.append(widget.element); parent.append(cell);
    controls.push({row,widget,caption});
  }
  function fields(parent, specs) {
    for (const spec of specs) control(parent,...spec);
  }
  const exciter = section(string,'ts-top ts-exciter','Exciter');
  fields(exciter,[[36,'Exciter','toggle'],[37,'','type','Exciter type'],[38,'Mass','dial','Excitation'],
    [43,'Stiffness','dial'],[48,'Velocity','dial'],[24,'Position','dial'],[53,'Damping','dial']]);
  const damper = section(string,'ts-top ts-damper','Damper');
  fields(damper,[[56,'Damper','toggle'],[67,'Gated','toggle'],[57,'Mass','dial'],[60,'Stiffness','dial'],
    [63,'Velocity','dial'],[30,'Position','dial'],[66,'Damping','dial']]);
  function modulation(parent, title, indices, absolute) {
    const line = make('div','ts-mod');
    line.append(make('span','',title));
    for (const index of indices) {
      if (index == null) line.append(make('span',''));
      else control(line,index,'','value',groups.get(index).model.replace(/([a-z])([A-Z])/g,'$1 $2'));
    }
    if (absolute) control(line,absolute,'Fix.Pos','toggle',parent.getAttribute('aria-label')+' fixed position');
    parent.append(line);
  }
  modulation(exciter,'Vel',[41,46,51,28]); modulation(exciter,'Key',[39,44,49,26],25);
  modulation(damper,'Vel',[null,null,null,34]); modulation(damper,'Key',[58,61,64,32],31);

  const stringDisplay = section(string,'ts-strip ts-string','String');
  stringDisplay.append(make('strong','','String'));
  fields(stringDisplay,[[71,'Decay','value','Decay'],[72,'‹Key','value','String decay key'],
    [74,'Ratio'],[75,'Inharm'],[68,'Damping','value','Brightness'],[69,'‹Key','value','String damping key']]);
  const vibrato = section(string,'ts-strip ts-vibrato','Vibrato');
  fields(vibrato,[[13,'Vibrato','toggle'],[18,'Delay'],[15,'Attack'],[14,'Rate'],[16,'Amount'],[19,'‹Mod'],[17,'Error']]);
  const termination = section(string,'ts-bottom ts-termination','Termination');
  fields(termination,[[76,'Termination','toggle'],[81,'Vel'],[79,'Key'],[78,'Finger Mass','dial'],[77,'Finger Stiff','dial'],[83,'Fret Stiff','dial']]);
  const pickup = section(string,'ts-bottom ts-pickup','Pickup');
  fields(pickup,[[54,'Pickup','toggle'],[55,'Position']]);
  const body = section(string,'ts-bottom ts-body','Body');
  fields(body,[[114,'Body','value','Body type'],[115,'Size'],[116,'Decay','dial'],[120,'Str/Body','dial'],
    [118,'Low Cut','dial'],[117,'Hi Cut','dial'],[119,'Volume','dial','Output']]);

  const diagrams=[];
  function module(cls,name,specs) {
    const block = section(global,'ts-module '+cls,name);
    fields(block,specs);
    if (['ts-filter','ts-env','ts-lfo'].includes(cls)) {
      diagrams.push(diagram(doc,block,cls.slice(3),name+' shape from normalized controls'));
    }
  }
  module('ts-filter','Filter',[[90,'Filter','toggle'],[91,'Mode'],[93,'Freq'],[100,'Res'],
    [98,'Env','value','Frequency envelope'],[105,'Env','value','Resonance envelope'],
    [96,'LFO','value','Frequency LFO'],[103,'LFO','value','Resonance LFO'],
    [94,'Key','value','Frequency key'],[101,'Key','value','Resonance key']]);
  module('ts-env','Envelope',[[107,'Filter Envelope','toggle'],[108,'Attack'],[109,'Decay'],[110,'Sustain'],[111,'Release'],[112,'Atk Vel'],[113,'Amp Vel']]);
  module('ts-lfo','LFO',[[84,'F. LFO','toggle'],[85,'Shape'],[86,'Sync'],[88,'Rate'],[89,'Attack'],[87,'Delay']]);
  module('ts-keyboard','Keyboard',[[3,'Octave'],[4,'Semi'],[5,'Detune'],[0,'Voices'],[11,'Stretch'],[12,'Error'],[8,'Priority'],[1,'PB Range']]);
  module('ts-portamento','Portamento',[[20,'Portamento','toggle'],[21,'Time'],[23,'Legato','toggle'],[22,'Prop.','toggle']]);
  module('ts-unison','Unison',[[6,'Unison'],[9,'Detune'],[10,'Delay'],[119,'Volume','dial','Global output']]);

  function refresh() {
    if (disposed) return;
    const {state,enabled} = readState() ?? {};
    if (state && !global.hidden) for (const draw of diagrams) draw(state.values);
    for (const {row,widget,caption} of controls) {
      const value = state && read(state.values,row);
      const disabled = !enabled || !Number.isFinite(value);
      if (widget.setDisabled) widget.setDisabled(disabled);
      else (widget.input ?? widget.element).disabled = disabled;
      if (Number.isFinite(value)) widget.update(value);
      if (row.index === 38) caption.textContent = ['Force','Mass','Mass','Protrusion'][state?.values[37]] ?? 'Exciter';
      if (row.index === 43) caption.textContent = state?.values[37] === 0 ? 'Friction' : 'Stiffness';
    }
  }
  refresh();
  const expanded = make('div','alive-tension-panel expanded-tension');
  let previousFilter = false;
  const expansion = {element:expanded,label:'Tension Filter/Global',setExpanded(open){
    if (open) {
      previousFilter = !global.hidden;
      expanded.append(global);
      string.hidden = global.hidden = false;
      tabs.hidden = true;
    } else {
      element.append(global);
      tabs.hidden = false;
      show(previousFilter);
    }
    refresh();
  }};
  return {element, expansion, refresh, hasDraft:()=>controls.some(({widget})=>widget.hasDraft?.()),
    dispose(){disposed=true;for (const {widget} of controls) widget.dispose?.();}};
}
