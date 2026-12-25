#include "../src-tauri/native/external_device/live_device.h"
#include "../src-tauri/native/backend.h"
#include "../src-tauri/native/canvas_message.hpp"
#ifdef ULTRA_ALIVE_NATIVE_TEST
#include "../src-tauri/native/alive-midi-edit-v1.h"
#include "../src-tauri/native/alive_session_note_inputs.h"
#include <memory>
#endif
#include <array>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace {
constexpr const char* Hash="4528afb1fbc78d49ed92161ed13ae1df50606e2e2b2c4f28caeca0cbc1476133";
UltraCanvasGraph graph(unsigned revision,unsigned id=1){
 UltraCanvasGraph g{};g.revision=revision;g.node_count=2;g.edge_count=2;
 g.nodes[0].id=id;g.nodes[0].kind=68;g.nodes[1].id=id+1;g.nodes[1].kind=ultra::SignalDac;
 std::strcpy(g.nodes[1].text,"1 2");g.edges[0]={id,0,id+1,0};g.edges[1]={id,1,id+1,1};return g;
}
float initial(unsigned index,const UltraExternalParameter& d){
 switch(index){
  case 0:return 4;case 1:return 1.f/6;
  case 2:case 45:case 128:return .65f;
  case 3:case 30:case 113:return 3;
  case 4:case 31:case 114:return 12;
  case 5:case 11:case 26:case 34:case 36:case 71:case 82:case 117:case 119:case 154:case 165:return .5f;
  case 35:case 118:return .5f; // Oscillator keyboard tracking at 100%.
  case 7:case 28:case 46:case 65:case 87:case 99:case 129:case 148:case 170:case 182:
  case 52:case 135:case 96:case 97:case 108:case 109:case 179:case 180:case 191:case 192:return 1;
  case 68:case 151:return .7f;case 98:case 110:case 181:case 193:return .2f;case 121:return 1;
  default:return d.minimum;
 }
}
double render(unsigned blocks){
 std::array<float,256> l{},r{};double energy=0;
 for(unsigned b=0;b<blocks;++b){assert(ultra_external_render(l.size(),l.data(),r.data()));for(unsigned i=0;i<l.size();++i){assert(std::isfinite(l[i])&&std::isfinite(r[i]));energy+=l[i]*l[i]+r[i]*r[i];}}
 return energy;
}
#ifdef ULTRA_ALIVE_NATIVE_TEST
template<size_t N> double power_at(const std::array<float,N>& samples,double frequency){
 const double coefficient=2*std::cos(2*std::acos(-1.)*frequency/48000);
 double current=0,previous=0;
 for(float sample:samples){
  const double next=sample+coefficient*current-previous;
  previous=current;current=next;
 }
 return current*current+previous*previous-coefficient*current*previous;
}
void expect_pitch(const char* context,unsigned note){
 std::array<float,2048> left{},right{};
 for(unsigned offset=0;offset<left.size();offset+=256)
  assert(ultra_external_render(256,left.data()+offset,right.data()+offset));
 for(unsigned i=0;i<left.size();++i){
  const double window=.5-.5*std::cos(2*std::acos(-1.)*i/(left.size()-1));
  left[i]*=window;right[i]*=window;
 }
 const double expected=440*std::exp2((double(note)-69)/12);
 for(const auto& samples:{&left,&right}){
  double peak=0;unsigned measured=0;
  for(unsigned hz=100;hz<=850;++hz){
   const double power=power_at(*samples,hz);
   if(power>peak){peak=power;measured=hz;}
  }
  std::fprintf(stderr,"%s MIDI %u: measured %u Hz, expected %.2f Hz\n",context,note,measured,expected);
  assert(peak>1e-3&&std::abs(measured-expected)<=2);
 }
}
void alive_playback(const char* dll,std::array<float,203> values){
 assert(alive_session_reset());
 auto c=std::make_unique<AliveSessionConfigV4>();
 c->version=4;c->struct_bytes=sizeof(*c);c->profile=c->work_policy=1;
 c->preparation_revision=1;c->tempo_bpm=120;c->length_frames=16384;
 c->loop_enabled=1;c->loop_end=8192;
 constexpr unsigned track_count=2;
 c->track_count=c->device_count=c->source_count=c->placement_count=c->slot_count=track_count;
 c->event_count=2*track_count;
 const auto patch=graph(2);
 auto first_values=values;first_values[194]=12.1f;values[194]=24.f;
 values[28]=0;values[111]=1;values[148]=1; // Audition oscillator 2 on the other root.
 const std::array<UltraLiveDeviceSource,track_count> sources{{
  {1,1,203,0,"live12-analog-v1",dll,first_values.data()},
  {1,1,203,0,"live12-analog-v1",dll,values.data()},
 }};
 std::array<UltraPreparedDocumentV1,track_count> documents{};
 AliveSessionNoteInputsV1 notes{1,sizeof notes,track_count,0,1,{}};
 for(unsigned t=0;t<track_count;++t){
  auto& track=c->tracks[t];track.kind=ALIVE_SESSION_V4_MIDI;track.instrument=t;
  track.gain=1;track.placement_begin=t;track.placement_count=1;
  for(auto& slot:track.slots)slot=ALIVE_SESSION_V4_NONE;
  track.slots[0]=t;
  auto& instrument=c->devices[t];instrument.kind=ALIVE_SESSION_DEVICE_INSTRUMENT;
  instrument.document=t;instrument.note_node=1;instrument.revision=patch.revision;
  instrument.output_channels=instrument.output_layout=2;
  auto& clip=c->sources[t];clip.kind=ALIVE_SESSION_V4_MIDI;clip.track=t;clip.length_frames=8192;
  clip.audio_buffer=ALIVE_SESSION_V4_NONE;clip.event_begin=2*t;clip.event_count=2;
  c->events[2*t]={0,t,ALIVE_SESSION_NOTE_ON,t,69+4*t,100};
  c->events[2*t+1]={7168,t,ALIVE_SESSION_NOTE_OFF,t,69+4*t,0};
  c->placements[t]={t,t,0,0,0,8192,0,8192,0,8192};
  c->slots[t]={t,t,1,0,0,8192,0,8192};
  documents[t]={sizeof(UltraPreparedDocumentV1),t,&patch,&sources[t],1,0};
  auto& input=notes.inputs[t];input={t,t,1,ALIVE_NOTE_NATIVE,1,ALIVE_NOTE_POLICY_NATIVE,patch.revision,{},{}};
  std::strcpy(input.profile,sources[t].profile);
  for(unsigned i=0;i<32;++i){unsigned byte=0;assert(std::sscanf(Hash+2*i,"%2x",&byte)==1);input.dll_sha256[i]=uint8_t(byte);}
  assert(!alive_session_validate_device_v2(&instrument,&patch));
 }
 const int admitted=alive_session_validate_prepared_notes_v1(c.get(),documents.data(),track_count,nullptr,0,&notes);
 if(admitted)std::fprintf(stderr,"Alive Analog prospective admission status %d\n",admitted);
 assert(admitted==ALIVE_SESSION_V4_OK);
 char error[256]{};
 for(unsigned t=0;t<track_count;++t){
  const bool installed=ultra_canvas_install_live_devices_document(t,&patch,&sources[t],1,error,sizeof error);
  if(!installed)std::fprintf(stderr,"Alive Analog document install: %s\n",error);
  assert(installed);
 }
 assert(alive_session_configure_notes_v1(c.get(),nullptr,0,&notes)==ALIVE_SESSION_V4_OK);
 assert(ultra_external_start()&&render(8)==0);
 const auto preview=[](unsigned track,unsigned pitch,uint64_t serial){
  const AliveMidiPreviewV1 request{1,sizeof request,track,pitch,100,0,1,serial};
  assert(alive_midi_preview_v1(&request));
 };
 const auto preview_state=[] {
  AliveMidiStateV1 result{};result.version=1;result.struct_bytes=sizeof result;
  assert(alive_midi_state_v1(&result));return result;
 };
 const auto transport=[](unsigned kind,uint64_t serial,uint64_t position=0){
  AliveSessionRequestV4 request{};request.version=4;request.struct_bytes=sizeof request;
  request.kind=kind;request.preparation_revision=1;request.request_serial=serial;request.position=position;
  AliveSessionReceiptV4 receipt{};receipt.version=4;receipt.struct_bytes=sizeof receipt;
  assert(alive_session_request_v4(&request,&receipt)&&receipt.status==ALIVE_SESSION_V4_QUEUED);
 };
 const auto track_action=[](unsigned action,uint64_t serial){
  AliveSessionRequestV4 request{};request.version=4;request.struct_bytes=sizeof request;
  request.kind=ALIVE_SESSION_V4_TRACK_ACTIONS;request.track_mask=1;
  request.preparation_revision=1;request.request_serial=serial;
  request.tracks[0]={action,action==ALIVE_SESSION_V4_LAUNCH?0u:ALIVE_SESSION_V4_NONE};
  AliveSessionReceiptV4 receipt{};receipt.version=4;receipt.struct_bytes=sizeof receipt;
  assert(alive_session_request_v4(&request,&receipt)&&receipt.status==ALIVE_SESSION_V4_QUEUED);
 };
 AliveSessionStateV4 state{};state.version=4;state.struct_bytes=sizeof state;
 AliveMidiLimitsV1 limits{};limits.version=1;limits.struct_bytes=sizeof limits;
 assert(alive_midi_limits_v1(&limits)&&limits.available&&limits.preparation_revision==1);
 preview(0,72,1);assert(render(8)>0);expect_pitch("Preview track 1",72);
 assert(alive_session_state_v4(&state)&&!state.fault&&!state.playing&&state.position==0);
 assert(state.tracks[0].mixer.peak_left>0&&state.tracks[1].mixer.peak_left==0);
 auto held=preview_state();assert(held.preview_active&&held.preview_serial==1&&held.preview_pitch==72);
 assert(alive_midi_release_v1(1,1));render(1);assert(!preview_state().preview_active);
 render(110);assert(render(1)==0);
 // The bank rejects a duplicate held pitch, so retriggering checks the Off.
 preview(0,72,2);assert(render(8)>0&&preview_state().preview_active);
 preview(0,72,3);assert(render(1)>0&&preview_state().preview_serial==3);
 assert(alive_midi_release_v1(1,2));assert(render(1)>0&&preview_state().preview_active);
 preview(1,67,4);assert(render(8)>0);expect_pitch("Preview track 2",67);
 assert(alive_session_state_v4(&state)&&!state.fault&&state.tracks[0].mixer.peak_left==0&&state.tracks[1].mixer.peak_left>0);
 const auto preview_stop=alive_session_stop_v4();assert(render(8)==0&&!preview_state().preview_active);
 assert(alive_session_state_v4(&state)&&state.applied_stop_epoch==preview_stop);
 preview(1,67,5);assert(render(8)>0&&preview_state().preview_active);
 render(376);assert(!preview_state().preview_active);
 preview(1,67,6);assert(render(8)>0&&preview_state().preview_active);
 // Start at an Arrangement note of the same pitch while Preview still holds it.
 preview(0,69,7);render(1);assert(preview_state().preview_active);
 assert(alive_session_mixer(1,1,1,0));
 transport(ALIVE_SESSION_V4_START,1);assert(render(8)>0&&!preview_state().preview_active);
 expect_pitch("Arrangement track 1",69);
 assert(alive_session_state_v4(&state)&&!state.fault&&state.playing&&state.tracks[0].mixer.peak_left>0);
 preview(0,69,8);assert(render(1)>0);
 held=preview_state();
 if(!held.preview_active||held.preview_error)
  std::fprintf(stderr,"Rolling Preview status: active=%u error=%u\n",held.preview_active,held.preview_error);
 assert(held.preview_active&&held.preview_serial==8&&held.preview_error==0);
 assert(alive_midi_release_v1(1,8));assert(render(1)>0&&!preview_state().preview_active);
 preview(0,72,9);assert(render(2)>0);
 held=preview_state();
 if(!held.preview_active||held.preview_error) {
  assert(alive_session_state_v4(&state));
  std::fprintf(stderr,"Distinct rolling Preview: active=%u error=%u serial=%llu position=%llu\n",held.preview_active,
     held.preview_error,(unsigned long long)held.preview_serial,(unsigned long long)state.position);
 }
 assert(held.preview_active&&held.preview_serial==9&&held.preview_pitch==72);
 assert(alive_midi_release_v1(1,8));assert(render(1)>0&&preview_state().preview_active);
 assert(alive_midi_release_v1(1,9));assert(render(1)>0&&!preview_state().preview_active);
 render(5);
 const auto sample=[] {float left=0,right=0;assert(ultra_external_render(1,&left,&right));};
 for(uint64_t serial=10;serial<=14;++serial){
  preview(0,unsigned(62+serial),serial);sample();
  assert(preview_state().preview_active&&preview_state().preview_serial==serial);
 }
 preview(0,77,15);sample();
 held=preview_state();assert(held.preview_active&&held.preview_serial==14&&held.preview_error==ALIVE_MIDI_LIMIT);
 assert(alive_midi_release_v1(1,14));sample();assert(!preview_state().preview_active);
 assert(alive_session_state_v4(&state)&&!state.fault&&state.tracks[0].mixer.peak_left>0);
 render(4); // Let the saturated Preview window expire before testing transport.
 assert(alive_session_mixer(1,1,0,0));
 transport(ALIVE_SESSION_V4_SEEK,2,1024);assert(render(8)>0);
 assert(alive_session_state_v4(&state)&&state.receipts[2].status==ALIVE_SESSION_V4_APPLIED);
 const auto stop=alive_session_stop_v4();assert(render(8)==0);
 assert(alive_session_state_v4(&state)&&!state.fault&&!state.playing&&state.applied_stop_epoch==stop);
 transport(ALIVE_SESSION_V4_START,3);assert(render(8)>0);
 assert(alive_session_state_v4(&state)&&!state.fault&&state.playing);
 assert(state.tracks[0].mixer.peak_left>0&&state.tracks[1].mixer.peak_left>0);
 track_action(ALIVE_SESSION_V4_TRACK_STOP,4);assert(render(13)>0);
 assert(alive_session_state_v4(&state)&&!state.fault&&state.tracks[0].active_source==ALIVE_SESSION_V4_NONE);
 assert(state.receipts[4].status==ALIVE_SESSION_V4_APPLIED);
 assert(state.tracks[0].mixer.peak_left==0&&state.tracks[1].mixer.peak_left>0);
 expect_pitch("Arrangement track 2",73);
 track_action(ALIVE_SESSION_V4_LAUNCH,5);assert(render(33)>0);
 assert(alive_session_state_v4(&state));
 if(state.tracks[0].active_slot!=0)
  std::fprintf(stderr,"Alive launch status=%u error=%u pos=%llu fault=%u\n",state.receipts[5].status,
   state.receipts[5].error,(unsigned long long)state.position,state.fault);
 assert(!state.fault&&state.tracks[0].active_slot==0);
 assert(state.receipts[5].status==ALIVE_SESSION_V4_APPLIED);
 assert(state.tracks[0].mixer.peak_left>0&&state.tracks[1].mixer.peak_left>0);
 render(2);
 transport(ALIVE_SESSION_V4_SEEK,6,7680);assert(render(8)>0);
 assert(alive_session_state_v4(&state)&&!state.fault&&state.position<7680);
 assert(state.receipts[6].status==ALIVE_SESSION_V4_APPLIED);
 assert(state.tracks[1].mixer.peak_left>0);
 std::array<UltraLiveDeviceParameterState,203> observed{};
 for(unsigned t=0;t<track_count;++t){
  assert(ultra_canvas_live_device_parameters_document(t,patch.revision,1,observed.data(),observed.size())==203);
  assert(observed[194].requested==sources[t].values[194]&&observed[194].applied==sources[t].values[194]);
 }
 ultra_audio_stop();assert(alive_session_reset());
 for(unsigned t=0;t<track_count;++t)assert(ultra_canvas_close_document(t));
 std::puts("PASS: Alive Preview drives both installed Analog roots and releases on Off, expiry, Stop, and Start");
 std::puts("PASS: two installed Analog instances play Alive MIDI through Start, Seek, Stop, Launch and loop");
}
#endif
}
int main(int argc,char** argv){
 assert(argc==2);char error[512]{};
 auto* device=ultra_external_device_open(argv[1],Hash,error,sizeof error);if(!device){std::fprintf(stderr,"%s\n",error);return 1;}
 std::array<float,203> values{};
 for(unsigned p=0;p<values.size();++p){UltraExternalParameter d{};assert(ultra_external_device_parameter(device,p,&d));values[p]=initial(p,d);}
 ultra_external_device_close(device);
 auto first=graph(1),second=graph(1,3);
 UltraLiveDeviceSource a{1,1,203,0,"live12-analog-v1",argv[1],values.data()},b=a;b.node=3;
 assert(!ultra_canvas_install_document(0,&first)); // An owned source cannot be omitted.
 assert(ultra_canvas_install_live_devices_document(0,&first,&a,1,error,sizeof error));
 assert(ultra_canvas_install_live_devices_document(1,&second,&b,1,error,sizeof error));
 assert(ultra_canvas_live_devices_count_document(0)==1&&ultra_canvas_live_devices_count_document(1)==1);
 std::array<UltraLiveDeviceParameterState,203> state{};
 assert(ultra_canvas_live_device_parameters_document(0,1,1,state.data(),state.size())==203);
 assert(!ultra_canvas_live_device_parameters_document(0,2,1,state.data(),state.size()));
 assert(ultra_external_start());assert(render(8)==0);
 const double note[2]={60,100};assert(ultra_canvas_event_document(0,1,1,0,2,note));assert(render(12)>0);
 // Failed live installation preserves both admitted documents and their source state.
 first.revision=2;assert(!ultra_canvas_install_live_devices_document(0,&first,&a,1,error,sizeof error));
 assert(!ultra_canvas_close_document(0));
 auto changed=values;changed[1]=0;
 UltraLiveDeviceStateUpdate update{1,203,changed.data()};
 assert(!ultra_canvas_live_devices_set_states_document(0,2,&update,1,error,sizeof error));
 assert(ultra_canvas_live_devices_set_states_document(0,1,&update,1,error,sizeof error));
 assert(ultra_canvas_live_device_parameters_document(0,1,1,state.data(),state.size())==203&&state[1].requested==0);
 render(1);assert(ultra_canvas_live_device_parameters_document(0,1,1,state.data(),state.size())==203&&state[1].applied==0);
 assert(ultra_canvas_stop_document(0));assert(render(4)==0);
 ultra_audio_stop();assert(ultra_canvas_live_devices_rearm_document(0,error,sizeof error));
 assert(ultra_canvas_close_document(0));assert(ultra_canvas_live_devices_count_document(0)==0);
 assert(ultra_canvas_live_devices_count_document(1)==1);
 assert(ultra_external_start());assert(render(4)==0);
 assert(ultra_canvas_event_document(1,1,3,0,2,note));assert(render(12)>0);
 ultra_audio_stop();assert(ultra_canvas_close_document(1));
 std::puts("PASS: owned Analog sources install transactionally, edit live, stop/rearm, and close independently across ordinary Ultra documents");
#ifdef ULTRA_ALIVE_NATIVE_TEST
 alive_playback(argv[1],values);
#endif
}
