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
  filterTab.addEventListener('click',()=>show(true));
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
      label:aria ?? parent.getAttribute('aria-label')+' '+label, value,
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

  function module(cls,name,specs) {
    const block = section(global,'ts-module '+cls,name); fields(block,specs);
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
  return {element, refresh, hasDraft:()=>controls.some(({widget})=>widget.hasDraft?.()),
    dispose(){disposed=true;for (const {widget} of controls) widget.dispose?.();}};
}
