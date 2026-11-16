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

A separately frozen matching Release desktop pair also builds successfully
with Rust 1.85.1 and two Cargo jobs. Its unchanged Release Rust library suite
passes 343 tests with five ignores. Both clients have zero undefined
Rust-mangled dynamic imports and resolve the adjacent accepted native library.
Pair manifest SHA-256 is
`8767fe0f3369945cf70f318d64cacb75d77fb60c28ed7b7034fcdfcbfca153ba`.
Its build source is `da07362`; subsequent integration differences in runtime
source paths are test files only. Prior pairs and selected launchers remain
unchanged.

## Current Acceptance Limits

Manual CI `43790724090` tested exact PR head `badd467` and failed in the native
saved-clips journey. Contracts passed (892 Node passes, 34 skips) and Chromium
passed (426 passes, 38 skips). The failed journey attempted slot selection after
Undo without observing restoration; editor-resource and CPAL-loopback gates
were then skipped. The reviewed test correction is separately published as
`514ed3d`; exact-head rerun `43795434771` passes all three jobs and all required
downstream gates. Independent auditing verifies all ten artifact archives,
475 extracted files and required recording/observability manifests. Detailed
counts and limits are in `2026-11-16-pr13-execution.md`. The broader implementation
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
daemon join, including refusal under Python optimization and retained process
identities, passes independent review and the subsequent three-size native runs.
No maintained harness change or claim about the original portal/rm failure's
cause follows from that bounded private repair.

Actual Release Tauri/WebKit runs at 800x600, 1280x800 and 1440x900 now pass
ordinary control access, real Tab selection from another module to Rate,
hide/show preservation and access to the bottom sidebar action. They retain
invalid numeric draft text, selection, caret and focus through refused Save and
resize, then cancel without changing the complete document. At 800 pixels the
existing responsive CSS hides the notice; that run observes the refusal message
only after temporarily widening to 900 pixels and then verifies restored 800px
draft retention. Each size separately passes Noise edit/acknowledgement,
Undo/Redo, Save, Quit and reopen with exact 203-value/revision, sibling and whole
graph audits. Raw wrapper/app exits are zero and owned-survivor checks are empty.

These checks required corrections to the private acceptance helper, not CSS:
the hidden 1px keyboard button is not a pointer target, focus selects its module
before Space, and hidden panels are absent from native accessibility. Failed
runs remain retained. Visible controls use exact owned native/accessibility
hits; real Tab establishes selection. Only Noise is writable. Hidden DOM mount
identity, rejected Boolean panel drafts and internal DSP readback remain
unclaimed. Private evidence is under `pr13-20261116/native-geometry-*`.

The first Release Arrangement diagnostic collects an inactive, quiescent final
epoch with 13,368 callbacks and one overrun: maximum 16,454,651 ns at 512 frames
and 48 kHz. Its wrapper then fails on an observation after the intended Quit;
a separately reviewed adapter correction preserves early-disappearance errors.
The second attempt stops at the existing Audio details native input guard
before retirement. Both retain raw failures and clean owned-process teardown.
The third attempt completes the unchanged two-process journey in 498.5 seconds,
with raw wrapper and runner exits zero, normal Quit in both processes, final
inactive/quiescent epochs and no tracked survivors. Frozen-input postflight,
policy-session join and private-runtime removal pass. Initial retirement records
29,820 callbacks, three overruns and an 11,730,011 ns maximum; reopened retirement
records 3,661 callbacks, two overruns and a 13,606,597 ns maximum. Both retain
512-frame buffers at 48 kHz. These five overruns leave timing acceptance open.

The run credits only 15.485915 and 1.032091 proven-playing seconds respectively;
the complete journey does not satisfy the 1,800-second endurance gate. A separate
read-only scheduler sampler observes one identified `pw_out` worker in each
process using normal scheduling (policy 0, realtime priority 0). Its sampled
metadata and explicit coverage gaps cannot attribute individual overruns.
Private evidence is under `pr13-20261116/timing-cleanup-release-da07362-opt-safe-r3`
and `pr13-20261116/timing-r3-coordinator`. A private, default-off CPU/event
diagnostic is being prepared; it does not change the accepted build or budgets.

Original Analog initialization/control authority, all ten publication stages,
endurance and the actual Alive native-device journey remain open. The
qualification registry stays empty, Electric stays unavailable, and no
physical-audio result, merge, release or launcher selection is claimed.

The subsequent private attribution run and prepared original-host controller
are recorded in `2026-11-16-pr13-pause.md`. That run completes with zero overruns
but does not explain the earlier failures. The user requested pausing at this
checkpoint; full qualification remains incomplete.
