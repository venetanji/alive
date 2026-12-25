#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct AliveDrumPadV1 {
 uint32_t note,choke,gate,frames;
 const float* samples; /* Interleaved stereo PCM at 48 kHz. */
} AliveDrumPadV1;

/* Set bits suppress notes 0–63 and 64–127 respectively, including sounding voices. */
int alive_session_drum_mix_v1(uint32_t device,uint64_t revision,uint64_t low,uint64_t high);

/* device is the configured instrument index, revision is its document revision.
 * Requires stopped device I/O and an already configured v4 session. Copies PCM. */
int alive_session_set_drum_rack_v1(uint32_t device,uint64_t revision,const AliveDrumPadV1* pads,uint32_t count);

#ifdef __cplusplus
}
#endif
