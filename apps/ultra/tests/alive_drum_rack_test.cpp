#include "../src-tauri/native/alive_drum_rack.hpp"
#include <cassert>

int main() {
  float kick[]{1, .5f, .5f, .25f, .25f, .125f};
  float hat[]{.25f, .5f, .25f, .5f};
  float snare[]{.5f, .25f, .5f, .25f};
  const AliveDrumPadV1 pads[]{{36, 0, 0, 3, kick}, {42, 1, 0, 2, hat}, {44, 1, 1, 2, snare}};
  ultra::AliveDrumRack rack;
  assert(rack.prepare(pads, 3, 7));
  assert(rack.frames() == 7);
  kick[0] = 0; // The render owner retains its own PCM.
  rack.note_on(36, 127);
  rack.note_on(42, 127);
  assert(rack.active_voices() == 2);
  assert((rack.render() == std::array<double, 2>{1.25, 1.}));
  rack.note_off(36);
  rack.note_on(44, 127); // Same choke group replaces the open hat.
  assert(rack.active_voices() == 2);
  assert((rack.render() == std::array<double, 2>{1., .5}));
  rack.note_off(44);
  assert(rack.active_voices() == 1);
  assert((rack.render() == std::array<double, 2>{.25, .125}));
  assert(rack.active_voices() == 0);
  rack.note_on(36, 64);
  const auto soft = rack.render();
  assert(soft[0] == 64. / 127. && soft[1] == soft[0] / 2.);
  rack.note_on(36, 127);
  assert(rack.active_voices() == 1);
  assert((rack.render() == std::array<double, 2>{1., .5}));
  rack.clear();
  assert(rack.active_voices() == 0);
  assert((rack.render() == std::array<double, 2>{}));
  rack.note_on(36, 127);
  rack.silence(uint64_t{1} << 36, 0);
  assert((rack.render() == std::array<double, 2>{}));
  rack.note_on(36, 127);
  rack.note_on(42, 127);
  assert(rack.active_voices() == 1);
  assert((rack.render() == std::array<double, 2>{.25, .5}));
  rack.silence(0, 0);
  rack.note_on(36, 127);
  assert((rack.render() == std::array<double, 2>{1.25, 1.}));
  ultra::AliveDrumRack rejected;
  const AliveDrumPadV1 duplicate[]{{36,0,0,3,kick}, {36,0,0,3,kick}};
  assert(!rejected.prepare(duplicate, 2, 6));
  assert(!rejected.prepare(pads, 3, 6));
  kick[0] = std::numeric_limits<float>::infinity();
  assert(!rejected.prepare(pads, 3, 7));

  constexpr unsigned notes = 17;
  float first[]{2, 2, 2, 2};
  float rest[]{1, 1, 1, 1};
  std::array<AliveDrumPadV1, notes> wide{};
  for (unsigned note = 0; note < notes; ++note)
    wide[note] = {note, 0, 0, 2, note == 0 ? first : rest};
  assert(rack.prepare(wide.data(), wide.size(), notes * 2));
  for (unsigned note = 0; note < notes; ++note)
    rack.note_on(note, 127);
  assert(rack.active_voices() == 16);
  assert((rack.render() == std::array<double, 2>{16., 16.}));
}
