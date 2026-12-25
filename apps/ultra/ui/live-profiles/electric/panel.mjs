import {createDial, createMenu, createNumber, createRadioGroup} from '../../live-controls.mjs';
import {electricParameterDisplay} from './parameter-display.mjs';
import {electricParameterMapping, encodeElectricParameter} from './parameter-mapping.mjs';
import {patchElectricState} from './state.mjs';

const group = (label, ...rows) => ({label, parameters: rows.map(([key, label]) => ({key, label}))});
export const electricPanelPages = [
  {label: 'Hammer', groups: [
    group('Stiffness', ['MalletStiffness', 'Stiffness'], ['MalletStiffnessKeyboard', 'Key follow'],
      ['MalletStiffnessVelocity', 'Velocity']),
    group('Force', ['MalletForceStrength', 'Force'], ['MalletForceKeyboard', 'Key follow'],
      ['MalletForceVelocity', 'Velocity']),
    group('Noise', ['MalletNoisePitch', 'Pitch'], ['MalletNoiseDecay', 'Decay'], ['MalletNoiseAmount', 'Amount'],
      ['MalletNoiseKeyboardScaling', 'Key follow']),
  ]},
  {label: 'Fork', groups: [
    group('Tine', ['ForkTineDecay', 'Decay'], ['ForkTineVolume', 'Level'], ['ForkTineColor', 'Color'],
      ['ForkTineKeyboardScaling', 'Key follow']),
    group('Tone Bar', ['ForkReleaseTime', 'Release'], ['ForkToneBarDecay', 'Decay'], ['ForkToneBarVolume', 'Level']),
  ]},
  {label: 'Damper/Pickup', groups: [
    group('Damper', ['DamperTone', 'Tone'], ['DamperAmount', 'Amount'], ['DamperBalance', 'Balance']),
    group('Pickup', ['PickupSymmetry', 'Symmetry'], ['PickupModel', 'Model'], ['PickupAmpIn', 'Input'],
      ['PickupAmpOut', 'Output'], ['PickupAmpKeyboardScaling', 'Key follow'], ['PickupDistance', 'Distance']),
  ]},
  {label: 'Global', groups: [
    group('Keyboard', ['KeyboardTranspose', 'Transpose'], ['KeyboardFineTune', 'Fine tune'],
      ['KeyboardStretch', 'Stretch']),
    group('Voices', ['Polyphony', 'Polyphony'], ['PitchBendRange', 'Pitch bend']),
    group('Output', ['Volume', 'Volume']),
  ]},
];

const editableKeys = new Set(electricPanelPages.flatMap(page => page.groups.flatMap(
  section => section.parameters.map(({key}) => key))));

export function applyAliveElectricEdit(state, changes) {
  const updates = Object.entries(changes).map(([key, value]) => {
    if (!editableKeys.has(key)) throw Error(`Electric parameter ${key} is unavailable for editing.`);
    return encodeElectricParameter(key, value);
  });
  return updates.length ? patchElectricState(state, updates) : state;
}

// The seven persistent controls and the four detail pages follow LoungeLizard.
const overview = new Map([
  ['MalletStiffness', 'Stiffness'], ['MalletNoiseAmount', 'Noise'],
  ['ForkTineVolume', 'Tine'], ['ForkToneBarVolume', 'Tone'],
  ['PickupSymmetry', 'Symmetry'], ['PickupModel', 'Type'], ['Volume', 'Volume'],
]);
const short = {'Key follow': 'Key', Velocity: 'Vel', Force: 'Amount', Balance: 'Att/Rel',
  Input: 'Input', Output: 'Output', Transpose: 'Semi', 'Fine tune': 'Detune', Polyphony: 'Voices', 'Pitch bend': 'PB Range'};

function schematic(doc) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', '0 0 100 90');
  for (const d of [
    'M28 48l13 7 10 1 14 9 10-17 5 3-10 21h-8L47 62l-9-1-14-8z M76 47l1-4 6 3-2 4z',
    'M24 40v-9h12l4 3h32l3-2h6v-3h3v14h-3v-6h-7l-2 3z M24 43h46 M49 43v5h10v-5',
    'M8 40h15v3H8z M5 36h4v11H5z M19 37h4v9h-4z',
  ]) {
    const part = doc.createElementNS(svg.namespaceURI, 'path');
    part.setAttribute('d', d); svg.append(part);
  }
  return svg;
}

let panelId = 0;

export function mountElectricPanel({doc, readState, onCommit, onPreview, onCancel, onError}) {
  const id = `alive-electric-${++panelId}`;
  const make = (tag, name, text) => {
    const node = doc.createElement(tag);
    node.className = name;
    if (text) node.textContent = text;
    return node;
  };
  const element = make('div', 'alive-electric-panel');
  const navigation = make('div', 'alive-electric-tabs');
  navigation.setAttribute('role', 'tablist');
  navigation.setAttribute('aria-label', 'Electric sections');
  const tabs = [], pages = [], controls = [], listeners = [];
  let active = 0, disposed = false;

  function refresh() {
    if (disposed) return;
    const {state, enabled} = readState() ?? {};
    for (const {index, control, emptyValue} of controls) {
      const value = state?.values?.[index];
      const disabled = !enabled || !Number.isFinite(value);
      if (control.setDisabled) control.setDisabled(disabled);
      else control.input.disabled = disabled;
      control.update(Number.isFinite(value) ? value : emptyValue);
    }
  }

  function report(error) {
    if (disposed) return;
    refresh();
    onError?.(error);
  }

  function edit(handler, args, repaint = false) {
    if (disposed) return false;
    try {
      const result = handler?.(...args);
      if (result === false) return false;
      Promise.resolve(result).then(repaint ? refresh : undefined, report);
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  }

  function show(index, focus = false) {
    active = index;
    element.dataset.page = String(index);
    tabs.forEach((tab, i) => {
      const selected = i === index;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      pages[i].hidden = !selected;
    });
    if (focus) tabs[index].focus();
  }

  function listen(node, type, handler) {
    node.addEventListener(type, handler);
    listeners.push(() => node.removeEventListener(type, handler));
  }

  const display = make('div', 'electric-display');
  display.append(schematic(doc));
  element.append(navigation, display);
  electricPanelPages.forEach((page, i) => {
    const tab = make('button', 'alive-electric-tab', page.label);
    const contents = make('div', 'alive-electric-page');
    tab.type = 'button';
    tab.id = `${id}-tab-${i}`;
    contents.id = `${id}-page-${i}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', contents.id);
    contents.setAttribute('role', 'tabpanel');
    contents.setAttribute('aria-labelledby', tab.id);
    tabs.push(tab);
    pages.push(contents);
    listen(tab, 'click', () => show(i));
    listen(tab, 'keydown', event => {
      const count = tabs.length;
      const next = {ArrowLeft: (active + count - 1) % count, ArrowRight: (active + 1) % count,
        Home: 0, End: count - 1}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      show(next, true);
    });
    const sectionTop = make('div', 'electric-overview');
    sectionTop.append(tab); navigation.append(sectionTop);
    display.append(contents);

    for (const section of page.groups) {
      const block = make('section', 'alive-electric-group');
      const details = section.parameters.filter(p => !overview.has(p.key));
      const heading = section.label === 'Tone Bar' ? 'Tone' : section.label;
      block.append(make('h3', '', heading));
      for (const {key, label} of section.parameters) {
        const {index, min, max} = electricParameterMapping(key);
        const display = electricParameterDisplay(key);
        const row = make('div', 'alive-electric-row');
        const name = make('label', '', label);
        const groupName = key.startsWith('PickupAmp') ? 'Amp' : section.label;
        const accessibleName = key === 'ForkReleaseTime' ? 'Release Time' :
          groupName === label ? label : `${groupName} ${label}`;
        const emptyValue = display.options ? '' : NaN;
        const settings = {
          label: accessibleName, value: readState()?.state?.values?.[index] ?? min, disabled: true,
          onChange: raw => {
            const accepted = edit(onCommit, [key, Number(raw)], true);
            if (!accepted && display.options) refresh();
            return accepted;
          },
        };
        const top = overview.has(key);
        const number = top ? createDial : createNumber;
        const control = key === 'PickupModel'
          ? createRadioGroup(doc, {...settings, options: display.options, vertical: true})
          : display.options ? createMenu(doc, {...settings, options: display.options})
          : number(doc, {...settings, min, max, step: key === 'KeyboardTranspose' ? 1 : 'any', drag: true,
            display: {...display, min: display.physicalMin, max: display.physicalMax},
            onInput: raw => edit(onPreview, [key, raw]), onCancel: () => edit(onCancel, [], true)});
        const target = control.input ?? control.element;
        target.id = `${id}-slot-${index}`;
        name.htmlFor = target.id;
        row.dataset.parameter = key;
        name.textContent = ({ForkReleaseTime:'Release',DamperAmount:'Level'})[key] ?? overview.get(key) ?? short[label] ?? label;
        row.append(name, control.element);
        if (top) {
          listen(row, 'pointerdown', () => show(i));
          listen(row, 'focusin', () => show(i));
          sectionTop.append(row);
        } else block.append(row);
        controls.push({index, control, emptyValue});
      }
      if (section.label === 'Voices') {
        const row = make('div', 'alive-electric-row alive-electric-unavailable');
        row.append(make('span', '', 'Per-note bend'), make('span', '', 'Unavailable'));
        block.append(row);
      }
      if (details.length) contents.append(block);
    }
  });
  show(0);
  refresh();
  return {element, refresh, hasDraft: () => controls.some(({control}) => control.hasDraft?.()), dispose() {
    disposed = true;
    for (const remove of listeners) remove();
    for (const {control} of controls) control.dispose?.();
  }};
}
