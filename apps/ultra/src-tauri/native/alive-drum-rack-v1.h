#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct AliveDrumPadV1 {
 uint32_t note,choke,gate,frames;
 const float* samples; /* Interleaved stereo PCM at 48 kHz. */
} AliveDrumPadV1;

/* device is the configured instrument index, revision is its document revision.
 * Requires stopped device I/O and an already configured v4 session. Copies PCM. */
int alive_session_set_drum_rack_v1(uint32_t device,uint64_t revision,const AliveDrumPadV1* pads,uint32_t count);

#ifdef __cplusplus
}
#endif
