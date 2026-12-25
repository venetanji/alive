# Alive and Ultra desktop builds and releases

## Scope and prerequisites

This workflow packages the existing Rust/Tauri + CPAL + Clockwork/Faust app,
not the editing-only browser preview. It preserves the shared native-library
boundary and the pinned generated Faust code. No Max/Live installation, licensed
help corpus, Faust compiler, scsynth, Steam publishing or updater service is
required. The optional JACK diagnostic remains Linux-only; desktop audio uses
CPAL on every target.

## Early alpha

The proposed first tag is `v0.1.0-alpha.1`. Confirm it against
`python3 apps/ultra/scripts/release.py check-version` before tagging.
The public packages use standalone mode on all platforms. They contain no
Live resources. Native instrument import and playback use the separate
[opt-in Linux build](../apps/ultra/LIVE_LIBRARY.md). Never upload local
libraries, private evidence or developer snapshots to a release.

## Builds

`.github/workflows/ultra-desktop.yml` runs test packaging only on manual dispatch.
Ordinary pushes and pull-request updates do not start package builds. Version
tags matching `v*` still trigger the release path described below.

In GitHub Actions, select the desktop packaging workflow (`ultra-desktop.yml`),
choose **Run workflow**, then select the branch. From an authenticated checkout:

```sh
gh workflow run ultra-desktop.yml --ref YOUR_BRANCH
```

Manual runs build test packages without publishing a release. Run both this
workflow and the separate manual **Ultra CI** workflow on the final commit when
qualifying a merge/release. All four native targets must pass:

| Runner | Rust target | Download |
| --- | --- | --- |
| Ubuntu 24.04 | x86_64-unknown-linux-gnu | DEB and AppImage |
| Windows 2022 | x86_64-pc-windows-msvc | NSIS EXE |
| macOS 26 Apple Silicon | aarch64-apple-darwin | DMG |
| macOS 26 Intel | x86_64-apple-darwin | DMG |

AppImage is not a promise of compatibility with older glibc/WebKit distributions;
the Linux baseline is Ubuntu 24.04. Windows installers are currently unsigned
and can display SmartScreen warnings. Matching MSVC release runtime DLLs are
packaged app-locally from CMake’s selected Visual Studio toolset; extracted
installer checks also inspect the native DLL’s actual runtime imports. App-local
CRT servicing requires rebuilding packages when Microsoft ships runtime security
fixes; it does not receive central redistributable servicing automatically.
Maintainers must verify the applicable Visual Studio redistribution terms before
public distribution. macOS manual builds are ad-hoc signed,
not notarized release downloads. Actual device/MIDI/latency and interactive UI
acceptance still require platform hardware testing.

Each job verifies version consistency, runs packaging-helper unit tests, checks
the complete unfiltered locked Rust dependency inventory and exact bundled notice
bytes, builds
the real native engine, checks the shared ABI with a sounding Faust voice,
note termination and stop/restart, runs Rust tests and builds the installer.
Artifacts are uploaded as `desktop-<Rust target>` for 14 days with SHA256 manifests.
A read-only job checks all eight receipts against ten exact filenames and
digests, including the committed version. Both manual runs and tag builds
produce a `verified-desktop` artifact for seven days. Only the push of a
matching version tag publishes that set to GitHub Releases.
The separate manual Ultra CI retains its browser/contracts/CPAL loopback gates.

Build dependencies: Rust 1.85.1, CMake 3.31.6, Python 3.12.10, Node 22.20.0,
Tauri CLI 2.8.4, pinned Cargo.lock, SHA256-verified Clockwork revision
94b67500c96e105491682ec68741b5018560eab7 and Faust 2.88.0 source headers.
The macOS toolchain must support C++20 jthread/stop_token; Clockwork checks this
at configure time. Native runners avoid mismatching the Clockwork Rust archive
architecture with the C++/Tauri target. No ARM Linux/Windows or universal Mac
binary is claimed. Vendored fast_float 8.0.2 supplies allocation-free, locale-
independent decimal parsing without Apple libc++ floating-point availability
constraints. Its exact upstream revision and license texts are retained.

Local packaging on an equivalent host, after installing the platform's Tauri
prerequisites and pinned build tools:

```sh
npm --prefix apps/ultra/scripts/tooling ci --ignore-scripts
python apps/ultra/scripts/release.py check-version
python apps/ultra/scripts/test_release.py
python apps/ultra/scripts/release.py build --target x86_64-unknown-linux-gnu
python apps/ultra/scripts/release.py collect --target x86_64-unknown-linux-gnu
```

Use the corresponding native target on macOS/Windows. The existing Linux
`apps/ultra/build.sh` remains the development route. Packaging generates a config
override rather than silently changing that development command into a release.

## Tag-triggered publication

1. Set the same SemVer in both apps' Cargo.toml and tauri.conf.json.
   Update both Cargo lockfiles and check the notices. Merge to main.
2. Run the manual desktop and Ultra CI workflows against that commit.
   Check each job, including the packaged session probes, signing setup
   and dependency notices. Manual packages are for testing only.
3. On the reviewed main commit an authorized maintainer can run the following
   to publish. Pushing this tag starts signing and public distribution.

```sh
git fetch origin main --tags
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" || exit 1
tag="v$(python3 apps/ultra/scripts/release.py check-version)"
python3 apps/ultra/scripts/release.py check-version --tag "$tag" &&
  git tag -a "$tag" -m "Alive and Ultra $tag" &&
  git push origin "refs/tags/$tag"
```

A version mismatch or a commit outside main stops the job. Only macOS tag
builds enter the signing environment. After all four targets and the
combined checks pass, the publish job rechecks the tag commit and SHA256SUMS,
creates a draft with ten installers and the combined checksums and publishes
it. A hyphenated version is a prerelease. Existing releases are preserved.
If upload or publication is interrupted, inspect the draft and verify its
assets before resuming. Never force an existing tag.

## macOS signing/notarization setup

Configure these **names** as repository secrets or secrets in the protected
`desktop-build` environment, following the same convention as the other apps:

- `MACOS_CERTIFICATE`: base64 Developer ID Application .p12.
- `MACOS_CERTIFICATE_PASSWORD`: exported certificate password.
- `MACOS_SIGNING_IDENTITY`: Developer ID Application identity.
- `ASC_API_KEY_P8`: App Store Connect private-key contents.
- `ASC_API_KEY_ID`: key identifier.
- `ASC_API_ISSUER_ID`: issuer identifier.

No values are stored in source. The maintainer reports that signing secrets are
configured; their contents and authenticated signing have not been inspected or tested.
Configure credentials directly in GitHub, not chat. Limit `desktop-build`
access to approved release tags; `desktop-checks` needs no secrets. Review
GitHub environment protection rules before enabling release signing.

Manual checks never enter `desktop-build` or receive signing secrets. Tag builds
fail closed when any required secret is missing. The script uses a temporary
keychain/key file, restores the keychain search list and deletes temporary
material on exit. Tauri receives APPLE_SIGNING_IDENTITY, APPLE_API_KEY,
APPLE_API_ISSUER and APPLE_API_KEY_PATH. The built app and distributed DMG are
signature-verified, notarized/stapled and assessed with Gatekeeper. Signing
cannot be proven by manual test packaging; the first authorized tag validates
that path.

## Source references

Adapted release structure, not Electron build commands:
- [Tetrilaunch desktop.yml at 20bcab7](https://github.com/venetanji/tetrilaunch/blob/20bcab7f8731daff885103020d8739aad32499e6/.github/workflows/desktop.yml)
- [Easel desktop.yml at c070a52](https://github.com/venetanji/easel-client/blob/c070a5200566beb84ec2826c9b142b30b20a7298/.github/workflows/desktop.yml)
- [Easel signing checks](https://github.com/venetanji/easel-client/blob/c070a5200566beb84ec2826c9b142b30b20a7298/scripts/sign-macos.sh)
- [Tauri macOS signing and API-key notarization](https://v2.tauri.app/distribute/sign/macos/)
- [Tauri GitHub pipeline](https://v2.tauri.app/distribute/pipelines/github/)
- [GitHub native runner architectures](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

Alive/Ultra-owned source remains AGPL-3.0-or-later. Packages retain existing
license/provenance notices. Pinned upstream source, generated Faust exceptions,
Rust dependency metadata and system-library terms remain separately applicable;
packaging is not a new license grant or an assertion that every dependency is
AGPL. Release tags provide the corresponding Alive source snapshot on GitHub.
