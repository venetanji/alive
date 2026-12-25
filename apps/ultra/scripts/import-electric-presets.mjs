import {readElectricModelElement} from '../ui/live-profiles/electric/default-model.mjs';
import {buildElectricOrdinaryNoteState, electricOrdinaryNoteSeed} from '../ui/live-profiles/electric/factory-state.mjs';
import {electricIdentity} from '../ui/live-profiles/electric/facts.mjs';

import {importInstrumentPresets} from './import-instrument-presets.mjs';

await importInstrumentPresets({
  identity: electricIdentity, seed: electricOrdinaryNoteSeed,
  readModel: readElectricModelElement, buildState: buildElectricOrdinaryNoteState,
});
