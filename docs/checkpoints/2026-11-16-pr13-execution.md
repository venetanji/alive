# PR 13 Navigation Acceptance Checkpoint

The navigation coverage slice extends reviewed source
`6abf13b56ae5b68b5f0d81eb9e49e55cdc0a6497` with test commit
`99d82ac8ebfb04170fa0d50c1228ea5ff10f57be`. No application behavior changes in
this follow-up. The existing preflight now has explicit invalid-child Root
refusal/correction coverage and an actual browser save/navigation regression.

The DOM regression fails against the pre-fix implementation because Root
changes scope despite invalid child input. The real browser regression uses
normal pointer/keyboard events: blur masks the initial scope problem, but the
baseline cannot return to Root after correcting the child input. Both cases
pass with the existing PR fix. Valid root and child edits appear in the complete
downloaded document, including the corrected child value.

Verification with local Node 26.13.1 and locked Playwright 1.56.1:

- DOM: 99 passed, zero failures or skips.
- Full Node: 905 passed, 21 private-resource skips, zero failures.
- Targeted sandboxed Chromium: 17 passed, 26 private-resource skips, zero failures.
- Independent Sol review: spec compliance and code quality pass, no findings.
  The reviewer independently ran all 99 DOM cases and three hierarchy browser
  cases, and checked the baseline negative control.
- Diff whitespace check passes. Raw red/green logs, a receipt and SHA-256
  manifest are in `pr13-20261116/`.

The targeted browser selection includes hierarchy, documents, source-preflight,
source-gesture and resource-identity suites. Seven resource-identity and nineteen
source-gesture cases require private fixtures and remain skipped in this slice.
They are not native acceptance evidence. Hosted CI pins Node 22.20.0.

## Exact-Head Hosted Acceptance

Manual [run 43795434771](https://github.com/venetanji/alive/actions/runs/43795434771)
passes all three jobs at published PR head
`514ed3d7b0c1545259cd8a022e3e5a4c7623f658`, with endurance off. This head also
adds the reviewed semantic wait for clip restoration after native Undo. The
earlier run `43790724090` remains a recorded failure at that boundary; its
downstream skips and separate Arrangement overrun are retained.

Hosted main Node records 892 passes and 34 skips; sandboxed Chromium records
426 passes and 38 skips. Ultra Rust records 343 passes and five initial ignores;
Alive Rust records one pass. The private software-output case subsequently
runs and passes in the downstream CPAL gate. Native desktop, Arrangement,
Master, clip observation, saved clips, editor resources and software CPAL all
pass. No required downstream artifact is missing.

An independent audit verifies all ten archive digests against GitHub, all 475
extracted files against the archives, six recording hashes and three
observability manifests. Saved-clips measurements contain six contiguous final
stopped epochs, 11,635 callbacks, zero overruns and a maximum of 5,194,026 ns
at 512 frames / 48 kHz. Proven playing time is only 6.568796167 seconds.
Arrangement and standalone CPAL timing snapshots remain nonfinal. None of
these results qualifies endurance, physical audio or proprietary devices.

This closes the bounded PR's hosted functional acceptance. Later native-link,
settlement and geometry changes in the separate implementation branch are
outside this tested head. Raw logs, archives, reproducible audit and 506
verified checksums are retained privately in
`pr13-20261116/ci-43795434771/` beneath the existing evidence root.

The broader implementation plan is
`docs/superpowers/plans/2026-11-16-pr13-review-and-next-stage.md`. Current local
evidence confirms that ordinary native adapters and Alive source sidecar
preservation already exist. Reuse them. Complete Analog initialization,
remaining control authority, lifecycle/timing, endurance and actual Alive
admission remain separate requirements. The profile registry remains empty.

This checkpoint does not merge or release the PR, select desktop launchers,
qualify device DSP or convert historical native observations into fresh ones.
