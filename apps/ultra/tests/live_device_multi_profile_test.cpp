#include "../src-tauri/native/alive-midi-edit-v1.h"
#include "../src-tauri/native/alive_session_note_inputs.h"
#include "../src-tauri/native/backend.h"
#include "../src-tauri/native/external_device/live_device.h"
#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace {
constexpr uint64_t Revision=41, Preparation=12;
struct Device {
  const char* profile;
  const char* hash;
  unsigned count;
  unsigned reserved;
};
constexpr Device Devices[]={{"live12-electric-v1","66a42b09161ca7d48861e1980523e2cb44dd4f08fbd04ac9c4231a56d79b2be8",33,UINT32_MAX},
                            {"live12-tension-v1","3bff8e94f7296812d0507e71c97286d0e98bb5d114e30376ab6b6a0f6a905e2a",130,2}};
using Values=std::array<float,203>;

Values explicit_test_state(const Device& facts,const char* path){
  char error[256]{};
  auto* device=ultra_external_device_open(path,facts.hash,error,sizeof error);
  if(!device)std::fprintf(stderr,"%s: %s\n",facts.profile,error);
  assert(device&&ultra_external_device_parameter_count(device)==facts.count);
  Values values{};
  for(unsigned p=0;p<facts.count;++p){
    UltraExternalParameter descriptor{};
    assert(ultra_external_device_parameter(device,p,&descriptor));
    assert(bool(descriptor.initialized)==(p!=facts.reserved));
    if(p==facts.reserved){assert(!ultra_external_device_set_parameter(device,p,0));continue;}
    values[p]=(descriptor.minimum+descriptor.maximum)*.5f;
    if(descriptor.type==3)values[p]=descriptor.maximum==1?1.f:std::round(values[p]);
  }
  ultra_external_device_close(device);
  return values;
}

double render(unsigned blocks){
  std::array<float,256> left{},right{};
  double energy=0;
  for(unsigned i=0;i<blocks;++i){
    assert(ultra_external_render(left.size(),left.data(),right.data()));
    for(unsigned n=0;n<left.size();++n){
      assert(std::isfinite(left[n])&&std::isfinite(right[n]));
      energy+=double(left[n])*left[n]+double(right[n])*right[n];
    }
  }
  return energy;
}

AliveSessionStateV4 snapshot(){
  AliveSessionStateV4 state{};
  state.version=4;state.struct_bytes=sizeof state;
  assert(alive_session_state_v4(&state)&&!state.fault);
  return state;
}

auto catalog(unsigned track){
  std::array<UltraLiveDeviceParameterState,203> states{};
  assert(ultra_canvas_live_device_parameters_document(track,Revision,1,states.data(),states.size())==Devices[track].count);
  return states;
}
}

int main(int argc,char** argv){
  assert(argc==3);
  std::array<Values,2> values{explicit_test_state(Devices[0],argv[1]),explicit_test_state(Devices[1],argv[2])};
  UltraCanvasGraph graph{};
  graph.revision=Revision;graph.node_count=2;graph.edge_count=2;
  graph.nodes[0].id=1;graph.nodes[0].kind=68;
  graph.nodes[1].id=2;graph.nodes[1].kind=49;std::strcpy(graph.nodes[1].text,"1 2");
  graph.edges[0]={1,0,2,0};graph.edges[1]={1,1,2,1};
  AliveSessionConfigV4 config{};
  config.version=4;config.struct_bytes=sizeof config;config.profile=config.work_policy=1;
  config.preparation_revision=Preparation;config.track_count=config.device_count=config.source_count=config.placement_count=2;
  config.length_frames=config.loop_end=96000;config.tempo_bpm=120;config.event_count=4;
  std::array<UltraLiveDeviceSource,2> sources{};
  std::array<UltraPreparedDocumentV1,2> documents{};
  AliveSessionNoteInputsV1 notes{1,sizeof notes,2,0,Preparation,{}};
  for(unsigned t=0;t<2;++t){
    const auto& facts=Devices[t];
    auto& track=config.tracks[t];track.kind=ALIVE_SESSION_V4_MIDI;track.instrument=t;track.gain=1;
    track.placement_begin=t;track.placement_count=1;
    std::fill_n(track.slots,4,ALIVE_SESSION_V4_NONE);
    auto& device=config.devices[t];device.document=t;device.kind=ALIVE_SESSION_DEVICE_INSTRUMENT;
    device.note_node=1;device.output_channels=device.output_layout=2;device.revision=Revision;
    auto& source=config.sources[t];source.track=t;source.kind=ALIVE_SESSION_V4_MIDI;source.length_frames=19200;
    source.audio_buffer=ALIVE_SESSION_V4_NONE;source.event_begin=t*2;source.event_count=2;
    config.events[t*2]={0,t,ALIVE_SESSION_NOTE_ON,t,60+t*7,100};
    config.events[t*2+1]={12000,t,ALIVE_SESSION_NOTE_OFF,t,60+t*7,0};
    config.placements[t]={t,t,0,0,0,19200,0,19200,0,19200};
    sources[t]={1,1,facts.count,0,facts.profile,argv[t+1],values[t].data()};
    documents[t]={sizeof(UltraPreparedDocumentV1),t,&graph,&sources[t],1,0};
    notes.inputs[t]={t,t,1,ALIVE_NOTE_NATIVE,1,ALIVE_NOTE_POLICY_NATIVE,Revision,{},{}};
    std::strcpy(notes.inputs[t].profile,facts.profile);
    for(unsigned i=0;i<32;++i){unsigned byte=0;assert(std::sscanf(facts.hash+2*i,"%2x",&byte)==1);notes.inputs[t].dll_sha256[i]=uint8_t(byte);}
  }
  const auto validate=[&]{return alive_session_validate_prepared_notes_v1(&config,documents.data(),2,nullptr,0,&notes);};
  values[1][2]=1;
  assert(validate()==ALIVE_SESSION_V4_BAD_SOURCE);
  values[1][2]=-0.f;
  assert(validate()==ALIVE_SESSION_V4_BAD_SOURCE);
  values[1][2]=0;
  assert(validate()==ALIVE_SESSION_V4_OK);
  char error[256]{};
  for(unsigned t=0;t<2;++t){
    const bool installed=ultra_canvas_install_live_devices_document(t,&graph,&sources[t],1,error,sizeof error);
    if(!installed)std::fprintf(stderr,"%s: %s\n",sources[t].profile,error);
    assert(installed);
  }
  assert(alive_session_configure_notes_v1(&config,nullptr,0,&notes)==ALIVE_SESSION_V4_OK);
  ultra_audio_routes(3);
  assert(ultra_external_start()&&render(4)==0);
  assert(catalog(1)[2].descriptor.initialized==0&&catalog(1)[2].requested==0);
  for(unsigned t=0;t<2;++t){
    const auto before=catalog(1-t)[0];
    const auto change=catalog(t)[0];
    values[t][0]=change.requested==change.descriptor.minimum?change.descriptor.maximum:change.descriptor.minimum;
    const UltraLiveDeviceStateUpdate update{1,Devices[t].count,values[t].data()};
    assert(!alive_session_stage_native_state_v1(Preparation, t, Revision-1, &update,error,sizeof error));
    assert(alive_session_stage_native_state_v1(Preparation,t,Revision,&update,error,sizeof error));
    render(1);
    assert(alive_session_finish_native_state_v1(Preparation,t,Revision,0)==ULTRA_LIVE_STATE_APPLIED);
    assert(catalog(t)[0].requested==values[t][0]&&catalog(t)[0].applied==values[t][0]);
    const auto other=catalog(1-t)[0];
    assert(other.requested==before.requested&&other.request_version==before.request_version);
    const AliveMidiPreviewV1 preview{1,sizeof preview,t,60+t*7,100,0,Preparation,t+1};
    assert(alive_midi_preview_v1(&preview));
    assert(render(8)>0);
    const auto state=snapshot();
    assert(state.tracks[t].mixer.peak_left>0&&state.tracks[1-t].mixer.peak_left==0);
    assert(alive_midi_release_v1(Preparation,t+1));
    render(128);
    assert(render(1)==0);
  }
  AliveSessionRequestV4 start{4,sizeof start,ALIVE_SESSION_V4_START,0,Preparation,1,0,0,{}};
  AliveSessionReceiptV4 receipt{};
  receipt.version=4;receipt.struct_bytes=sizeof receipt;
  assert(alive_session_request_v4(&start,&receipt));
  assert(render(8)>0);
  const auto playing=snapshot();
  assert(playing.playing&&playing.tracks[0].mixer.peak_left>0&&playing.tracks[1].mixer.peak_left>0);
  alive_session_stop_v4();
  assert(render(2)==0&&!snapshot().playing);
  ultra_audio_stop();
  assert(alive_session_reset());
}
