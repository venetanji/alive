# Alive + Ultra

[Hear the demo](https://venetanji.github.io/alive/) · [Releases](https://github.com/venetanji/alive/releases) · [Import guide](apps/ultra/LIVE_LIBRARY.md) · [Report a problem](https://github.com/venetanji/alive/issues)

**Alive** is a desktop music workstation for launching clips, editing MIDI
and audio, arranging songs and mixing. **Ultra** is the patch editor for
building instruments and effects you can load into Alive. Both run standalone
with a shared audio engine. No Ableton Live or Max installation is required.

![Alive with the First Light example, MIDI editor and instrument](site/alive.png)

## Early alpha

Use copies of your work. Saved formats, compatibility and audio behavior can
change. Each version tag starts builds for both apps on Linux x86-64 (DEB and
AppImage), Windows x64 (EXE) and macOS (Apple Silicon and Intel DMGs).
[GitHub Releases](https://github.com/venetanji/alive/releases) lists published
installers and their SHA-256 checksums. If no build is listed, use the source
instructions below. Windows installers are unsigned.

## Build on Linux

Use a Linux x86-64 desktop with audio available. On Ubuntu 24.04, install the
build dependencies and clone this repository. The setup scripts fetch and
check pinned Rust, CMake, Clockwork and Faust inputs.

```sh
sudo apt-get update
sudo apt-get install git build-essential pkg-config curl ca-certificates unzip xz-utils \
  python3 libjack-jackd2-dev libgtk-3-dev libwebkit2gtk-4.1-dev libasound2-dev \
  libpipewire-0.3-dev libspa-0.2-dev libclang-dev libayatana-appindicator3-dev \
  librsvg2-dev patchelf
git clone https://github.com/venetanji/alive.git
cd alive
bash apps/alive/build.sh
bash apps/alive/run.sh apps/alive/examples/two-instruments.alive
```

Press Play to hear **First Light**. Double-click a MIDI clip to edit notes.
Use Shift+Tab to switch between Clip and Device views or the two footer
triangles to show both. Open the instrument in Ultra with
`bash apps/ultra/run.sh apps/ultra/examples/subtractive.ultra`.

The build installs both local test launchers by default. Set `CI=1` for a
build without changing launchers. See [Alive](apps/alive/README.md) and
[the patch examples](apps/ultra/examples/README.md) for more.

## Optional Live import

On Linux x86-64 you can import supported devices and presets from your own
matching Windows Live 12 Suite installation. Start with the non-writing
check using Node 22+, Python 3.10+, NumPy and FFmpeg.

```sh
export LIVE_ROOT="$HOME/.wine-ableton/drive_c/ProgramData/Ableton/Live 12 Suite"
node apps/ultra/import-live.mjs "$LIVE_ROOT"
```

The [import guide](apps/ultra/LIVE_LIBRARY.md) explains how to apply the
import and build the opt-in playback adapter. There are also
[agent instructions](AGENTS.md). Analog, Electric and Tension use installed
resources. Drum Racks use converted samples. Extracted rack layers lack the
surrounding chain and macros. Ultra can inspect some Max device sources.
Full rack compatibility and Max for Live playback remain open work.

## Development

- [Desktop builds, version tags and automatic publication](docs/ultra-desktop-releases.md)
- [Session contract](apps/alive/SESSION_CONTRACT.md) and [patch protocol](apps/ultra/PATCH_PROTOCOL.md)
- [Project license](LICENSE), [licensing and notices](LICENSING.md) and [Space Grotesk license](site/OFL.txt)

This is an independent project. Vendor programs, devices and sound libraries
are not distributed with it.
