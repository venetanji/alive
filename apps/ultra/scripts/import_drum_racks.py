"""Prepare local Ableton Drum Rack samples for Alive. Requires NumPy and FFmpeg."""
import argparse
from collections import defaultdict
from functools import lru_cache
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import unicodedata
import xml.etree.ElementTree as ET

import numpy as np


RATE = 48000
MAX_SECONDS = 128
MAX_RACK_FRAMES = 16_000_000
MAX_XML = 16 * 1024 * 1024
SAMPLE_SUFFIXES = {'.wav', '.aif', '.aiff', '.aifc', '.flac'}
LIVE_RESOURCES = Path(os.environ.get('ULTRA_LIVE_RESOURCES') or
                      Path.home() / '.wine-ableton/drive_c/ProgramData/Ableton/Live 12 Suite/Resources')
DEFAULT_CORE = LIVE_RESOURCES / 'Core Library'
DEFAULT_DATA = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local/share')) / 'alive'


def read_preset(path):
    with path.open('rb') as stream:
        magic = stream.read(2)
        stream.seek(0)
        if magic == b'\x1f\x8b':
            with gzip.GzipFile(fileobj=stream) as packed:
                data = packed.read(MAX_XML + 1)
        else:
            data = stream.read(MAX_XML + 1)
    if len(data) > MAX_XML:
        raise ValueError('preset XML exceeds 16 MiB')
    if data.startswith((b'\xff\xfe', b'\xfe\xff')):
        data = data.decode('utf-16').encode()
    if re.search(rb'<!DOCTYPE|<!ENTITY', data, re.I):
        raise ValueError('preset XML declarations are unsupported')
    return ET.fromstring(data)


def value(node, path, default=None):
    if node is None:
        return default
    element = node.find(path)
    if element is None:
        return default
    field = element.find('Manual')
    return (field if field is not None else element).get('Value', default)


def number(node, path, default=0):
    result = float(value(node, path, default))
    if not math.isfinite(result):
        raise ValueError(f'invalid value for {path}')
    return result


def flag(node, path, default=False):
    return value(node, path, 'true' if default else 'false') == 'true'


def ascii_name(name, limit=64):
    normalized = unicodedata.normalize('NFKD', name)
    raw = re.sub(r'[^ -~]', '', normalized).strip()
    return raw[:limit].strip() or 'Drum Rack'


def wave_bytes(samples):
    data = samples.astype('<f4', copy=False).tobytes()
    fmt = struct.pack('<HHIIHH', 3, 2, RATE, RATE * 8, 8, 32)
    return (b'RIFF' + struct.pack('<I', 36 + len(data)) + b'WAVEfmt ' +
            struct.pack('<I', len(fmt)) + fmt + b'data' + struct.pack('<I', len(data)) + data)


def decode_wav(data):
    if data[:4] != b'RIFF' or data[8:12] != b'WAVE':
        raise ValueError('FFmpeg did not return a WAV')
    pos, metadata = 12, None
    while pos + 8 <= len(data):
        kind = data[pos:pos + 4]
        size, = struct.unpack_from('<I', data, pos + 4)
        pos += 8
        if kind == b'fmt ' and size >= 16 and pos + 16 <= len(data):
            metadata = struct.unpack_from('<HHIIHH', data, pos)
        if kind == b'data' and metadata is not None:
            encoding, channels, rate, _, _, bits = metadata
            if encoding not in (3, 65534) or bits != 32 or channels not in (1, 2) or not rate:
                raise ValueError('source must be mono or stereo audio')
            payload = data[pos:pos + size]
            if not payload or len(payload) % (channels * 4):
                raise ValueError('incomplete WAV audio payload')
            return rate, np.frombuffer(payload, dtype='<f4').reshape(-1, channels)
        pos += size + size % 2
    raise ValueError('missing WAV audio payload')


@lru_cache(maxsize=20)
def decode_sample(path, ffmpeg):
    output = subprocess.run(
        [ffmpeg, '-v', 'error', '-nostdin', '-threads', '1', '-i', str(path), '-map', '0:a:0',
         '-t', str(MAX_SECONDS + 1), '-c:a', 'pcm_f32le', '-f', 'wav', 'pipe:1'],
        capture_output=True, timeout=30, check=True,
    )
    rate, pcm = decode_wav(output.stdout)
    if len(pcm) > MAX_SECONDS * rate or not np.isfinite(pcm).all():
        raise ValueError('source exceeds duration bound or contains nonfinite audio')
    return rate, pcm


def resolve_sample(ref, core):
    path = Path(value(ref, 'FileRef/RelativePath', '').replace('\\', '/'))
    if path.is_absolute() or not path.parts or path.parts[0] != 'Samples' or '..' in path.parts:
        raise ValueError('sample is outside the Core Library Samples directory')
    result = (core / path).resolve()
    if not result.is_relative_to(core) or result.suffix.lower() not in SAMPLE_SUFFIXES or not result.is_file():
        raise ValueError(f'missing installed sample {path.name}')
    return result


def mixer(branch):
    device = branch.find('MixerPreset/*/Device/AudioBranchMixerDevice')
    return (number(device, 'Volume', 1), number(device, 'Panorama'),
            flag(device, 'Speaker', True) and flag(device, 'On', True))


def zone_contains(zone, field, position, default_min=0):
    minimum = number(zone, field + '/Min', default_min)
    maximum = number(zone, field + '/Max', 127)
    return minimum <= position <= maximum


def render_layer(ref, core, ffmpeg, source_start, source_end, semitones, gain, pan, reverse=False,
                 fade_in=0, fade_out=0):
    path = resolve_sample(ref, core)
    rate, pcm = decode_sample(path, ffmpeg)
    start, end = source_start, source_end
    if not 0 <= start < end <= 1 or not -72 <= semitones <= 72 or not 0 <= gain <= 64:
        raise ValueError('sample range, tuning or level exceeds the supported bounds')
    pcm = pcm[round(start * len(pcm)):round(end * len(pcm))]
    if not len(pcm):
        raise ValueError('empty sample range')
    if reverse:
        pcm = pcm[::-1]
    step = rate / RATE * math.exp2(semitones / 12)
    count = math.ceil(len(pcm) / step)
    if count > MAX_SECONDS * RATE:
        raise ValueError(f'prepared sample exceeds {MAX_SECONDS} seconds')
    if step == 1:
        result = pcm.copy()
    else:
        indices = np.arange(count) * step
        source = np.arange(len(pcm))
        result = np.column_stack([np.interp(indices, source, channel) for channel in pcm.T])
    if result.shape[1] == 1:
        result = np.repeat(result, 2, axis=1)
    balance = np.clip(pan, -1, 1)
    result *= (gain * (1 - max(0, balance)), gain * (1 + min(0, balance)))
    for duration, frames in [(fade_in, result), (fade_out, result[::-1])]:
        length = min(len(result), round(duration * RATE))
        if length > 1:
            frames[:length] *= np.linspace(0, 1, length)[:, None]
    return path.stem, result.astype(np.float32, copy=False)


def render_simpler(device, render, send, volume, pan, issues):
    playback = int(number(device, 'Globals/PlaybackMode'))
    if playback not in (0, 1) or number(device, 'SimplerSlicing/PlaybackMode'):
        raise ValueError('Simpler slicing or playback mode is unsupported')
    if flag(device, 'Filter/IsOn'):
        issues.add('Simpler filters are omitted.')
    if flag(device, 'Pitch/Envelope/IsOn') or flag(device, 'Lfo/IsOn'):
        issues.add('Simpler pitch envelopes and LFO modulation are omitted.')
    if number(device, 'VolumeAndPan/VolumeVelScale'):
        issues.add('Sampler-specific velocity curves are replaced by Alive velocity gain.')
    parts = device.findall('Player/MultiSampleMap/SampleParts/MultiSamplePart')
    if flag(device, 'Player/MultiSampleMap/RoundRobin'):
        issues.add('Round-robin selection is replaced by a fixed sample layer mix.')
    if len(parts) > 1:
        issues.add('Sampler ranges use the pad note and velocity 100; valid simultaneous layers are mixed.')
    volume *= 10 ** (number(device, 'VolumeAndPan/Volume') / 20)
    pan += number(device, 'VolumeAndPan/Panorama')
    tuning = number(device, 'Pitch/TransposeKey') + number(device, 'Pitch/TransposeFine') / 100
    for part in parts:
        if not flag(part, 'IsActive', True) or not zone_contains(part, 'KeyRange', send):
            continue
        if not zone_contains(part, 'VelocityRange', 100, 1):
            continue
        if not zone_contains(part, 'SelectorRange', number(device, 'Player/SampleSelector')):
            issues.add('Simpler sample selector ranges omit nonselected layers.')
            continue
        ref = part.find('SampleRef')
        total = number(ref, 'DefaultDuration')
        if total <= 0:
            raise ValueError('sample length is missing')
        start = number(part, 'SampleStart') / total
        end = (number(part, 'SampleEnd', total - 1) + 1) / total
        if flag(device, 'Player/LoopModulators/IsModulated'):
            span = end - start
            start += span * number(device, 'Player/LoopModulators/SampleStart')
            end = min(end, start + span * number(device, 'Player/LoopModulators/SampleLength', 1))
        if flag(part, 'SampleWarpProperties/IsWarped'):
            issues.add('Warp timing is omitted; samples retain their unwarped timing.')
        if flag(device, 'Player/LoopModulators/LoopOn') or number(part, 'SustainLoop/Mode'):
            issues.add('Sample loops are omitted; each sample traverses its range once.')
        tuning_layer = tuning + (send-number(part, 'RootKey', 60)) * number(part, 'TuneScale', 100) / 100
        tuning_layer += number(part, 'Detune') / 100
        shot = device.find('VolumeAndPan/OneShotEnvelope')
        envelope = device.find('VolumeAndPan/Envelope')
        is_classic_gate = playback == 0 and number(envelope, 'ReleaseTime', 10000) < 1000
        if playback == 0 and (is_classic_gate or number(envelope, 'SustainLevel', 1) != 1):
            issues.add('Classic amplitude envelopes use sample fade and gate approximation.')
        gate = is_classic_gate or playback == 1 and number(shot, 'SustainMode') != 0
        name, samples = render(ref, start, end, tuning_layer, volume * number(part, 'Volume', 1),
                               pan + number(part, 'Panorama'), flag(device, 'Player/Reverse'),
                               number(shot, 'FadeInTime') / 1000 if playback == 1 else number(envelope, 'AttackTime') / 1000,
                               number(shot, 'FadeOutTime') / 1000 if playback == 1 else 0)
        yield value(part, 'Name', name) or name, samples, gate


def render_drum_cell(device, render, volume, pan, issues):
    ref = device.find('UserSample/Value/SampleRef')
    if flag(device, 'Voice_Filter_On'):
        issues.add('Drum Sampler filters are omitted.')
    if flag(device, 'Effect_On'):
        issues.add('Drum Sampler effects are omitted.')
    issues.add('Drum Sampler envelope and velocity curves use sample fade and Alive velocity gain.')
    start = number(device, 'Voice_PlaybackStart')
    end = min(1, start + number(device, 'Voice_PlaybackLength', 1))
    tuning = number(device, 'Voice_Transpose') + number(device, 'Voice_Detune') / 100
    name, samples = render(ref, start, end, tuning,
                           volume * number(device, 'Voice_Gain', 1) * 10 ** (number(device, 'Volume') / 20),
                           pan + number(device, 'Pan'), False, number(device, 'Voice_Envelope_Attack'))
    return name, samples, False


def render_branch(branch, send, gain, pan, render, issues):
    volume, balance, audible = mixer(branch)
    if not audible:
        issues.add('Muted chains are omitted.')
        return
    gain *= volume
    pan += balance
    if pan:
        issues.add('Mixer panning is approximated by stereo balance.')
    if branch.find('MixerPreset/*/Device/*/SendInfos/*') is not None:
        issues.add('Chain sends and return routing are omitted.')
    preset_list = branch.findall('DevicePresets/*')
    for preset in preset_list:
        for device in preset.findall('Device/*'):
            if not flag(device, 'On', True):
                issues.add(f'Disabled device omitted: {device.tag}.')
                continue
            if device.tag == 'OriginalSimpler':
                yield from render_simpler(device, render, send, gain, pan, issues)
            elif device.tag == 'DrumCell':
                yield render_drum_cell(device, render, gain, pan, issues)
            elif device.tag == 'InstrumentGroupDevice':
                if any(re.search(r'^MacroDisplayNames\.', prop.tag) and
                       not re.fullmatch(r'Macro \d+', prop.get('Value', ''))
                       for prop in device):
                    issues.add('Rack macro mappings and variations are omitted.')
                for child in preset.findall('BranchPresets/InstrumentBranchPreset'):
                    zone = child.find('ZoneSettings')
                    if zone_contains(zone, 'KeyRange', send) and zone_contains(zone, 'VelocityRange', 100, 1):
                        yield from render_branch(child, send, gain, pan, render, issues)
                    else:
                        issues.add('Nested instrument zones use the pad note and velocity 100.')
            else:
                issues.add(f'Unsupported device omitted: {device.tag}.')


def write_private(path, data):
    if path.is_file() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix='.import-', delete=False) as partial:
        target = Path(partial.name)
        try:
            partial.write(data)
            partial.close()
            target.replace(path)
        finally:
            target.unlink(missing_ok=True)


def write_asset(samples, assets):
    peak = float(np.max(np.abs(samples)))
    if not math.isfinite(peak) or not peak:
        raise ValueError('pad audio is empty or nonfinite')
    samples = np.clip(samples, -1, 1)
    data = wave_bytes(samples)
    digest = hashlib.sha256(data).hexdigest()
    path = assets / (digest + '.wav')
    write_private(path, data)
    return str(path), digest, peak > 1


def pad_label(branch):
    # Live shows the chain name, then the instrument's own title. Effects
    # and deeper sample layers must not replace a named outer instrument.
    name = (value(branch, 'Name') or '').strip()
    if name:
        return name
    for device in branch.findall('DevicePresets/*/Device/*'):
        if device.tag in {'InstrumentGroupDevice', 'OriginalSimpler', 'DrumCell'} and flag(device, 'On', True):
            name = (value(device, 'UserName') or '').strip()
            if name:
                return name
    return None


def build_kit(xml, name, core, assets, ffmpeg, *, legacy_names=None):
    groups = [node for node in xml.iter('GroupDevicePreset') if node.find('Device/DrumGroupDevice') is not None]
    if xml.tag != 'Ableton' or xml.get('MajorVersion') != '5' or len(groups) != 1:
        raise ValueError('expected one supported Live Drum Rack preset')
    rack = groups[0]
    issues = set()
    all_devices = {id(node): node for node in xml.findall('.//DevicePresets/*/Device/*')}
    inside = {id(node) for node in rack.iter()}
    for ident, device in all_devices.items():
        if ident not in inside and device.tag not in {'DrumGroupDevice', 'InstrumentGroupDevice'}:
            issues.add(f'Unsupported rack-level device omitted: {device.tag}.')
    if any(node.find('ReturnBranchPresets/*') is not None for node in xml.iter('GroupDevicePreset')):
        issues.add('Rack return chains and their effects are omitted.')
    if any(prop.get('Value') and not re.fullmatch(r'Macro \d+', prop.get('Value'))
           for node in xml.iter() for prop in node if prop.tag.startswith('MacroDisplayNames.')):
        issues.add('Rack macro mappings and variations are omitted.')
    parents = {child: parent for parent in xml.iter() for child in parent}
    rack_gain, rack_pan = 1, 0
    cursor = rack
    while cursor in parents:
        cursor = parents[cursor]
        if cursor.tag == 'InstrumentBranchPreset':
            volume, pan, audible = mixer(cursor)
            if not audible:
                raise ValueError('rack is muted in its enclosing instrument chain')
            rack_gain *= volume
            rack_pan += pan
    if rack_pan:
        issues.add('Mixer panning is approximated by stereo balance.')
    source_notes, layers, omitted = set(), defaultdict(list), []
    branches = rack.findall('BranchPresets/DrumBranchPreset')
    if any(flag(branch, 'IsSoloed') for branch in branches):
        issues.add('Only the rack\'s soloed pad chains are imported.')
        branches = [branch for branch in branches if flag(branch, 'IsSoloed')]
    for branch in branches:
        zone = branch.find('ZoneSettings')
        note = None
        try:
            # Drum Rack receiving-note enum counts down from MIDI 0.
            received = int(value(zone, 'ReceivingNote', '0'))
            if not 1 <= received <= 128:
                raise ValueError('all-notes or invalid receiving-note enum')
            note = 128 - received
            source_notes.add(note)
            send = int(value(zone, 'SendingNote', '60'))
            choke = int(value(zone, 'ChokeGroup', '0'))
            if not 0 <= send <= 127 or not 0 <= choke <= 16:
                raise ValueError('invalid child note or choke group')
            label = pad_label(branch)
            layer_count = len(layers[note])
            for sample_name, pcm, gate in render_branch(
                    branch, send, rack_gain, rack_pan,
                    lambda ref, *args: render_layer(ref, core, ffmpeg, *args), issues):
                if legacy_names is not None and not layers[note]:
                    legacy_names[note] = ascii_name(value(branch, 'Name') or sample_name)
                layers[note].append((label or sample_name, pcm, gate, choke))
            if len(layers[note]) == layer_count:
                omitted.append(f'Note {note}: no supported active sample layer.')
        except (OSError, ValueError, OverflowError, subprocess.SubprocessError) as error:
            label = f'Note {note}' if note is not None else 'Unassigned pad'
            omitted.append(f'{label}: {error}.')
    pads = []
    rack_frames = 0
    for note, group in sorted(layers.items()):
        if not group:
            continue
        names, contents, gates, chokes = zip(*group)
        if len(group) > 1:
            issues.add('Overlapping sample layers are mixed at a fixed velocity of 100.')
        if len(set(gates)) != 1 or len(set(chokes)) != 1:
            issues.add('Mixed layers with conflicting gate/choke settings use the first layer\'s settings.')
        samples = np.zeros((max(map(len, contents)), 2), dtype=np.float32)
        for pcm in contents:
            samples[:len(pcm)] += pcm
        try:
            if rack_frames + len(samples) > MAX_RACK_FRAMES:
                raise ValueError('rack exceeds 16 million prepared stereo frames')
            path, digest, clipped = write_asset(samples, assets)
            rack_frames += len(samples)
        except ValueError as error:
            omitted.append(f'Note {note}: {error}.')
            continue
        if clipped:
            issues.add('Sample peaks exceeding full scale were clipped.')
        pads.append(dict(note=note, name=ascii_name(names[0]), choke=chokes[0], gate=gates[0],
                         sample=path, sha256=digest))
    fidelity = ('omitted' if not pads else 'partial sample approximation' if omitted or len(pads) < len(source_notes)
                else 'sample approximation' if issues else 'sample-only')
    limitations = sorted(issues) + omitted
    identifier = 'org.alive.drum-rack.' + re.sub('[^a-z0-9]+', '-', ascii_name(name).lower()).strip('-')[:45]
    patch = {
        'version': 1, 'profile': 'ultra-canvas-v1',
        'nodes': [
            {'id': 1, 'type': 'poly_note', 'params': {'voices': 4}, 'x': 0, 'y': 0},
            {'id': 2, 'type': 'signal_dac', 'params': {'channels': '1 2'}, 'x': 100, 'y': 0},
        ],
        'edges': [],
        'presentation': {'version': 1, 'openOnLoad': False, 'size': {'width': 640, 'height': 120}, 'items': []},
        'device': {
            'id': identifier, 'name': ascii_name(name), 'version': 2, 'kind': 'instrument',
            'audio': {'input': None, 'output': {'channels': 2, 'layout': 'stereo'}},
            'midi': {'input': {'kind': 'polyNote', 'node': 1, 'inlet': 0}, 'output': None},
            'parameters': [], 'presets': [],
        },
        'drumRack': {'version': 1, 'pads': pads, 'limitations': limitations},
    }
    return patch, dict(name=name, fidelity=fidelity, sourcePads=len(source_notes), importedPads=len(pads),
                       limitations=limitations)


def encoded_device(patch, stem, destination):
    encoded = (json.dumps(patch, sort_keys=True, separators=(',', ':')) + '\n').encode()
    digest = hashlib.sha256(encoded).hexdigest()
    filename = ascii_name(stem).replace('\\', '-').replace('/', '-')
    return destination / f"{filename} [{digest[:12]}].ultra", digest, encoded


def import_kit(path, core, destination, assets, ffmpeg, *, preserve_installed=False):
    legacy = {} if preserve_installed else None
    patch, report = build_kit(read_preset(path), path.stem, core, assets, ffmpeg, legacy_names=legacy)
    if patch['drumRack']['pads']:
        device_path, digest, encoded = encoded_device(patch, path.stem, destination)
        if legacy and not device_path.exists():
            # Existing projects pin both path and content. Reuse only an exact
            # previous import and put its presentation overrides in the catalog.
            labels = {}
            for pad in patch['drumRack']['pads']:
                if pad['name'] != legacy[pad['note']]:
                    labels[str(pad['note'])] = pad['name']
                    pad['name'] = legacy[pad['note']]
            if labels:
                old, sha, data = encoded_device(patch, path.stem, destination)
                if old.is_file() and old.stat().st_size == len(data) and old.read_bytes() == data:
                    canonical = json.dumps(patch, sort_keys=True, separators=(',', ':'), ensure_ascii=False)
                    report.update(device=str(old), sha256=sha, padNames=labels,
                                  sourceSha256=hashlib.sha256(canonical.encode()).hexdigest())
                    return report
        if device_path.is_symlink() or (device_path.exists() and device_path.read_bytes() != encoded):
            raise ValueError('Existing Drum Rack has different content. Move it before importing.')
        write_private(device_path, encoded)
        report.update(device=str(device_path), sha256=digest)
    return report


def write_inventory(path, seen, *, merge=False):
    # A targeted refresh must not discard display labels for other kits.
    if merge and path.is_file():
        if path.stat().st_size > 4 * 1024 * 1024:
            raise ValueError('Drum Rack inventory exceeds 4 MiB')
        previous = json.loads(path.read_bytes())['kits']
        updated = {item.get('device') for item in seen if item.get('device')}
        sources = {item['source'] for item in seen if 'source' in item}
        seen = [item for item in previous if item.get('device') not in updated
                and item.get('source') not in sources] + seen
    totals = defaultdict(int)
    for report in seen:
        totals[report['fidelity']] += 1
    summary = dict(racks=len(seen), fidelity=dict(totals), sourcePads=sum(r['sourcePads'] for r in seen),
                   importedPads=sum(r['importedPads'] for r in seen))
    write_private(path, (json.dumps(dict(summary=summary, kits=seen), indent=2) + '\n').encode())
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--core', type=Path, default=DEFAULT_CORE)
    parser.add_argument('--output', type=Path, default=DEFAULT_DATA / 'devices/Drum Racks')
    parser.add_argument('--assets', type=Path, default=DEFAULT_DATA / 'samples/Drum Racks')
    parser.add_argument('--report', type=Path, default=DEFAULT_DATA / 'presets/drum-racks-inventory.json')
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--name', action='append', help='Import specific kit filenames without .adg. Repeat as needed.')
    selection.add_argument('--rack', type=Path, help='Import a single .adg and print its device path as JSON.')
    parser.add_argument('--ffmpeg', default='ffmpeg')
    options = parser.parse_args()
    core, destination, assets = map(Path.resolve, (options.core, options.output, options.assets))
    installed = destination == (DEFAULT_DATA / 'devices/Drum Racks').resolve()
    catalog = (DEFAULT_DATA / 'presets/drum-racks-inventory.json').resolve()
    if not shutil.which(options.ffmpeg):
        parser.error(f'FFmpeg executable not found: {options.ffmpeg}')
    if options.rack:
        path = options.rack.expanduser().absolute()
        try:
            if path.suffix.lower() != '.adg':
                raise ValueError('expected an .adg preset')
            if not path.is_file():
                raise ValueError('preset file does not exist or is not a regular file')
            if not (core / 'Samples').is_dir():
                raise ValueError(f'missing installed Core Library Samples directory: {core / "Samples"}')
            report = import_kit(path, core, destination, assets, options.ffmpeg, preserve_installed=installed)
            if 'device' not in report:
                limitations = report['limitations']
                unsupported = [item for item in limitations if item.startswith('Unsupported device omitted:')]
                skipped = [item for item in limitations if item.startswith(('Note ', 'Unassigned pad:'))]
                detail = ' '.join(unsupported or skipped[:1]) or 'No sample layers found.'
                raise ValueError(f'no playable sample pads. {detail}')
            if 'padNames' in report:
                racks = core / 'Racks/Drum Racks'
                if path.is_relative_to(racks):
                    report['source'] = str(path.relative_to(racks))
                write_inventory(catalog, [report], merge=True)
        except (OSError, EOFError, ValueError, ET.ParseError) as error:
            parser.exit(2, f'{parser.prog}: {path.name}: {error}\n')
        print(json.dumps({'device': report['device']}))
        return

    racks = core / 'Racks/Drum Racks'
    if not racks.is_dir():
        parser.error(f'missing installed Drum Racks directory: {racks}')
    seen = []
    for path in sorted(racks.rglob('*.adg'), key=lambda file: str(file.relative_to(racks)).casefold()):
        if options.name and path.stem not in options.name:
            continue
        try:
            if not path.resolve().is_relative_to(racks):
                raise ValueError('preset file is outside the installed rack directory')
            report = import_kit(path, core, destination, assets, options.ffmpeg, preserve_installed=installed)
        except (OSError, EOFError, ValueError, ET.ParseError) as error:
            report = dict(name=path.stem, fidelity='omitted', sourcePads=0, importedPads=0,
                          limitations=[str(error)])
        seen.append(report)
        report['source'] = str(path.relative_to(racks))
    report_path = options.report.resolve()
    summary = write_inventory(report_path, seen, merge=bool(options.name) and installed and report_path == catalog)
    print(json.dumps(summary, sort_keys=True))


if __name__ == '__main__':
    main()
