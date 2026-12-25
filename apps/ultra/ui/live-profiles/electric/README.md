# Electric Profile Qualification

This profile contains authored interoperability facts for the installed Electric
DLL and its GUI and Graphics resources. The ordinary-note initialization
policy is qualified with the opt-in native adapter. Alive registration and
desktop playback require integration through the shared host.

`facts.mjs` provides all 33 native signatures. Descriptor auxiliary floats are
deliberately omitted: the retained catalog does not identify them as defaults
or internal native-state readback. `state.mjs` validates complete commanded
state and applies bounded updates transactionally. Validation establishes
representability, not correct initialization or audible meaning.

`default-model.mjs` parses direct `LoungeLizard` Manual fields from an already
decoded, bounded preset XML string. It returns model values, missing known
fields and preserved unknown fields. It does not apply them to DSP. Gzip
decoding, artifact verification and transactional host initialization belong
to the shared host/import boundary.

`bindings.mjs` identifies editor-owned navigation separately from model
properties and supplies the shared editor interface with no admitted DSP
bindings. Unqualified controls resolve to null and remain disabled. The shared
renderer owns FingerView/CardView navigation; these values are never added to
the six-field persisted native source state.

`parameter-mapping.mjs` admits all 33 statically qualified raw conversions. The saved
`PickupModel` integer 0 or 1 maps unchanged to native index 23, signature
`(module=616, property=11, kind=3, min=0, max=1)`. Current host registration,
property-vector construction, enum integer-to-float output and the native
`SetParameterA` bridge establish the path. All 29 normalized real vector fields
map 0..1 values unchanged to their exact native indices. Their property setup uses the
default 0..1 linear raw-value converter; the AAS display formatter is separate.
The float source and native index/value forwarding retain those normalized
values. Polyphony maps integer enum indices 0..30 unchanged to slot 0;
displayed voice counts 2..32 are separate. KeyboardTranspose maps integer
values 0..24 unchanged to slot 30 through the exact legacy quantizing converter
and its matching endpoint ranges. The separate DummyPerNotePitchBendRange
maps integer values 0..48 unchanged to slot 32 through the unit-step converter.
Encode/decode reject other values and indices. These pure conversions
do not enable editor transport or provide
complete native initialization, native readback or runtime audio qualification.

`initialization.mjs` validates all required native source fields and returns an
immutable complete 33-slot plan only when every value is explicit. The installed
preset supplies 32 of these fields; it does not contain
DummyPerNotePitchBendRange. The planner reports that exact missing slot and
returns no partial batch. The current host constructor explicitly initializes
the dummy field to 48 while the separate saved PerNotePitchBendRange is 0;
the planner never substitutes either value.

`factory-state.mjs` applies a separate ordinary-note policy. It checks an
active standalone model and initializes slot 32 to the verified constructor
value of 48 when the input has no explicit dummy setting. An explicit dummy
setting retains its value. The separate saved `PerNotePitchBendRange` is checked
against its host range and retained in the private import receipt.
`PitchBendRange` maps to native slot 1. The six-field source state represents
commanded DSP values. Settled post-preset slot 32 and effective MPE behavior
remain unqualified.

With an explicit parsed model-value Map, `bindings.mjs` provides immutable
read-only snapshots for disabled controls. `parameter-display.mjs` supplies
33 statically qualified physical displays and inverse parsers, including the
exact current Volume and FineTune float32 curves, native precision/suffixes,
transpose offset, polyphony choices 2..32 and the constructor-proven R/W order.
The 34-field catalog explicitly excludes host-owned `On`. Valid snapshots are
`verified:true` with authority `current-host-static`; every snapshot remains
`enabled:false` and supplies no writer or DSP transport. Invalid values remain
unverified and display `--`. `display-curves.mjs` contains numerical conversion
facts, not copied UI resources. Decimal precision and suffixes are traced;
C runtime half-tie rounding has not been compared at runtime.

Evidence revision: `live-device-evidence-v1`, Electric r5, manifest SHA-256
`69ceb28c1c5c9515dbed0cb964b203076b64e2e656ae5fc087f2a88a5429d8de`.
Relevant payloads: `native-descriptors`, `default-model`, `ui-model`, the six
`ui-xml-*` resources, `current-resource-comparison`, current host constructor
and vtables. Additional private read-only PE/Capstone observations pin host
SHA-256 `5f0afddc288b352e92672de2df9175eaf81c9898fb5bd5faef6a09f155c45d26`.
Installed source payloads and private qualification captures stay outside the
repository.

Electric r6 additionally supplies an original installed Live Hammer-page panel
capture, manifest SHA-256
`741d6ae704fb925c3354d0d43c071beac753c84794b3591f78ccfadf525052c1`.
The capture supports visual comparison only. Separate current-host static
evidence qualifies the mappings, selector labels and physical curves.

Electric r7 adds stopped original-host captures of all four pages and read-only
display/theme observations, manifest SHA-256
`feeee9c218f92c0d980847398e18db703e8e663fad24e019bb67b3a6955850a8`.
Live reports 102% zoom with HiDPI enabled; its host log reports screen scale
1.6041667. Compositor scale and configured Wine DPI are recorded separately.
An initial playing Fork capture is excluded from the stopped reference set.
These captures do not establish native initialization, the selected raster
family or the missing dummy pitch-bend policy.

Controlled private ordinary-note probes with an explicit complete 33-slot
candidate additionally exercised descriptors, initialization, notes/releases,
active Volume updates, two instances and one edited save/reconstruct run.
The retained r6 candidate keeps `runtimeEligible:false` and provides an
independent reference vector for the ordinary-note factory import. The
retained candidate SHA-256 is
`7f47a65728c2ea3a926cb49a0a5e964d40c9e4ae407d96dfc85d0af9edac24e9`.
The installed factory file SHA-256 is
`4634fa6dbfc9c49467ca41255e73f48e26a6af4e43414a4114c424350de7e9b7`.

## Installed Preset Qualification

The importer found 18 standalone Electric presets, including Factory Default,
in the installed Core Library. Ten Electric-containing racks were excluded.
The installed Factory Packs root contained no standalone Electric presets.
The other default Pack and User Library roots were absent. All 18 saved
`PerNotePitchBendRange` values were 0. The imported factory vector exactly
matches the r6 reference vector. The 18-row catalog SHA-256 is
`c8ce0b8fc9561651e6fc1f3ac0a109e8de00f1126a7e565e7a1db72a11242092`.

All 18 presets passed MIDI 60 and 67 in fresh adapter instances at 48 kHz.
Each instance matched 33 exact indexed descriptor signatures and acknowledged
all 33 float32 commands. Both channels produced finite PCM and crossed the
onset threshold in 1.667 to 1.896 ms. Release fell below the measurement
threshold in 0 to 0.15 s at 50 ms resolution. Every dominant pitch interval
measured +701 cents. Factory Default measured 261.627 Hz and 392.254 Hz.
The native library SHA-256 was
`37a05ecda2bf782afbdd2c9ccc5312589ec5aecaabc9e70b671064af04919f96`.

The importer accepts `--core`, repeatable `--pack` and `--user` paths, and
`ULTRA_LIVE_RESOURCES`. It inventories matching standalone presets, records
excluded files, and writes a local catalog and receipt with mode 0600. A
malformed or missing Factory Default aborts import. Reproduce the qualification
with Node, Python with NumPy, and an opt-in local `libultra_native.so`.

```sh
evidence="$HOME/.cache/alive-ultra-evidence/next-instruments-20261124/electric-work"
resources="${ULTRA_LIVE_RESOURCES:-$HOME/.wine-ableton/drive_c/ProgramData/Ableton/Live 12 Suite/Resources}"
node apps/ultra/scripts/import-electric-presets.mjs \
  --output "$evidence/electric.json" --report "$evidence/import-receipt.json"
python3 -B apps/ultra/tests/verify_electric_preset_audio.py \
  --native /absolute/path/to/libultra_native.so \
  --dll "$resources/Devices/Pc/Electric_64.dll" \
  --catalog "$evidence/electric.json" \
  --report "$evidence/catalog-audio-new.json"
```

## Alive Integration

The low-level adapter admits the pinned installed Electric DLL. Shared
integration requires the Electric descriptor registry and resources, Rust
profile identity and slot validation, a JavaScript profile/catalog entry,
and an installed Alive playback and saved-state restoration check.

Current resource captures resolve all 33 controls with zero enabled inputs.
Editor writes, runtime physical parsing and rounding, and MPE require separate
qualification. Verified
original base/mask artwork, embedded content sizing and module navigation labels
are implemented. The exact original schematic subtree centers both 90x90 artwork
layers at cell-relative `(8,4)` within the 106x98 cell, preserving the declared
106x95 StackView and generic positioning elsewhere. This aggregate placement is
inferred from r7 at one display configuration. Runtime raster-family selection,
native resampling, internal Stack allocation and other scales remain unqualified,
as do click-map interaction and complete panel geometry. Static display
qualification does not establish knob-angle curves or original-panel visual
fidelity. None of the remaining gates follows from passing the state validator
or private note audio alone.

Run boundary tests with:

```
node --test apps/ultra/ui/live-profiles/electric/*.test.mjs \
  apps/ultra/scripts/import-electric-presets.test.mjs
python3 -B apps/ultra/tests/verify_electric_preset_audio.py --self-test
```

The browser parser tests are in `apps/ultra/tests/ci/electric-profile.spec.mjs`.
They use authored inline XML and the real Chromium DOMParser, and are selected
by the shared manual Chromium configuration.
