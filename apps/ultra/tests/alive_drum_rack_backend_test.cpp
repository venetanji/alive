#include "../src-tauri/native/alive-drum-rack-v1.h"
#include "../src-tauri/native/alive-midi-edit-v1.h"
#include "../src-tauri/native/backend.h"
#include "../src-tauri/native/canvas_message.hpp"
#include <algorithm>
#include <array>
#include <cassert>
#include <cstring>
#include <vector>

int main() {
  UltraCanvasGraph graph{};
  graph.revision = 42;
  graph.node_count = 2;
  graph.nodes[0] = {1, ultra::PolyNote, 0, 0, 4., 0., 0.};
  graph.nodes[1] = {2, ultra::SignalDac, 0, 0, 0., 0., 0.};
  std::strcpy(graph.nodes[1].text, "1 2");
  assert(ultra_canvas_install_document(0, &graph));

  AliveSessionConfigV4 config{};
  config.version = 4;
  config.struct_bytes = sizeof config;
  config.profile = config.work_policy = 1;
  config.track_count = config.device_count = 1;
  config.preparation_revision = 17;
  config.length_frames = config.loop_end = 96000;
  config.tempo_bpm = 120;
  config.tracks[0].kind = ALIVE_SESSION_V4_MIDI;
  config.tracks[0].gain = 1;
  std::fill_n(config.tracks[0].slots, 4, ALIVE_SESSION_V4_NONE);
  auto& device = config.devices[0];
  device.kind = ALIVE_SESSION_DEVICE_INSTRUMENT;
  device.note_node = 1;
  device.output_channels = device.output_layout = 2;
  device.revision = graph.revision;
  assert(alive_session_configure_v4(&config, nullptr, 0));

  std::vector<float> sample(64000, .25f);
  auto accented = sample;
  accented[0] = accented[1] = .75f;
  const AliveDrumPadV1 pads[]{{36, 0, 0, 32000, sample.data()}, {44, 0, 1, 32000, sample.data()},
                            {38, 0, 0, 32000, accented.data()}};
  assert(!alive_session_set_drum_rack_v1(0, graph.revision-1, pads, 2));
  assert(alive_session_set_drum_rack_v1(0, graph.revision, pads, 3));
  assert(!alive_session_set_drum_rack_v1(0, graph.revision, nullptr, 2));
  std::fill(sample.begin(), sample.end(), 0.f);

  ultra_audio_routes(3);
  assert(ultra_external_start());
  assert(!alive_session_set_drum_rack_v1(0, graph.revision, pads, 2));
  std::array<float, 1024> left{}, right{};
  auto render = [&] {
    assert(ultra_external_render(left.size(), left.data(), right.data()));
    return *std::max_element(left.begin(), left.end());
  };
  auto voices = [] {
    AliveSessionStateV4 state{};
    state.version = 4;
    state.struct_bytes = sizeof state;
    assert(alive_session_state_v4(&state));
    assert(!state.playing);
    return state.tracks[0].mixer.active_voices;
  };

  assert(render() == 0);
  AliveMidiPreviewV1 preview{1, sizeof(AliveMidiPreviewV1), 0, 36, 127, 0, config.preparation_revision, 1};
  assert(alive_midi_preview_v1(&preview));
  assert(render() == .25f && voices() == 1);
  assert(alive_midi_release_v1(config.preparation_revision, preview.serial));
  for (unsigned block = 0; block < 25; ++block)
    assert(render() == .25f && voices() == 1);
  for (unsigned block = 0; block < 7; ++block)
    render();
  assert(render() == 0 && voices() == 0);

  preview.pitch = 44;
  ++preview.serial;
  assert(alive_midi_preview_v1(&preview));
  assert(render() == .25f && voices() == 1);
  assert(alive_midi_release_v1(config.preparation_revision, preview.serial));
  assert(render() == 0 && voices() == 0);

  preview.pitch = 36;
  ++preview.serial;
  assert(alive_midi_preview_v1(&preview));
  assert(render() == .25f && voices() == 1);
  alive_session_stop_v4();
  assert(render() == 0 && voices() == 0);

  auto tap = [&] (unsigned pitch) {
    preview.pitch = pitch;
    ++preview.serial;
    assert(alive_midi_preview_v1(&preview));
    assert(alive_midi_release_v1(config.preparation_revision, preview.serial));
  };
  tap(38);
  assert(render() == .75f && voices() == 1);
  tap(38);
  assert(render() == .75f && left[1] == .25f && voices() == 1);
  alive_session_stop_v4();
  assert(render() == 0 && voices() == 0);

  tap(44);
  assert(render() == .25f && left[0] == .25f && left[1] == 0 && voices() == 0);
  tap(38);
  tap(36);
  assert(render() == .25f && voices() == 1); // Only the newest pending request plays.
  alive_session_stop_v4();
  assert(render() == 0 && voices() == 0);
  tap(38);
  alive_session_stop_v4();
  assert(render() == 0 && voices() == 0);

  ultra_audio_stop();
  assert(alive_session_reset());
  assert(!alive_session_set_drum_rack_v1(0, graph.revision, pads, 2));

  ++config.preparation_revision;
  config.source_count = config.placement_count = config.tracks[0].placement_count = 1;
  config.event_count = 2;
  config.sources[0].kind = 1;
  config.sources[0].audio_buffer = ALIVE_SESSION_V4_NONE;
  config.sources[0].length_frames = 8192;
  config.sources[0].event_count = config.event_count;
  config.placements[0] = {0, 0, 0, 0, 0, 8192, 0, 8192, 0, 8192};
  config.events[0] = {0, 0, ALIVE_SESSION_NOTE_ON, 0, 36, 127};
  config.events[1] = {4096, 0, ALIVE_SESSION_NOTE_OFF, 0, 36, 0};
  assert(alive_session_configure_v4(&config, nullptr, 0));
  std::fill(sample.begin(), sample.end(), .25f);
  assert(alive_session_set_drum_rack_v1(0, graph.revision, pads, 2));
  assert(ultra_external_start());
  assert(render() == 0);
  AliveSessionRequestV4 request{};
  request.version = 4;
  request.struct_bytes = sizeof request;
  request.preparation_revision = config.preparation_revision;
  request.request_serial = 1;
  request.kind = ALIVE_SESSION_V4_START;
  AliveSessionReceiptV4 receipt{};
  receipt.version = 4;
  receipt.struct_bytes = sizeof receipt;
  assert(alive_session_request_v4(&request, &receipt));
  assert(render() == .25f);
  // Live pad mixing must affect ongoing arrangement audio and honor rack identity.
  assert(!alive_session_drum_mix_v1(0, graph.revision-1, uint64_t{1} << 36, 0));
  assert(!alive_session_drum_mix_v1(1, graph.revision, uint64_t{1} << 36, 0));
  assert(render() == .25f);
  assert(alive_session_drum_mix_v1(0, graph.revision, uint64_t{1} << 36, 0));
  assert(render() == 0);
  assert(alive_session_drum_mix_v1(0, graph.revision, 0, 0));
  assert(render() == 0); // Unmuting never resurrects an interrupted voice.
  request.kind = ALIVE_SESSION_V4_SEEK;
  ++request.request_serial;
  request.position = 2048;
  assert(alive_session_request_v4(&request, &receipt));
  assert(render() == 0); // Seeking into a held drum note does not re-trigger it.
  ultra_audio_stop();
}
