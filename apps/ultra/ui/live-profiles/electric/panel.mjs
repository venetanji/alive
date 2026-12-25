import {createMenu, createNumber} from '../../live-controls.mjs';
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
    group('Tone Bar', ['ForkToneBarDecay', 'Decay'], ['ForkToneBarVolume', 'Level']),
    group('Release', ['ForkReleaseTime', 'Time']),
  ]},
  {label: 'Damper/Pickup', groups: [
    group('Damper', ['DamperTone', 'Tone'], ['DamperAmount', 'Amount'], ['DamperBalance', 'Balance']),
    group('Pickup', ['PickupModel', 'Model'], ['PickupSymmetry', 'Symmetry'], ['PickupDistance', 'Distance']),
    group('Amp', ['PickupAmpIn', 'Input'], ['PickupAmpOut', 'Output'], ['PickupAmpKeyboardScaling', 'Key follow']),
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
      control.input.disabled = !enabled || !Number.isFinite(value);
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

  element.append(navigation);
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
    navigation.append(tab);
    element.append(contents);

    for (const section of page.groups) {
      const block = make('section', 'alive-electric-group');
      block.append(make('h3', '', section.label));
      for (const {key, label} of section.parameters) {
        const {index, min, max} = electricParameterMapping(key);
        const display = electricParameterDisplay(key);
        const row = make('div', 'alive-electric-row');
        const name = make('label', '', label);
        const accessibleName = section.label === label ? section.label : `${section.label} ${label}`;
        const emptyValue = display.options ? '' : NaN;
        const settings = {
          label: accessibleName, value: emptyValue, disabled: true,
          onChange: raw => {
            const accepted = edit(onCommit, [key, Number(raw)], true);
            if (!accepted && display.options) refresh();
            return accepted;
          },
        };
        const control = display.options ? createMenu(doc, {...settings, options: display.options})
          : createNumber(doc, {...settings, min, max, step: key === 'KeyboardTranspose' ? 1 : 'any', drag: true,
            display: {...display, min: display.physicalMin, max: display.physicalMax},
            onInput: raw => edit(onPreview, [key, raw]), onCancel: () => edit(onCancel, [], true)});
        control.input.id = `${id}-slot-${index}`;
        name.htmlFor = control.input.id;
        row.dataset.parameter = key;
        row.append(name, control.element);
        block.append(row);
        controls.push({index, control, emptyValue});
      }
      if (section.label === 'Voices') {
        const row = make('div', 'alive-electric-row alive-electric-unavailable');
        row.append(make('span', '', 'Per-note bend'), make('span', '', 'Unavailable'));
        block.append(row);
      }
      contents.append(block);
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
