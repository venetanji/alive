#pragma once
#include "alive-drum-rack-v1.h"
#include <algorithm>
#include <atomic>
#include <array>
#include <cmath>
#include <limits>
#include <vector>

namespace ultra {
class AliveDrumRack {
 static constexpr unsigned Keys=128;
 static constexpr unsigned Voices=16;
 static constexpr unsigned MaxPadFrames=48000 * 128;
 static constexpr unsigned MaxRackFrames=16000000;
 struct Pad {unsigned offset=0,frames=0,choke=0;bool gate=false;};
 struct Voice {unsigned note=Keys,position=0;double gain=0;};
 std::array<Pad,Keys> pads_{};
 std::array<Voice,Voices> voices_{};
 std::vector<float> pcm_;
 // The control thread can change pad routing while the audio thread owns the voices.
 static_assert(std::atomic<uint64_t>::is_always_lock_free);
 std::atomic<uint64_t> silent_[2]{};
 bool silent(unsigned note)const noexcept{
  return (silent_[note/64].load(std::memory_order_relaxed)>>(note%64))&1;
 }
 public:
 static constexpr unsigned MaxSessionFrames=32000000;

 explicit AliveDrumRack(uint64_t identity=0):revision(identity){}
 const uint64_t revision;
 void silence(uint64_t low,uint64_t high)noexcept{
  silent_[0].store(low,std::memory_order_relaxed);
  silent_[1].store(high,std::memory_order_relaxed);
 }
 bool prepare(const AliveDrumPadV1* pads,unsigned count,unsigned frame_budget){
  if(count>Keys||(!pads&&count))return false;
  std::array<Pad,Keys> layout{};
  const unsigned budget=std::min(frame_budget,MaxRackFrames);
  unsigned offset=0;
  for(unsigned i=0;i<count;++i){
   const auto& pad=pads[i];
   if(pad.note>=Keys||pad.choke>16||pad.gate>1||!pad.frames||pad.frames>MaxPadFrames||
      pad.frames>budget-offset||!pad.samples||layout[pad.note].frames)return false;
   layout[pad.note]={offset,pad.frames,pad.choke,bool(pad.gate)};
   offset+=pad.frames;
  }
  std::vector<float> pcm;
  pcm.reserve(size_t(offset)*2);
  for(unsigned i=0;i<count;++i){
   const auto& pad=pads[i];
   for(size_t j=0;j<size_t(pad.frames)*2;++j){
    const float value=pad.samples[j];
    if(!std::isfinite(value)||std::abs(value)>4)return false;
    pcm.push_back(value);
   }
  }
  pads_=layout;pcm_.swap(pcm);silence(0,0);clear();return true;
 }

 unsigned frames()const noexcept{return unsigned(pcm_.size()/2);}
 void clear()noexcept{voices_.fill({});}
 unsigned active_voices()const noexcept{
  return unsigned(std::count_if(voices_.begin(),voices_.end(),[](const Voice& voice){return voice.note<Keys;}));
 }
 void note_on(unsigned note,unsigned velocity)noexcept{
  if(note>=Keys||!velocity||velocity>127||!pads_[note].frames||silent(note))return;
  const unsigned choke=pads_[note].choke;
  Voice* free=nullptr;
  Voice* oldest=&voices_.front();
  for(auto& voice:voices_){
   if(voice.note<Keys&&(voice.note==note||(choke&&pads_[voice.note].choke==choke)))voice={};
   if(voice.note==Keys&&!free)free=&voice;
   if(voice.position>oldest->position)oldest=&voice;
  }
  *(free?free:oldest)={note,0,double(velocity)/127.};
 }
 void note_off(unsigned note)noexcept{
  if(note>=Keys||!pads_[note].gate)return;
  for(auto& voice:voices_)if(voice.note==note)voice={};
 }
 std::array<double,2> render()noexcept{
  std::array<double,2> signal{};
  for(auto& voice:voices_){
   if(voice.note>=Keys)continue;
   if(silent(voice.note)){voice={};continue;}
   const auto& pad=pads_[voice.note];
   const auto offset=size_t(pad.offset+voice.position)*2;
   signal[0]+=pcm_[offset]*voice.gain;
   signal[1]+=pcm_[offset+1]*voice.gain;
   if(++voice.position==pad.frames)voice={};
  }
  return signal;
 }
};
}
