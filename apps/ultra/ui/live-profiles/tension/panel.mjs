import {createDial} from '../../live-controls.mjs';
import {validateTensionState} from './profile.mjs';

export const tensionPanelControls = Object.freeze([
  Object.freeze({key: 'Excitation', label: 'Excitation', index: 38}),
  Object.freeze({key: 'Brightness', label: 'Brightness', index: 68}),
  Object.freeze({key: 'Decay', label: 'Decay', index: 71}),
  Object.freeze({key: 'Output', label: 'Output', index: 119}),
]);
const slots = new Map(tensionPanelControls.map(({key, index}) => [key, index]));
const percent = {
  min: 0, max: 100,
  toDisplay: value => value * 100,
  format: value => `${Number((value * 100).toFixed(1))}%`,
  parse(text) {
    const input = text.trim().replace(/%$/, '').trim();
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(input) ? Number(input) / 100 : NaN;
  },
};

export function applyAliveTensionEdit(state, changes) {
  const entries = Object.entries(changes);
  if (!entries.length) return state;
  const next = validateTensionState(state);
  for (const [key, value] of entries) {
    const index = slots.get(key);
    if (index === undefined) throw Error(`Tension parameter ${key} is unavailable for editing.`);
    next.values[index] = value;
  }
  return validateTensionState(next);
}

export function mountTensionPanel({doc, readState, onCommit, onPreview, onCancel, onError}) {
  const element = doc.createElement('section');
  element.className = 'alive-tension-panel live-panel live-panel-body';
  element.setAttribute('aria-label', 'Tension controls');
  let disposed = false;
  const initial = readState() ?? {};

  function refresh() {
    if (disposed) return;
    const {state, enabled} = readState() ?? {};
    for (const {index, control} of controls) {
      const value = state?.values?.[index];
      control.setDisabled(!enabled || !Number.isFinite(value));
      if (Number.isFinite(value)) control.update(value);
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
      if (result === false) {
        if (repaint) queueMicrotask(refresh);
        return false;
      }
      Promise.resolve(result).then(repaint ? refresh : undefined, report);
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  }

  const controls = tensionPanelControls.map(({key, label, index}) => {
    const value = initial.state?.values?.[index];
    const control = createDial(doc, {
      label, value: value ?? 0, display: percent, drag: true,
      disabled: !initial.enabled || !Number.isFinite(value),
      onInput: raw => edit(onPreview, [key, raw]),
      onChange: raw => edit(onCommit, [key, raw], true),
      onCancel: () => edit(onCancel, [], true),
    });
    control.element.dataset.parameter = key;
    element.append(control.element);
    return {index, control};
  });
  return {
    element, refresh, hasDraft: () => controls.some(({control}) => control.hasDraft()),
    dispose() {
      disposed = true;
      for (const {control} of controls) control.dispose();
    },
  };
}
