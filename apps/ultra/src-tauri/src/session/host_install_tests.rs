use super::*;
use std::path::Path;

fn example() -> PreparedSession {
    super::super::read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../../alive/examples/two-instruments.alive")).unwrap()
}

#[test]
#[ignore = "requires the native-instrument test backend and installed Analog DLL"]
fn saved_analog_plays_after_host_install_and_reopen() {
    if super::super::native_master::fresh_ignored_process("session::host::install_tests::saved_analog_plays_after_host_install_and_reopen") { return; }
    let _guard = crate::tests::NATIVE_FFI_TEST_LOCK.lock().unwrap();
    use super::super::workspaces::{ChainV4, ClipNote, ClipRegionV4, PlacementV4, SourceV4};
    use serde_json::json;
    let folder = std::env::temp_dir().join(format!("alive-analog-host-{}", std::process::id()));
    std::fs::create_dir(&folder).unwrap();
    let source_path = folder.join("Analog.ultra");
    let session_path = folder.join("Analog.alive");
    let mut values = crate::canvas::live_device::ANALOG_DESCRIPTORS.iter()
        .map(|&(_, _, _, min, _)| min).collect::<Vec<_>>();
    for (index, value) in [(0, 4.), (1, 1./6.), (2, 0.65), (3, 3.), (4, 12.), (5, 0.5),
        (7, 1.), (11, 0.5), (26, 0.5), (28, 1.), (30, 3.), (31, 12.), (34, 0.5),
        (36, 0.5), (45, 0.65), (46, 1.), (52, 1.), (65, 1.), (68, 0.7), (71, 0.5),
        (82, 0.5), (87, 1.), (96, 1.), (97, 1.), (98, 0.2), (99, 1.), (108, 1.),
        (109, 1.), (110, 0.2), (113, 3.), (114, 12.), (117, 0.5), (119, 0.5),
        (121, 1.), (128, 0.65), (129, 1.), (135, 1.), (148, 1.), (151, 0.7),
        (154, 0.5), (165, 0.5), (170, 1.), (179, 1.), (180, 1.), (181, 0.2),
        (182, 1.), (191, 1.), (192, 1.), (193, 0.2), (194, 12.1)] {
        values[index] = value;
    }
    let patch = json!({"version":1,"profile":"ultra-canvas-v1",
        "presentation":{"version":1,"openOnLoad":false,"size":{"width":640,"height":120},"items":[]},
        "nodes":[{"id":1,"type":"live_device","x":0,"y":0,"params":{"device":"Analog","state":{
            "version":1,"profile":"live12-analog-v1",
            "dllSha256":"4528afb1fbc78d49ed92161ed13ae1df50606e2e2b2c4f28caeca0cbc1476133",
            "guiSha256":"75940fa314699a5fe0f37a6b0ee904bd7cc2ee87fc42acce2c8cea61df55563f",
            "graphicsSha256":"ec6ed560b42b1497fd976beff38d86424aa0c2ef59e4995e3d10ba9b68535c9d",
            "values":values}}},{"id":2,"type":"signal_dac","x":100,"y":0,"params":{"channels":"1 2"}}],
        "edges":[{"from":1,"outlet":0,"to":2,"inlet":0},{"from":1,"outlet":1,"to":2,"inlet":1}],
        "device":{"version":2,"kind":"instrument","id":"org.alive.analog-test","name":"Analog",
            "midi":{"input":{"kind":"nativeInstrument","node":1,"inlet":0,"profile":"live12-analog-v1","profileVersion":1},"output":null},
            "audio":{"input":null,"output":{"channels":2,"layout":"stereo"}},"parameters":[],"presets":[]}});
    std::fs::write(&source_path, serde_json::to_vec(&patch).unwrap()).unwrap();
    let mut saved = example().saved;
    saved.score.tempo = 120.;
    saved.score.length_beats = 2.;
    saved.score.loop_end_beats = 2.;
    saved.score.tracks.truncate(1);
    let track = &mut saved.score.tracks[0];
    track.slots = [None, None, None, None];
    track.effects.clear();
    track.chain = ChainV4::Midi { instrument: Some(DeviceInstance {
        instance_id: "track-1-instrument".into(), path: "Analog.ultra".into(),
        id: "org.alive.analog-test".into(), version: 2,
        source_sha256: prepare::fingerprint(&patch).unwrap(), parameters: Default::default(),
        drum_mix: Default::default(), native_sources: Default::default(), bypassed: false,
    }) };
    let track_id = track.id.clone();
    saved.score.sources = vec![SourceV4::Midi { id: "analog-clip".into(), track_id: track_id.clone(),
        name: "Analog clip".into(), length_beats: 2., automation: vec![],
        notes: vec![ClipNote { id: "analog-note".into(), beat: 0., duration: 1., pitch: 60, velocity: 100 }] }];
    saved.score.placements = vec![PlacementV4 { id: "analog-placement".into(), track_id,
        source_id: "analog-clip".into(), start: 0., duration: 2., region: ClipRegionV4::full(2.) }];
    saved.launch = Default::default();
    super::super::save(&session_path, &saved, &session_path).unwrap();
    let mut host = Host::default();
    let mut reference = None;
    for request_serial in 1..=2 {
        let prepared = super::super::read(&session_path).unwrap();
        assert_eq!(prepared.devices[0].live_devices[0].state.values[194], 12.1_f32);
        host.install(prepared).unwrap();
        assert_eq!(unsafe { native::ultra_external_start() }, 1);
        let request = native::RequestV4 { kind: native::V4_START, request_serial,
            preparation_revision: host.preparation_revision, ..Default::default() };
        let mut receipt = native::ReceiptV4::default();
        assert_eq!(unsafe { native::alive_session_request_v4(&request, &mut receipt) }, 1,
            "Start {request_serial} was refused with status {} and error {}", receipt.status, receipt.error);
        let (mut left, mut right) = ([0.0_f32; 1024], [0.0_f32; 1024]);
        assert_eq!(unsafe { native::ultra_external_render(1024, left.as_mut_ptr(), right.as_mut_ptr()) }, 1);
        assert!(left.iter().chain(&right).all(|value| value.is_finite()));
        assert!(left.iter().any(|value| value.abs() > 0.00001));
        assert!(right.iter().any(|value| value.abs() > 0.00001));
        if let Some((before_left, before_right)) = reference {
            assert_eq!(left, before_left);
            assert_eq!(right, before_right);
        }
        reference = Some((left, right));
        if request_serial == 2 {
            use std::sync::atomic::{AtomicBool, Ordering};
            let id = "track-1-instrument";
            let mut history = super::super::history::History::default();
            let (source, _) = host.native_panel_source(id, 1).unwrap();
            let original = serde_json::to_value(source).unwrap();
            let mut invalid = original.clone();
            invalid["values"][5] = json!(999.);
            assert!(host.commit_native_panel(id, 1, invalid, &mut history).is_err());
            assert!(!history.view().can_undo);
            let (current, _) = host.native_panel_source(id, 1).unwrap();
            assert_eq!(serde_json::to_value(current).unwrap(), original);

            let mut next = original;
            next["values"][5] = json!(0.25);
            let mut before = native::StateV4::default();
            assert_eq!(unsafe { native::alive_session_state_v4(&mut before) }, 1);
            let done = AtomicBool::new(false);
            std::thread::scope(|scope| {
                struct FinishRender<'a>(&'a AtomicBool);
                impl Drop for FinishRender<'_> {
                    fn drop(&mut self) { self.0.store(true, Ordering::Release); }
                }
                let callback = scope.spawn(|| {
                    let (mut left, mut right) = ([0.0_f32; 64], [0.0_f32; 64]);
                    let mut audible = false;
                    while !done.load(Ordering::Acquire) {
                        assert_eq!(unsafe { native::ultra_external_render(64, left.as_mut_ptr(), right.as_mut_ptr()) }, 1);
                        audible |= left.iter().chain(&right).any(|sample| sample.abs() > 0.00001);
                        std::thread::sleep(std::time::Duration::from_millis(1));
                    }
                    audible
                });
                let finish_render = FinishRender(&done);
                let mut drag = next.clone();
                drag["values"][5] = json!(0.375);
                let transient = host.preview_native_panel(id, 1, None, drag.clone()).unwrap();
                let (current, catalog) = host.native_panel_source(id, 1).unwrap();
                assert_eq!(current.values[5], 0.5);
                let catalog = serde_json::to_value(catalog).unwrap();
                let row = catalog["parameters"].as_array().unwrap().iter().find(|row| row["index"] == 5).unwrap();
                assert_eq!(row["value"], json!(0.5));
                assert_eq!(row["applied"], json!(0.375));
                assert!(!history.view().can_undo);
                assert!(host.cancel_native_panel_preview(Some(transient)).unwrap());
                assert!(host.preview_native_panel(id, 1, Some(transient), drag.clone()).is_err());
                let transient = host.preview_native_panel(id, 1, None, drag.clone()).unwrap();
                let mut original = next.clone();
                original["values"][5] = json!(0.5);
                assert!(!host.finish_native_panel(id, 1, Some(transient), original, &mut history).unwrap());
                assert!(!history.view().can_undo);
                let transient = host.preview_native_panel(id, 1, None, drag.clone()).unwrap();
                assert!(host.expire_native_panel_preview(std::time::Instant::now() + std::time::Duration::from_secs(3)).unwrap());
                assert!(host.preview_native_panel(id, 1, Some(transient), drag.clone()).is_err());
                let transient = host.preview_native_panel(id, 1, None, drag).unwrap();
                let changed = host.finish_native_panel(id, 1, Some(transient), next, &mut history);
                drop(finish_render);
                assert!(callback.join().unwrap());
                assert!(changed.unwrap());
            });
            let mut after = native::StateV4::default();
            assert_eq!(unsafe { native::alive_session_state_v4(&mut after) }, 1);
            assert_eq!(after.playing, 1);
            assert_eq!(after.fault, 0);
            assert!(after.absolute_frame > before.absolute_frame);
            assert_eq!(after.preparation_revision, before.preparation_revision);
            assert_eq!(after.devices[0].revision, before.devices[0].revision);
            assert!(history.view().can_undo);
            let (current, _) = host.native_panel_source(id, 1).unwrap();
            assert_eq!(current.values[5], 0.25);
            assert_eq!(current.values[194], 12.1_f32);
            let prepared = host.prepared.as_ref().unwrap();
            super::super::save(&session_path, &prepared.saved, &session_path).unwrap();
            let reopened = super::super::read(&session_path).unwrap();
            assert_eq!(reopened.devices[0].live_devices[0].state.values[5], 0.25);
            assert_eq!(reopened.devices[0].live_devices[0].state.values[194], 12.1_f32);
        }
        unsafe { native::ultra_audio_stop() };
    }
    assert_eq!(unsafe { native::alive_session_reset() }, 1);
    assert_eq!(unsafe { crate::ultra_canvas_close_document(0) }, 1);
    std::fs::remove_dir_all(folder).unwrap();
}

#[test]
fn candidate_preparation_failure_retains_the_configured_session() {
    if super::super::native_master::fresh_process("session::host::install_tests::candidate_preparation_failure_retains_the_configured_session") { return; }
    let _guard = crate::tests::NATIVE_FFI_TEST_LOCK.lock().unwrap();
    let original = example();
    let mut host = Host::default();
    host.install(original.clone()).unwrap();
    let revision = host.preparation_revision;
    let roots = host.revisions;
    // A different serialized owner is still finishing its prepared transaction.
    let pending = DocumentBatch::prepare(&[]).unwrap();
    let mut candidate = original.clone();
    candidate.saved.master.gain = 0.5;
    let result = host.install(candidate);
    drop(pending);
    assert!(result.err().expect("The pending preparation must refuse replacement").contains("pending"));
    assert_eq!(host.preparation_revision, revision);
    assert_eq!(host.revisions, roots);
    assert_eq!(host.prepared.as_ref().unwrap().saved, original.saved);
    let mut state = native::StateV4::default();
    assert_eq!(unsafe { native::alive_session_state_v4(&mut state) }, 1);
    assert_eq!(state.preparation_revision, revision);
    // A failed preparation releases no installed roots and does not poison retry.
    host.install(original).unwrap();
}

#[test]
fn explicit_native_notes_are_refused_before_replacement_and_preserve_revisions() {
    if super::super::native_master::fresh_process("session::host::install_tests::explicit_native_notes_are_refused_before_replacement_and_preserve_revisions") { return; }
    let _guard = crate::tests::NATIVE_FFI_TEST_LOCK.lock().unwrap();
    let mut limits = native::NoteLimitsV1::default();
    assert_eq!(unsafe { native::alive_session_note_limits_v1(native::V4_PROFILE_2X4, &mut limits) }, 0);
    if limits.features & native::NOTE_FEATURE_NATIVE_ADMITTED != 0 { return; }
    let original=example();
    let mut host=Host::default();host.install(original.clone()).unwrap();
    let revisions=host.revisions;
    let preparation_revision=host.preparation_revision;
    let bank_revision=host.bank_revision;
    let owned_roots=host.owned_roots;
    let mut patch=serde_json::json!({"version":1,"profile":"ultra-canvas-v1",
        "presentation":{"version":1,"openOnLoad":false,"size":{"width":640,"height":120},"items":[]},
        "nodes":[{"id":1,"type":"live_device","x":0,"y":0,"params":{"device":"Analog","state":{
            "version":1,"profile":"live12-analog-v1",
            "dllSha256":"4528afb1fbc78d49ed92161ed13ae1df50606e2e2b2c4f28caeca0cbc1476133",
            "guiSha256":"5ec872d673fd5f4f5f05787e4245c56e172ff2663c2d4493e94d598b883114e6",
            "graphicsSha256":"a0b8aa480aa3d21f093b416ea59b3f200d2e2466936f95d886a554bffe875cb7",
            "values":vec![0.;203]}}},
            {"id":2,"type":"signal_dac","x":100,"y":0,"params":{"channels":"1 2"}}],
        "edges":[{"from":1,"outlet":0,"to":2,"inlet":0},{"from":1,"outlet":1,"to":2,"inlet":1}]});
    patch["device"]=serde_json::json!({"version":2,"kind":"instrument","id":original.devices[0].manifest.id,
        "name":"Authored native test instrument","midi":{"input":{"kind":"nativeInstrument","node":1,"inlet":0,
            "profile":"live12-analog-v1","profileVersion":1},"output":null},
        "audio":{"input":null,"output":{"channels":2,"layout":"stereo"}},"parameters":[],"presets":[]});
    let compiled=crate::canvas::prepare(patch.clone()).unwrap();
    let manifest=crate::canvas::device::host_manifest(&patch,&compiled.native,&compiled.live_devices).unwrap();
    let mut candidate=original.clone();
    candidate.devices[0].patch=patch;candidate.devices[0].graph=compiled.native;
    candidate.devices[0].live_devices=compiled.live_devices;candidate.devices[0].manifest=manifest;
    // A pending batch makes any attempted foreign preparation fail independently.
    let pending=DocumentBatch::prepare(&[]).unwrap();
    let error=host.admit(&candidate).err().expect("native notes remain closed");
    assert!(error.message.contains("Native instrument note inputs are not admitted"),"{}",error.message);
    assert!(host.install(candidate).unwrap_err().contains("Native instrument note inputs are not admitted"));
    drop(pending);
    assert_eq!(host.revisions,revisions);assert_eq!(host.preparation_revision,preparation_revision);
    assert_eq!(host.bank_revision,bank_revision);assert_eq!(host.owned_roots,owned_roots);
    assert_eq!(host.prepared.as_ref().unwrap().saved,original.saved);
    let mut state=native::StateV4::default();
    assert_eq!(unsafe{native::alive_session_state_v4(&mut state)},1);
    assert_eq!(state.preparation_revision,preparation_revision);
    for (index,_) in original.devices.iter().enumerate(){assert_eq!(state.devices[index].revision,revisions[index]);}
    host.install(original).unwrap();
}

#[test]
fn prospective_admission_reserves_graph_and_preparation_revisions_for_rollback() {
    let candidate = example();
    let mut host = Host::default();
    host.revisions[0] = u64::MAX - 1;
    assert!(host.validate(&candidate).err().expect("A rollback needs a second graph revision").contains("revision exhausted"));
    host.revisions[0] = 0;
    host.preparation_revision = u64::MAX - 1;
    assert!(host.validate(&candidate).err().expect("A rollback needs a second preparation revision").contains("revision exhausted"));
}

#[test]
fn rollback_can_use_the_last_available_graph_and_preparation_revisions() {
    if super::super::native_master::fresh_process("session::host::install_tests::rollback_can_use_the_last_available_graph_and_preparation_revisions") { return; }
    let _guard = crate::tests::NATIVE_FFI_TEST_LOCK.lock().unwrap();
    let original = example();
    let mut host = Host::default();
    host.install(original.clone()).unwrap();
    host.revisions[..original.devices.len()].fill(u64::MAX - 2);
    host.preparation_revision = u64::MAX - 2;
    test_fail_after_reset(1);
    let error = host.install(original.clone()).unwrap_err();
    assert!(error.contains("prior session retained"), "{error}");
    assert_eq!(host.preparation_revision, u64::MAX);
    assert!(host.revisions[..original.devices.len()].iter().all(|revision| *revision == u64::MAX));
    assert_eq!(host.prepared.as_ref().unwrap().saved, original.saved);
    let mut state = native::StateV4::default();
    assert_eq!(unsafe { native::alive_session_state_v4(&mut state) }, 1);
    assert_eq!(state.preparation_revision, u64::MAX);
    assert!(host.validate(&original).is_err());
}

#[test]
fn failed_replacement_restores_roots_removed_by_the_candidate() {
    if super::super::native_master::fresh_process("session::host::install_tests::failed_replacement_restores_roots_removed_by_the_candidate") { return; }
    let _guard = crate::tests::NATIVE_FFI_TEST_LOCK.lock().unwrap();
    let original = example();
    let mut host = Host::default();
    host.install(original.clone()).unwrap();
    let roots = host.revisions;
    let mut smaller = original.saved.clone();
    let removed = smaller.score.tracks.pop().unwrap().id;
    smaller.score.sources.retain(|source| source.track_id() != removed);
    smaller.score.placements.retain(|placement| placement.track_id != removed);
    let candidate = super::super::prepare(&smaller, &original.origin).unwrap();
    assert_eq!(candidate.devices.len(), 1);
    test_fail_after_reset(1);
    assert!(host.install(candidate.clone()).unwrap_err().contains("prior session retained"));
    assert_eq!(host.prepared.as_ref().unwrap().saved, original.saved);
    let mut state = native::StateV4::default();
    assert_eq!(unsafe { native::alive_session_state_v4(&mut state) }, 1);
    assert_eq!(state.device_count, 2);
    assert_eq!(state.devices[0].revision, roots[0] + 2);
    assert_eq!(state.devices[1].revision, roots[1] + 1);
    assert!(host.owned_roots[0] && host.owned_roots[1]);
    host.install(candidate).unwrap();
    assert!(!host.owned_roots[1]);
    assert_eq!(unsafe { native::alive_session_state_v4(&mut state) }, 1);
    assert_eq!(state.device_count, 1);
}
