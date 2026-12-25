#include "live_device.hpp"
#include "device_profiles.hpp"
#include "live_device_source.hpp"
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <stdexcept>
#include <string>
#include <vector>

#ifndef ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL
#error Owned Live devices require the experimental native build.
#endif
namespace ultra {
namespace {
constexpr unsigned Parameters=LiveDeviceMaximumParameters,Instances=32;
bool failure(char* error,size_t capacity,const char* message)noexcept{if(error&&capacity)std::snprintf(error,capacity,"%s",message);return false;}
void require(bool ok,const char* message){if(!ok)throw std::runtime_error(message);}
uint64_t command(float value,uint32_t version){uint32_t bits=0;std::memcpy(&bits,&value,4);return(uint64_t(version)<<32)|bits;}
float value(uint64_t command){const auto bits=uint32_t(command);float result=0;std::memcpy(&result,&bits,4);return result;}
}
struct LiveDeviceBank::State {
 struct Instance {
  unsigned node=0;
  const LiveDeviceProfile* profile=nullptr;
  std::string path;
  UltraExternalDevice* device=nullptr;
  std::array<UltraExternalParameter,Parameters> descriptors{};
  std::array<std::atomic<uint64_t>,Parameters> requested{},applied{};
  std::array<UltraExternalMidi,16> notes{};unsigned note_count=0;
  std::array<unsigned,4> held{};unsigned held_count=0;
  bool fault=false; // Callback owner only, except under the quiescent fence.
  ~Instance(){ultra_external_device_close(device);}
  bool accepts(unsigned index,float v)const noexcept{
   return live_device_valid_value(*profile,index,v);
  }
  static bool note(void* raw,unsigned pitch,unsigned velocity,uint64_t)noexcept{
   auto& self=*static_cast<Instance*>(raw);if(self.fault)return false;
   if(pitch>127||velocity>127){self.fault=true;return false;}
   unsigned at=0;while(at<self.held_count&&self.held[at]<pitch)++at;
   const bool present=at<self.held_count&&self.held[at]==pitch;
   if(!velocity&&!present)return true;
   if(self.note_count==self.notes.size()||(velocity&&(present||self.held_count==self.held.size()))){self.fault=true;return false;}
   if(velocity){
    for(unsigned i=self.held_count;i>at;--i)self.held[i]=self.held[i-1];
    self.held[at]=pitch;++self.held_count;
   }else{
    for(unsigned i=at+1;i<self.held_count;++i)self.held[i-1]=self.held[i];
    --self.held_count;
   }
   self.notes[self.note_count++]={0,uint8_t(velocity?0x90:0x80),uint8_t(pitch),uint8_t(velocity),0};return true;
  }
  static bool release_notes(void* raw,uint64_t)noexcept{
   auto& self=*static_cast<Instance*>(raw);if(self.fault)return false;
   if(self.held_count>self.notes.size()-self.note_count){self.fault=true;return false;}
   for(unsigned i=0;i<self.held_count;++i)self.notes[self.note_count++]={0,0x80,uint8_t(self.held[i]),0,0};
   self.held_count=0;return true;
  }
  static bool parameter(void*,unsigned,double,uint64_t)noexcept{return false;}
  static bool sample(void* raw,double* l,double* r,uint64_t)noexcept{
   auto& self=*static_cast<Instance*>(raw);*l=*r=0;if(self.fault)return false;
   float left=0,right=0;
   const bool result=ultra_external_device_render(self.device,1,&left,&right,self.notes.data(),self.note_count);
   self.note_count=0;
   if(!result||!std::isfinite(left)||!std::isfinite(right)){self.fault=true;return false;}
   *l=left;*r=right;return true;
  }
 };
 UltraCanvasGraph graph{};
 std::vector<std::unique_ptr<Instance>> instances;
 std::atomic<uint64_t> requested_epoch{0},applied_epoch{0};
 enum HostedPhase { Idle, Staged, Applying, Applied, Refused, RestoreFailed };
 std::atomic<unsigned> hosted_phase{Idle};
 std::array<float,Parameters> hosted_values{};
 bool hosted_transient=false, transient_active=false;
 bool fault=false; // Render owner only, except under the quiescent fence.
 Instance* find(unsigned node)const noexcept{for(const auto& i:instances)if(i->node==node)return i.get();return nullptr;}
 bool apply_hosted_state()noexcept;
};
static_assert(std::atomic<uint64_t>::is_always_lock_free);
LiveDeviceBank::LiveDeviceBank(std::unique_ptr<State> state):state_(std::move(state)){}
LiveDeviceBank::~LiveDeviceBank()=default;
std::unique_ptr<LiveDeviceBank> LiveDeviceBank::prepare(const UltraCanvasGraph& graph,const UltraLiveDeviceSource* sources,unsigned count,char* error,size_t capacity){
 try{
  const char* source_error=nullptr;
  const bool source_valid=validate_live_device_sources(graph,sources,count,source_error);
  require(source_valid,source_error?source_error:"Invalid Live device sources.");
  auto next=std::make_unique<State>();next->graph=graph;
  for(unsigned i=0;i<count;++i){
   const auto& s=sources[i];auto instance=std::make_unique<State::Instance>();instance->node=s.node;instance->path=s.dll_path;
   instance->profile=live_device_profile(s.profile,s.profile_version);
   const auto& profile=*instance->profile;
   char detail[256]{};instance->device=ultra_external_device_open(s.dll_path,profile.dll_sha256,detail,sizeof detail);
   require(instance->device,detail[0]?detail:"Cannot construct Live device.");
   require(ultra_external_device_parameter_count(instance->device)==profile.parameter_count,"Live device descriptor count changed.");
   for(unsigned p=0;p<profile.parameter_count;++p){
    require(ultra_external_device_parameter(instance->device,p,&instance->descriptors[p]),"Cannot inspect Live device descriptor.");
    const auto& actual=instance->descriptors[p];const auto& expected=profile.descriptors[p];
    require(actual.index==expected.index&&actual.initialized==expected.initialized
      &&actual.tag_a==expected.tag_a&&actual.tag_b==expected.tag_b&&actual.type==expected.type
      &&actual.minimum==expected.minimum&&actual.maximum==expected.maximum,
      "Live device descriptor signature changed.");
    require(instance->accepts(p,s.values[p]),"Live device source state is outside the qualified parameter range.");
   }
   next->instances.push_back(std::move(instance));
  }
  // Validate every constructed source before any candidate receives saved state.
  for(unsigned i=0;i<count;++i){
   const auto& s=sources[i];auto& instance=next->instances[i];
   const auto& profile=*instance->profile;
   for(unsigned p=0;p<profile.parameter_count;++p){
    if(p!=profile.reserved_parameter)
     require(ultra_external_device_set_parameter(instance->device,p,s.values[p]),"Cannot restore Live device source state.");
    instance->requested[p].store(command(s.values[p],1));instance->applied[p].store(command(s.values[p],1));
   }
  }
  if(error&&capacity)error[0]=0;
  return std::unique_ptr<LiveDeviceBank>(new LiveDeviceBank(std::move(next)));
 }catch(const std::exception& e){failure(error,capacity,e.what());return nullptr;}
 catch(...){failure(error,capacity,"Live device preparation failed.");return nullptr;}
}
bool LiveDeviceBank::has(unsigned node)const noexcept{return state_->find(node);}
unsigned LiveDeviceBank::count()const noexcept{return unsigned(state_->instances.size());}
bool LiveDeviceBank::matches_note_source(const CanvasRuntime& runtime,unsigned node,const char* profile,
 unsigned version,const uint8_t* digest,uint64_t revision)const noexcept{
 if(state_->fault||state_->instances.size()!=1||runtime.failed()||runtime.plan().graph.revision!=revision)return false;
 const auto* instance=state_->find(node);
 return instance&&!instance->fault&&instance->device&&instance->profile==live_device_profile(profile,version)
  &&live_device_digest_matches(*instance->profile,digest)
  &&runtime.matches_external_binding(node,instance,State::Instance::release_notes);
}
bool LiveDeviceBank::bind(CanvasRuntime& runtime)noexcept{
 if(state_->fault)return false;
 for(const auto& i:state_->instances){const int slot=runtime.plan().find(i->node);if(i->fault||slot<0||runtime.plan().graph.nodes[unsigned(slot)].kind!=ExternalInstrument)return false;}
 unsigned bound=0;
 for(const auto& i:state_->instances){
  if(!runtime.bind_external(i->node,{i.get(),State::Instance::note,State::Instance::parameter,State::Instance::sample,nullptr,false,State::Instance::release_notes})){
   for(unsigned n=0;n<bound;++n)runtime.unbind_external(state_->instances[n]->node);
   return false;
  }
  ++bound;
 }
 return true;
}
bool LiveDeviceBank::rearm(CanvasRuntime& runtime,char* error,size_t capacity){
 // Old bindings stay silent until every fresh instance has reconstructed state.
 std::array<std::array<float,Parameters>,Instances> values{};
 std::array<UltraLiveDeviceSource,Instances> sources{};
 for(unsigned n=0;n<state_->instances.size();++n){const auto& i=*state_->instances[n];
  for(unsigned p=0;p<i.profile->parameter_count;++p)values[n][p]=value(i.requested[p].load());
  sources[n]={i.node,i.profile->version,i.profile->parameter_count,0,i.profile->id,i.path.c_str(),values[n].data()};
 }
 auto next=prepare(state_->graph,sources.data(),unsigned(state_->instances.size()),error,capacity);if(!next)return false;
 // A rearm preserves command versions: the UI need not infer a new graph revision.
 for(unsigned n=0;n<state_->instances.size();++n)for(unsigned p=0;p<state_->instances[n]->profile->parameter_count;++p){
  const auto cell=state_->instances[n]->requested[p].load();
  next->state_->instances[n]->requested[p].store(cell);next->state_->instances[n]->applied[p].store(cell);
 }
 if(!next->bind(runtime))return failure(error,capacity,"Cannot rebind Live device instances.");
 state_.swap(next->state_);return true;
}
bool LiveDeviceBank::set_states(const UltraLiveDeviceStateUpdate* updates,unsigned count,char* error,size_t capacity)noexcept{
 if(!updates||!count||count>state_->instances.size())return failure(error,capacity,"Invalid Live device state batch.");
 for(unsigned n=0;n<count;++n){
  const auto& u=updates[n];const auto* instance=state_->find(u.node);
  if(!instance||!u.values||u.parameter_count!=instance->profile->parameter_count)return failure(error,capacity,"Live device batch requires complete known source state.");
  for(unsigned prior=0;prior<n;++prior)if(updates[prior].node==u.node)return failure(error,capacity,"Duplicate Live device state update.");
  for(unsigned p=0;p<instance->profile->parameter_count;++p)if(!instance->accepts(p,u.values[p]))return failure(error,capacity,"Live device state batch is outside the qualified range.");
 }
 state_->requested_epoch.fetch_add(1);
 for(unsigned n=0;n<count;++n){auto& instance=*state_->find(updates[n].node);
  for(unsigned p=0;p<instance.profile->parameter_count;++p){const auto old=instance.requested[p].load();if(value(old)==updates[n].values[p])continue;
   auto version=uint32_t(old>>32)+1;if(!version)++version;instance.requested[p].store(command(updates[n].values[p],version));
  }
 }
 state_->requested_epoch.fetch_add(1);if(error&&capacity)error[0]=0;return true;
}
bool LiveDeviceBank::stage_hosted_state(const UltraLiveDeviceStateUpdate& update,char* error,size_t capacity,bool transient)noexcept{
 if(state_->hosted_phase.load()!=State::Idle)
  return failure(error,capacity,"A native state update is already pending.");
 const auto* instance=state_->instances.size()==1?state_->find(update.node):nullptr;
 if(!instance||!update.values||update.parameter_count!=instance->profile->parameter_count)
  return failure(error,capacity,"Native state update requires a complete owned source.");
 for(unsigned p=0;p<update.parameter_count;++p)
  if(!instance->accepts(p,update.values[p]))return failure(error,capacity,"Native state is outside the qualified range.");
 std::copy_n(update.values,update.parameter_count,state_->hosted_values.begin());
 state_->hosted_transient=transient;
 state_->hosted_phase.store(State::Staged);
 if(error&&capacity)error[0]=0;
 return true;
}
int LiveDeviceBank::finish_hosted_state(bool cancel)noexcept{
 unsigned phase=State::Staged;
 if(cancel&&state_->hosted_phase.compare_exchange_strong(phase,State::Idle))return ULTRA_LIVE_STATE_CANCELLED;
 switch(state_->hosted_phase.load()){
 case State::Staged: case State::Applying:return ULTRA_LIVE_STATE_AWAITING;
 case State::Applied:state_->hosted_phase.store(State::Idle);return ULTRA_LIVE_STATE_APPLIED;
 case State::Refused:state_->hosted_phase.store(State::Idle);return ULTRA_LIVE_STATE_REFUSED;
 case State::RestoreFailed:state_->hosted_phase.store(State::Idle);return ULTRA_LIVE_STATE_RESTORE_FAILED;
 default:return ULTRA_LIVE_STATE_UNAVAILABLE;
 }
}
bool LiveDeviceBank::State::apply_hosted_state()noexcept{
 unsigned phase=Staged;
 if(!hosted_phase.compare_exchange_strong(phase,Applying))return true;
 auto& instance=*instances.front();
 if(fault||instance.fault){hosted_phase.store(Refused);return false;}
 const unsigned count=instance.profile->parameter_count;
 std::array<unsigned,Parameters> changed{};
 unsigned touched=0;
 for(unsigned p=0;p<count;++p){
  if(p==instance.profile->reserved_parameter)continue;
  if(value(instance.applied[p].load())==hosted_values[p])continue;
  changed[touched++]=p;
  if(ultra_external_device_set_parameter(instance.device,p,hosted_values[p]))continue;
  // A refused foreign write can still have changed the attempted slot.
  bool restored=true;
  while(touched){
   const unsigned slot=changed[--touched];
   if(!ultra_external_device_set_parameter(instance.device,slot,value(instance.applied[slot].load())))restored=false;
  }
  if(!restored)fault=true;
  hosted_phase.store(restored?Refused:RestoreFailed);
  return restored;
 }
 if(!hosted_transient)requested_epoch.fetch_add(1);
 applied_epoch.fetch_add(1);
 for(unsigned p=0;p<count;++p){
  const auto requested=instance.requested[p].load();
  auto version=uint32_t(requested>>32);
  if(!hosted_transient&&value(requested)!=hosted_values[p]&&!++version)++version;
  const auto cell=command(hosted_values[p],version);
  if(!hosted_transient)instance.requested[p].store(cell);
  instance.applied[p].store(cell);
 }
 applied_epoch.fetch_add(1);
 if(!hosted_transient)requested_epoch.fetch_add(1);
 transient_active=hosted_transient;
 hosted_phase.store(Applied);
 return true;
}
unsigned LiveDeviceBank::parameters(unsigned node,UltraLiveDeviceParameterState* states,unsigned capacity)const noexcept{
 const auto* instance=state_->find(node);if(!instance||!states||capacity<instance->profile->parameter_count)return 0;
 for(unsigned attempt=0;attempt<4;++attempt){
  const auto request=state_->requested_epoch.load(),applied=state_->applied_epoch.load();if((request|applied)&1)continue;
  for(unsigned p=0;p<instance->profile->parameter_count;++p){const auto r=instance->requested[p].load(),a=instance->applied[p].load();states[p]={instance->descriptors[p],value(r),value(a),uint32_t(r>>32),uint32_t(a>>32)};}
  if(request==state_->requested_epoch.load()&&applied==state_->applied_epoch.load())return instance->profile->parameter_count;
 }
 return 0;
}
bool LiveDeviceBank::apply_pending()noexcept{
 if(!state_->apply_hosted_state())return false;
 if(state_->fault)return false;
 for(const auto& i:state_->instances)if(i->fault)return false;
 if(state_->transient_active)return true;
 std::array<std::array<uint64_t,Parameters>,Instances> cells{};
 const auto before=state_->requested_epoch.load();if(before&1)return true;
 bool changed=false;
 for(unsigned n=0;n<state_->instances.size();++n)for(unsigned p=0;p<state_->instances[n]->profile->parameter_count;++p){cells[n][p]=state_->instances[n]->requested[p].load();changed|=cells[n][p]!=state_->instances[n]->applied[p].load();}
 if(before!=state_->requested_epoch.load()||!changed)return true;
 state_->applied_epoch.fetch_add(1);
 for(unsigned n=0;n<state_->instances.size();++n)for(unsigned p=0;p<state_->instances[n]->profile->parameter_count;++p){auto& i=*state_->instances[n];
  if(p!=i.profile->reserved_parameter&&cells[n][p]!=i.applied[p].load()&&!ultra_external_device_set_parameter(i.device,p,value(cells[n][p]))){state_->fault=true;state_->applied_epoch.fetch_add(1);return false;}
 }
 for(unsigned n=0;n<state_->instances.size();++n)for(unsigned p=0;p<state_->instances[n]->profile->parameter_count;++p)state_->instances[n]->applied[p].store(cells[n][p]);
 state_->applied_epoch.fetch_add(1);return true;
}
}
