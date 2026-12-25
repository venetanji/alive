# Import installed Live devices

## Early alpha quick start

Alive and Ultra run standalone. This optional command reads a Windows
Live 12 Suite installation you already have. The experimental instrument
adapter is for **Linux x86-64**. The tested source is Live 12.4.16. The
script verifies the exact DLLs, GUI and Graphics archives against the
three profiles. An updated installation can differ. Wine need not run.

Use Node 22 or newer and Python 3.10 or newer. Drum Racks also require
NumPy for that Python and FFmpeg on PATH. From the repository root, set
the installation path to the directory containing Program and Resources.

```sh
export LIVE_ROOT="$HOME/.wine-ableton/drive_c/ProgramData/Ableton/Live 12 Suite"
export ULTRA_LIVE_RESOURCES="$LIVE_ROOT/Resources"
node apps/ultra/import-live.mjs "$LIVE_ROOT"
node apps/ultra/import-live.mjs "$LIVE_ROOT" --apply
```

The first command checks prerequisites without writing the library. The
second builds the three instrument files and preset catalogs, then converts
the installed Core Library drum samples. Allow time and disk space for
sample conversion. To try just one kit first, use this **instead of** the
second command.

```sh
node apps/ultra/import-live.mjs "$LIVE_ROOT" --drums-only --kit "505 Core Kit" --apply
```

Use `--instruments-only` to skip sample conversion. The default root is
`~/.local/share/alive`. Set an absolute `XDG_DATA_HOME` before both import
and playback for a separate library. The importer writes beneath its
`alive` directory. Existing instrument files are kept. If a generated
preset catalog differs, inspect it first and add `--refresh-presets` to
replace the catalog. Already written files remain after a later error.
Correct the cause and rerun. See `presets/drum-racks-inventory.json` for
per-kit omissions. Do not move or share the generated files or samples.

### Play the results

For the three native instruments use this opt-in source build. The standard
desktop packages use the standalone configuration. Keep the resources
variable set when launching from a custom installation.

```sh
bash apps/alive/build.sh --with-live
bash apps/alive/run.sh
# Or open an instrument in Ultra, then choose Perform.
bash apps/ultra/run.sh "${XDG_DATA_HOME:-$HOME/.local/share}/alive/devices/Analog.ultra"
```

In Alive, open Instruments, expand Analog, Electric or Tension and load
a sound. The experimental profile allows two native instruments at once.
Drum Racks use converted samples. Check the pads and try a new MIDI clip.
Rack layers omit the surrounding chain and macros. Max devices have a
separate [source inspection path](#max-for-live-source-import).

A clean Analog import uses the same four envelope flags and 12.1 pitch
bend test value as the playable Alive test instrument. These five runtime
fields are absent from the saved preset. Exact Live initialization and MPE
remain unverified. The low-level seed mode below preserves an existing
custom source instead.

## Inventory and production qualification

`import-live-library.py` inventories a local Live installation without loading
its binaries or starting audio. It generates ordinary saved Ultra devices only
for coordinator-registered profiles whose required stages all passed and whose
installed artifact identities still match. It preserves every existing source
revision and user-authored file in the Alive library.

Run an inventory first:

```sh
python3 -B apps/ultra/import-live-library.py \
  "$LIVE_ROOT" \
  --dry-run --report /absolute/private/live-inventory.json
```

The positional argument is the installation root containing `Program` and
`Resources`. No Wine process or REA session is needed. Python 3.10 or newer on
Linux is sufficient for inventory; qualified generation additionally uses Node.js
and the fixed repository helper `export-live-device.mjs`. The importer does not
install dependencies, change device settings, or modify the Live installation.

Omit `--dry-run` to generate and publish qualified devices:

```sh
python3 -B apps/ultra/import-live-library.py /absolute/Live \
  --library /absolute/private/qualified-devices \
  --report /absolute/private/live-import.json
```

Without `--library`, publication uses `$XDG_DATA_HOME/alive/devices` when that
variable is absolute, otherwise `~/.local/share/alive/devices`. Alive also scans
directories configured through `ALIVE_DEVICE_LIBRARY_PATHS`. A dry run does not
create the library directory or its lock and does not require the exporter.
An empty registry is valid: discovery completes, with zero generated files.

## Local test instruments and presets

The experimental Linux desktop pair uses the installed adapter with
`ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL=ON` and `ULTRA_ALIVE_NATIVE_TEST=ON`.
The production qualification registry remains separate. In Alive, expand an
instrument in the Browser or choose a preset on the device. In Ultra, open the
saved instrument under `~/.local/share/alive/devices` and choose **Perform**.
The two apps read the same local catalogs. Recall edits the owning instance
or open patch. Saving an edited Ultra patch over the source changes its
fingerprint, so use Save As for a variation used by other sessions.

Add `--presets` to the inventory command to include paths and counts by type,
standalone model names and device counts within racks. Max devices and packs
are listed without opening them as presets. Inspect `presets.unreadable` and
the file reasons separately from filesystem scan completion. An inventory
entry alone does not provide a playable sound.

To refresh the installed experimental catalogs from the same Live release,
run the following commands from the integration checkout. The low-level Analog command shown here reads its
existing validated Analog.ultra seed. The importers read the Core Library,
Factory Packs and User Library. Use `--output` for a private staging location
when checking a new library. The audio probes in `tests/verify_analog_preset_audio.py`
and `tests/verify_electric_preset_audio.py` accept `--native`, `--dll`,
`--catalog` and a new private `--report` path.

```sh
node apps/ultra/scripts/import-analog-presets.mjs
node apps/ultra/scripts/import-electric-presets.mjs
node apps/ultra/scripts/import-tension-presets.mjs
python3 -B apps/ultra/scripts/import-drum-racks.py
```

**Rack layers** contains individual instrument states found in a rack,
numbered in document order when the same model occurs more than once.
The sound uses the saved manual values without the surrounding chain,
macros, effects, sends or key zones. Drum racks use a separate sampled
approximation. Tension includes its authored **Alive Init** alongside the
imported sounds. A fresh install can create the instrument with
`--device "$HOME/.local/share/alive/devices/Tension.ultra"`. Omit that option
to preserve the existing patch. For Tension audio checks add
`--instrument tension --tail-seconds 24` to the Electric verifier.

The Tension adapter uses the pinned StringStudio property vector in
`ui/live-profiles/tension/factory-state.mjs` and the shared AAS encodings.
The 108 direct Manual fields include On and the saved per-note pitch range.
The ordinary-note path uses the separate constructor value of 48 at slot
121. Slot 2 has no source or write. Signed modulation pairs, polyphony,
filter mode, gate-dependent values and inverted proportional glide use
grouped conversions. Native commands preserve the active sound. Disabled
secondary settings, MPE behavior and full editor parity are unqualified.
The four exposed panel controls remain the authored controls.

## Inventory And Bounds

The JSON report goes to stdout; `--report` also writes it atomically outside the
installation. Reports cannot use the playable `.ultra` extension. Keep reports
and private evidence outside Git. Reports contain paths, sizes, hashes and
export names, not executable bytes, presets, XML, artwork or decompilations.

Discovery enumerates every file under the explicit root, including hidden files.
It includes every literal `.dll`, `.mxe64`, `.node` and `.vst3` file regardless of
case, plus files with an MZ signature even when their suffix differs. It hashes
each retained path with SHA-256, parses bounded PE headers and exact named
exports, and keeps duplicate-content paths in `duplicate_content`.

`classification` separates seven-export standalone DSP candidates, complete Max
device candidates (`abl.device.*` with `ext_main`), lower-level Max DSP blocks,
ordinary Max externals, support DLLs, executables, unsupported architectures,
unsupported formats, and malformed PE images. An unsupported or malformed image
can be completely inventoried; its reason does not become an execution claim.
Max externals require a different backend from the standalone DSP family.

The report separates `scan.complete` from profile eligibility and publication.
Directory/file symlinks are rejected without following their targets. Read,
traversal or budget failures mark discovery incomplete and prevent all generation
for that run. The report records inspected artifacts, so an incomplete result is
not mistaken for absence. A complete scan containing unsupported candidates is
successful discovery. It does not certify constructor compatibility, parameter
meaning, GUI behavior, real audio, or a working Alive device.

| Limit | Maximum |
| --- | ---: |
| Directory depth (`--max-depth`, root depth is zero) | 32 default, 64 accepted |
| Visited installation/library entries (`--max-entries`) | 100000 |
| Individual installed file (`--max-file-bytes`) | 512 MiB |
| Total installed bytes read, including qualification rechecks (`--max-total-bytes`) | 4 GiB |
| PE sections / named exports / export-name bytes | 96 / 65536 / 1024 |
| Registry / generated document, including canonical output | 2 MiB each |
| JSON depth / structural values | 64 / 200000 |
| Profiles / artifacts per profile / evidence references per profile | 128 / 64 / 64 |
| Generator time (`--generator-timeout`) / stderr | 30 seconds / 64 KiB |

Except for the documented depth allowance, CLI limits can only lower the defaults.
Reads use non-following directory/file descriptors. Hashing checks file metadata
before and after reading. Artifact checks and post-generation rechecks share the
total installed-read budget. Exhausting it during qualification blocks the
profile even if discovery completed. No scanned executable is invoked.

## Qualification Registry

The default registry is `apps/ultra/live-device-qualifications.json` beside the
script. `--registry` selects another authored registry for controlled testing or
review. Schema `ultra-live-device-qualifications-v1` has exactly `schema` and
`profiles` at the top level. Profile records have these fields:

```json
{
  "id": "live12-example-v1",
  "device": "Example",
  "class": "instrument",
  "artifacts": [
    {"path": "Resources/Devices/Pc/Example_64.dll", "bytes": 1234,
     "sha256": "0000000000000000000000000000000000000000000000000000000000000000"}
  ],
  "stages": {
    "construction": "unrun", "initialization": "unrun", "audio": "unrun",
    "mapping": "unrun", "editor": "unrun", "state": "unrun",
    "instances": "unrun", "lifecycle": "unrun", "timing": "unrun", "alive": "unrun"
  },
  "evidence": ["coordinator-owned qualification record; example only"],
  "generator": "export-live-device.mjs"
}
```

This is an incomplete example, not an enabled device. `class` is `instrument`
or `audioEffect`. IDs contain 1..48 lowercase ASCII letters, digits, dots,
underscores or hyphens, starting with a letter or digit. Artifact paths are
normalized installation-relative POSIX paths without traversal or symlinks.
Every byte count and lowercase SHA-256 must match. At least one artifact must
be a discovered valid x86-64 PE DLL. Profile IDs and per-profile artifact paths
must be unique. Unknown fields, arbitrary generator commands, duplicate JSON
keys, nonfinite numbers and unsafe names are rejected.

Each required stage is `passed`, `failed`, `partial` or `unrun`. Only ten
`passed` declarations plus matching identities yield `eligible`. Every incomplete
stage appears in the report. Nonempty bounded evidence strings identify the
coordinator's qualification records; the importer does not execute their tests
or verify their truth. Reviewing genuine construction, initialization, sound,
semantics, original editor, state, instance, lifecycle, timing and Alive evidence
remains the coordinator's responsibility.

## Fixed Exporter

For eligible profiles, the importer invokes only the adjacent repository helper:

```text
node /absolute/repository/apps/ultra/export-live-device.mjs
```

It supplies JSON on stdin:

```json
{"device":"Example","profile":"live12-example-v1","installation":"/absolute/Live","resources":"/absolute/Live/Resources"}
```

Success means exit zero and one bounded JSON saved Ultra document on stdout.
The fixed helper owns shared profile/default conversion and full graph,
presentation, manifest and native-state validation. The importer additionally
checks finite JSON, duplicate keys, document/presentation/manifest envelopes,
and the declared musical class. It contains no parameter conversion tables.
Profiles cannot supply executable paths or shell commands.

Missing helpers, timeouts, excessive streams, invalid output or changed inputs
prevent publication and preserve previous library files. Installed artifacts
are checked again after generation, as is the helper's own source identity.

## Immutable Publication

Qualified output is named:

```text
<profile-id>-<input-revision-sha256>-<document-sha256>.ultra
```

The input revision covers the profile declaration, installation path, pipeline
schema and fixed helper source hash. The document hash covers canonical saved
JSON. Changed evidence/qualification or helper source creates a new revision;
previous paths remain available to accepted sessions. Keep exporter dependency
and profile changes synchronized with new qualification declarations; the
importer does not infer the exporter's complete transitive module graph.

A destination-local `.live-library.lock` serializes writers. The importer holds
the directory descriptor, writes and flushes a private staged file, and atomically
links its completed inode to a new filename without replacing occupied paths.
It rejects symlink destinations and changes to the destination during generation.
Staged files are removed after publication or failure. Abrupt process termination
can leave a hidden staging file; it is never a playable `.ultra` entry.

Identical reruns verify identities and the saved document hash, then return
`unchanged` without rerunning the helper or changing the document mtime. Edited
generated files, invalid occupied names or ambiguous revisions produce errors
and are preserved. User-authored names such as `Electric.ultra` are untouched.
Do not delete old generated revisions while sessions may reference their paths.

`profiles` reports `unqualified`, `artifact-mismatch` or `eligible` separately
from `publication`, whose per-profile results are `published`, `unchanged` or
`failed`. One profile's export error does not undo other independent immutable
publications. Incomplete discovery prevents every export. Unsupported candidates
never produce playable placeholders.

Exit codes:

- `0`: complete discovery without identity/publication failure, including empty
  registries and unqualified candidates.
- `1`: incomplete discovery, artifact mismatch or publication failure.
- `2`: invalid registry/configuration, inaccessible installation or report-write
  failure; standard argument syntax errors also use argparse's code `2`.

## Verification

```sh
python3 -B -m unittest discover -s apps/ultra/tests -p test_import_live_library.py -v
```

Tests author synthetic PE bytes and temporary fixed-name Node helpers; they
never execute discovered binaries or installed DSP. They cover classification,
malformed RVAs, duplicate paths, traversal/read bounds, symlinks, stage/identity
gates, invalid registries/output, generator time/stream limits, changed inputs,
concurrent locks, source preservation and immutable reruns.

On 2026-11-02, the local Live 12 Suite dry run completed with 53486 visited
filesystem entries, 986 native artifact paths and zero scan errors: 7 standalone
candidates, 15 Max device candidates, 59 Max DSP blocks, 790 other Max externals,
87 support DLLs, 22 executables and 6 unsupported-format artifacts. The empty
registry produced zero qualified exports. This inventory does not change the
qualification of Analog, Electric, Corpus or any other device.

## Max for Live source import

Ultra Open, file drop and the JSON inspector accept .amxd devices up to
8 MiB. Standalone JSON and the first JSON patcher of an mx@c collective go
through the existing Max compatibility report. Choose a patcher, check its
omissions and explicitly allow partial import when appropriate. Save as
.ultra or .json. The original device cannot be a save target.

This imports editable graph elements. It does not run Max, load embedded
externals or scripts, recreate Live routing, or resolve bundled dependencies.
Protected containers are unsupported. An importable subpatch does not imply
an executable instrument or effect.

Long drum samples use a separate 128-second, 48 MiB WAV budget at 48 kHz.
The full sampled rack still fits within 16 million stereo frames, with
32 million across the session. Clip WAV limits stay at 60 seconds and
24 MiB. Sample playback remains an approximation of the original chain.
