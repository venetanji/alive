#pragma once
#include "../device_profile.hpp"
#include <array>

namespace ultra {
// Electric r5 descriptor identities. Auxiliary values are not defaults.
inline constexpr std::array<UltraExternalParameter,33> ElectricLiveDeviceDescriptors{{
 {0,1,601,1,2,0.0f,30.0f,0.f},
 {1,1,605,0,2,0.0f,1.0f,0.f},
 {2,1,619,1,0,0.0f,1.0f,0.f},
 {3,1,605,2,2,0.0f,1.0f,0.f},
 {4,1,613,1,0,0.0f,1.0f,0.f},
 {5,1,613,4,0,0.0f,1.0f,0.f},
 {6,1,613,5,0,0.0f,1.0f,0.f},
 {7,1,613,2,0,0.0f,1.0f,0.f},
 {8,1,603,1,0,0.0f,1.0f,0.f},
 {9,1,604,1,0,0.0f,1.0f,0.f},
 {10,1,615,20,0,0.0f,1.0f,0.f},
 {11,1,615,23,0,0.0f,1.0f,0.f},
 {12,1,615,21,0,0.0f,1.0f,0.f},
 {13,1,615,24,0,0.0f,1.0f,0.f},
 {14,1,615,37,0,0.0f,1.0f,0.f},
 {15,1,615,13,0,0.0f,1.0f,0.f},
 {16,1,615,11,0,0.0f,1.0f,0.f},
 {17,1,615,17,0,0.0f,1.0f,0.f},
 {18,1,615,14,0,0.0f,1.0f,0.f},
 {19,1,615,3,0,0.0f,1.0f,0.f},
 {20,1,615,1,0,0.0f,1.0f,0.f},
 {21,1,616,1,0,0.0f,1.0f,0.f},
 {22,1,616,2,0,0.0f,1.0f,0.f},
 {23,1,616,11,3,0.0f,1.0f,0.f},
 {24,1,616,3,0,0.0f,1.0f,0.f},
 {25,1,616,7,0,0.0f,1.0f,0.f},
 {26,1,616,8,0,0.0f,1.0f,0.f},
 {27,1,614,1,0,0.0f,1.0f,0.f},
 {28,1,614,2,0,0.0f,1.0f,0.f},
 {29,1,614,3,0,0.0f,1.0f,0.f},
 {30,1,0,0,1,0.0f,24.0f,0.f},
 {31,1,606,1,0,0.0f,1.0f,0.f},
 {32,1,605,1,2,0.0f,48.0f,0.f},
}};
inline constexpr LiveDeviceProfile ElectricLiveDeviceProfile{
 "live12-electric-v1","Electric",1,
 "66a42b09161ca7d48861e1980523e2cb44dd4f08fbd04ac9c4231a56d79b2be8",
 unsigned(ElectricLiveDeviceDescriptors.size()),0xe0060,0xe0068,28,
 ElectricLiveDeviceDescriptors.data()
};
}
