#pragma once
#include "profiles/analog.hpp"
#include "profiles/electric.hpp"
#include "profiles/tension.hpp"
#include <cstring>

namespace ultra {
inline constexpr const LiveDeviceProfile* LiveDeviceProfiles[]{
 &AnalogLiveDeviceProfile,&ElectricLiveDeviceProfile,&TensionLiveDeviceProfile,
};
inline const LiveDeviceProfile* live_device_profile(const char* id,uint32_t version)noexcept{
 if(!id)return nullptr;
 for(const auto* profile:LiveDeviceProfiles)
  if(profile->version==version&&!std::strcmp(profile->id,id)&&profile->parameter_count&&profile->parameter_count<=LiveDeviceMaximumParameters)return profile;
 return nullptr;
}
inline const LiveDeviceProfile* live_device_profile_by_digest(const char* digest)noexcept{
 if(!digest)return nullptr;
 for(const auto* profile:LiveDeviceProfiles)if(!std::strcmp(profile->dll_sha256,digest))return profile;
 return nullptr;
}
}
