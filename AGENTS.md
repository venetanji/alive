# Alive and Ultra

## Import from a local Live library

Read [the import guide](apps/ultra/LIVE_LIBRARY.md) and [the desktop
instructions](apps/AGENTS.md). The apps work standalone. Only use a Live
installation the user has supplied or identified for this task. Keep
installation files, generated devices, samples, catalogs, reports and
screenshots of Live outside Git. Do not download vendor binaries or change
the production registry to make an import pass.

1. On Linux x86-64 identify the installation directory containing
   `Resources/Core Library`. Set `LIVE_ROOT` to that directory. For a
   discovery-only task stop after the read-only check.
2. Run `node apps/ultra/import-live.mjs "$LIVE_ROOT"`. Report missing files,
   dependencies or mismatched hashes. For a drum-only request use
   `--drums-only` on both commands. Never skip a failed instrument check.
3. For an authorized import, run the same command with `--apply`. Use
   `--kit "505 Core Kit"` for one kit or `--instruments-only` for the synths.
   Use an absolute temporary `XDG_DATA_HOME` for tests. Keep it set through
   playback. Preserve existing .ultra files and only refresh differing
   catalogs with `--refresh-presets` when the user requested that.
4. Export `ULTRA_LIVE_RESOURCES="$LIVE_ROOT/Resources"` and build with
   `bash apps/alive/build.sh --with-live` for native instrument playback.
   Open Alive and load a preset from Instruments or Drum Racks. In Ultra
   open a generated instrument with Perform. Keep the original installed
   resources available. Test playback, save a separate session, reopen it
   and verify the selected sound before claiming persistence.
5. Report imported counts, omitted presets, partial kits and which audio
   paths you actually tested. Sample approximations, extracted layers and
   Max structure inspection do not establish complete rack or Max support.

For changes run `node --test apps/ultra/scripts/import*.test.mjs` and
`python3 -B apps/ultra/scripts/test_import_drum_racks.py`. For new native
profiles follow [the mapping workflow](docs/skills/live-device-mapping/SKILL.md).
For releases follow [the desktop runbook](docs/ultra-desktop-releases.md).
