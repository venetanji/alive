# PR 13 Follow-On Implementation Checkpoint

The Linux native library now hides symbols originating in Clockwork's Rust
static archive. Previously, debug Rust clients could import the library's Rust
drop code and bypass the client's guarded allocator counters. The unchanged
owned-CPAL-error regression failed with zero observed frees; after rebuilding
the library and relinking its clients it observes one free. The typed callback
action and warmed-fill controls still observe zero allocations and frees.

This corrects demonstrated symbol interposition and allocator observability.
It does not establish memory corruption, explain callback overruns or qualify
an instrument. The final shared-library link alone changes, on Linux, through
`--exclude-libs,libclockwork_native.a`. All 135 maintained Ultra/Alive C exports
retain their names, types, bindings and visibility. Rebuilt desktop clients and
the test executable have zero undefined Rust-mangled dynamic imports.

Old clients must retain their old library: a frozen client that imported the
previously exported Rust symbols cannot load the corrected library without
relinking. Existing snapshots and launchers have been preserved.

## Reviewed Source Slices

| Slice | Integration commit | Scope |
| --- | --- | --- |
| Delayed ordinary source settlement | `35e5a20` | Tests and controlled IPC helper only |
| Linux native archive isolation | `d58d515` | Four CMake lines; no allocator/assertion/budget change |
| Three-size Analog panel reachability | `65fd396` | Browser regression only; existing scrolling works |
| Native clips Undo synchronization | `0572bd3` | Wait for restored note and musical publication in test journey |

Each slice has an independent specification/code-quality review with no blocking
findings. The geometry test establishes focus access; its already-selected Rate
control does not independently prove keyboard selection. Native UI observations
remain a separate acceptance boundary.

Integrated source `0572bd3` passes the full Node suite: 909 passed, 21 expected
skips. Six targeted sandboxed Chromium suites pass all 62 cases with the exact
installed paired resources and pinned Analog r1 packet. The tests cover delayed
A/B edits, rejection, replacement/deletion, Save/Close/navigation, stale close
tokens, retained drafts and complete original-source state. No ordinary-host
production settlement defect was reproduced.

Fresh CMake Release native builds and the normal native suite pass using the
tested Clockwork pin `94b67500c96e105491682ec68741b5018560eab7`, Faust 2.88.0
and Rust 1.85.1. The debug Rust library suite passes 343 tests with five disclosed
ignores. An unconstrained upstream `all` build fails in unused `clockwork_comms`
with OSC disabled; the repository's normal explicit Ultra targets pass. This
failure is retained, not hidden by a dependency or configuration change.

## Current Acceptance Limits

Manual CI `43790724090` tested exact PR head `badd467` and failed in the native
saved-clips journey. Contracts passed (892 Node passes, 34 skips) and Chromium
passed (426 passes, 38 skips). The failed journey attempted slot selection after
Undo without observing restoration; editor-resource and CPAL-loopback gates
were then skipped. The reviewed test correction is separately published as
`514ed3d`; exact-head rerun `43795434771` is pending. The broader implementation
slices above have not been pushed onto the small PR acceptance branch.

That first run's Arrangement observation also retains one callback over budget
among 8,272 samples: maximum 10,725,975 ns versus a 10,666,667 ns buffer budget.
Its epoch is active/nonfinal. Functional success does not close timing acceptance.

A fresh private matching-pair Noise lifecycle exercised commit, Undo/Redo,
Save, Quit and reopen. The independent complete-203-value/document audit passes,
including raw source slot 194 remaining `12.1` and preservation of the sibling
source and unrelated graph. Its first wrapper failed during private runtime
cleanup. A subsequent observation established an owned policy D-Bus daemon
surviving wrapper-first shutdown. A private child-first correction passed the
same lifecycle with normal exits and no tracked survivors. A further explicit
daemon join is being verified separately; no maintained harness change or broad
cleanup qualification is claimed here.

Release desktop pairing, actual three-size Tauri draft/access checks, strict
final stream retirement and timing attribution remain in progress. Original
Analog initialization/control authority, all ten publication stages, endurance
and the actual Alive native-device journey remain open. The qualification
registry stays empty, Electric stays unavailable, and no physical-audio result,
merge, release or launcher selection is claimed.
