import {tensionAliveInit, tensionAliveInitName} from '../ui/live-profiles/tension/alive-init.mjs';
import {tensionProfile} from '../ui/live-profiles/tension/profile.mjs';
import {buildTensionOrdinaryNoteState, readTensionModelElement, tensionOrdinaryNoteSeed} from '../ui/live-profiles/tension/factory-state.mjs';
import {importInstrumentPresets} from './import-instrument-presets.mjs';

await importInstrumentPresets({
  identity: tensionProfile, seed: tensionOrdinaryNoteSeed,
  readModel: readTensionModelElement, buildState: buildTensionOrdinaryNoteState,
  authored: {category: 'Alive', name: tensionAliveInitName, values: tensionAliveInit().values},
});
