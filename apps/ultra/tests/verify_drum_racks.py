#!/usr/bin/env python3
"""Verify PCM and MIDI assignments in locally imported Alive Drum Racks."""

import argparse
from collections import Counter, defaultdict
import ctypes as c
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import tempfile

import numpy as np


RATE = 48_000
MAX_PAD_FRAMES = RATE * 128
MAX_RACK_FRAMES = 16_000_000
MIN_AUDIBLE_PEAK = 1e-5
DATA = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "alive"
EXPECTED_808 = {
    36: r"\b(?:kick|bass\s*drum|bd)\b",
    38: r"\b(?:snare|sd)\b",
    42: r"(?=.*\b(?:hi[ -]*)?hat\b)(?=.*\bclosed?\b)|\bch\b",
    46: r"(?=.*\b(?:hi[ -]*)?hat\b)(?=.*\bopen\b)|\boh\b",
}


def read_bounded(path, limit):
    with path.open("rb") as stream:
        contents = stream.read(limit + 1)
    if len(contents) > limit:
        raise ValueError(f"file exceeds {limit} bytes")
    return contents


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def wave_channels(data):
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("expected a RIFF/WAVE asset")
    if struct.unpack_from("<I", data, 4)[0] != len(data) - 8:
        raise ValueError("RIFF size differs from asset length")
    chunks = {}
    pos = 12
    while pos < len(data):
        if pos + 8 > len(data):
            raise ValueError("incomplete RIFF chunk header")
        kind, length = struct.unpack_from("<4sI", data, pos)
        start, end = pos + 8, pos + 8 + length
        pos = end + length % 2
        if pos > len(data):
            raise ValueError("incomplete RIFF chunk")
        if kind not in (b"fmt ", b"data"):
            continue
        if kind in chunks:
            raise ValueError("duplicate format or audio payload")
        chunks[kind] = memoryview(data)[start:end]
    fmt = chunks.get(b"fmt ", b"")
    payload = chunks.get(b"data", b"")
    if len(fmt) < 16 or struct.unpack_from("<HHIIHH", fmt) != (3, 2, RATE, RATE * 8, 8, 32):
        raise ValueError("expected 48 kHz stereo float32 PCM")
    if not payload or len(payload) % 8 or len(payload) // 8 > MAX_PAD_FRAMES:
        raise ValueError("empty, partial or overlong PCM")
    return np.frombuffer(payload, dtype="<f4").reshape(-1, 2), sha256(payload)


def verify_pad(pad, directory):
    note, name, choke, gate = (pad[key] for key in ("note", "name", "choke", "gate"))
    if type(note) is not int or not 0 <= note <= 127:
        raise ValueError("invalid MIDI note")
    if not isinstance(name, str) or not name or len(name.encode()) > 256:
        raise ValueError("invalid pad name")
    if type(choke) is not int or not 0 <= choke <= 16 or type(gate) is not bool:
        raise ValueError("invalid choke or gate")
    path = directory / pad["sample"]
    raw = read_bounded(path, 48 * 1024 * 1024)
    digest = sha256(raw)
    if digest != pad["sha256"]:
        raise ValueError("WAV SHA-256 differs from the pad manifest")
    pcm, pcm_hash = wave_channels(raw)
    if not np.isfinite(pcm).all():
        raise ValueError("PCM has nonfinite samples")
    channel_peak = np.max(np.abs(pcm), axis=0)
    peak = float(channel_peak.max())
    if peak > 1:
        raise ValueError("PCM exceeds normalized full scale")
    rms = np.sqrt(np.mean(np.square(pcm, dtype=np.float64), axis=0))
    active = np.flatnonzero(np.any(np.abs(pcm) >= MIN_AUDIBLE_PEAK, axis=1))
    record = {
        "note": note, "name": name, "choke": choke, "gate": gate, "wavSha256": digest,
        "pcmSha256": pcm_hash, "frames": len(pcm), "seconds": len(pcm) / RATE,
        "peak": channel_peak.tolist(), "rms": rms.tolist(), "exactlySilent": peak == 0,
        "audible": bool(active.size), "firstActiveFrame": int(active[0]) if active.size else None,
    }
    return record, pcm


def verify_device(path, keep_pcm_for):
    device = {"file": str(path), "errors": [], "pads": []}
    cached_pcm = []
    try:
        raw = read_bounded(path, 2 * 1024 * 1024)
        patch = json.loads(raw)
        manifest = patch["device"]
        rack = patch["drumRack"]
        name, identifier, pads = manifest["name"], manifest["id"], rack["pads"]
        if (patch["version"] != 1 or patch["profile"] != "ultra-canvas-v1" or rack["version"] != 1
                or manifest["version"] != 2 or manifest["kind"] != "instrument"
                or manifest["audio"]["output"] != {"channels": 2, "layout": "stereo"}
                or manifest["midi"]["input"] != {"kind": "polyNote", "node": 1, "inlet": 0}
                or manifest["parameters"] != [] or patch["edges"] != []
                or sorted((node["id"], node["type"]) for node in patch["nodes"])
                != [(1, "poly_note"), (2, "signal_dac")]
                or not isinstance(name, str) or not name or not isinstance(identifier, str) or not identifier
                or not isinstance(pads, list) or not 1 <= len(pads) <= 128):
            raise ValueError("invalid Drum Rack instrument shell or pad count")
        device.update(name=name, id=identifier, deviceSha256=sha256(raw), listedPads=len(pads))
    except (OSError, ValueError, KeyError, TypeError) as error:
        device["errors"].append(str(error))
        return device, cached_pcm

    notes = []
    pcm_groups = defaultdict(list)
    total_frames = 0
    for index, pad in enumerate(pads):
        try:
            record, pcm = verify_pad(pad, path.parent)
            device["pads"].append(record)
            note = record["note"]
            notes.append(note)
            pcm_groups[record["pcmSha256"]].append(note)
            total_frames += len(pcm)
            if not record["audible"]:
                status = "entirely silent" if record["exactlySilent"] else "below the audible threshold"
                device["errors"].append(f"Note {note} ({record['name']}) is {status}")
            if name == keep_pcm_for and total_frames <= MAX_RACK_FRAMES:
                cached_pcm.append((record, pcm))
        except (OSError, ValueError, KeyError, TypeError) as error:
            device["errors"].append(f"Pad {index + 1}/{len(pads)}: {error}")
    duplicates = sorted(note for note, count in Counter(notes).items() if count > 1)
    if duplicates:
        device["errors"].append(f"Duplicate MIDI notes: {duplicates}")
    if total_frames > MAX_RACK_FRAMES:
        device["errors"].append(f"Rack exceeds {MAX_RACK_FRAMES} prepared stereo frames")

    if re.search(r"\b808\b", name):
        expected = []
        for note, pattern in EXPECTED_808.items():
            candidates = [row["name"] for row in device["pads"] if row["note"] == note]
            matches = len(candidates) == 1 and re.search(pattern, candidates[0], re.I) is not None
            expected.append({"note": note, "names": candidates, "matches": matches})
            if not matches:
                device["errors"].append(f"808 assignment differs at MIDI {note}: {candidates}")
        device["expected808"] = expected
    device.update(totalFrames=total_frames, seconds=total_frames / RATE,
                  uniqueNotes=len(set(notes)), duplicatePCM=[group for group in pcm_groups.values() if len(group) > 1])
    return device, cached_pcm


NATIVE_FIXTURE = r"""
#include "alive_drum_rack.hpp"
extern "C" int render_fixture(const AliveDrumPadV1* pads, unsigned count, unsigned note,
                              unsigned velocity, double* output, unsigned frames) {
  ultra::AliveDrumRack rack;
  if (!rack.prepare(pads, count, ultra::AliveDrumRack::MaxSessionFrames)) return 0;
  rack.note_on(note, velocity);
  for (unsigned i = 0; i < frames; ++i) {
    const auto sample = rack.render();
    output[i * 2] = sample[0];
    output[i * 2 + 1] = sample[1];
  }
  return rack.active_voices() == 0;
}
"""


class NativePad(c.Structure):
    _fields_ = [(name, c.c_uint32) for name in ("note", "choke", "gate", "frames")]
    _fields_.append(("samples", c.POINTER(c.c_float)))


def verify_native(rows, compiler):
    native = Path(__file__).resolve().parents[1] / "src-tauri/native"
    with tempfile.TemporaryDirectory(prefix="alive-drum-rack-test-") as directory:
        library = Path(directory) / "rack.so"
        subprocess.run([compiler, "-x", "c++", "-std=c++20", "-O2", "-shared", "-fPIC",
                        "-I", str(native), "-o", str(library), "-"],
                       input=NATIVE_FIXTURE, text=True, check=True, timeout=60)
        fixture = c.CDLL(library).render_fixture
        fixture.argtypes = [c.POINTER(NativePad), c.c_uint, c.c_uint, c.c_uint,
                            c.POINTER(c.c_double), c.c_uint]
        fixture.restype = c.c_int
        pads = (NativePad * len(rows))(*(NativePad(row["note"], row["choke"], row["gate"], len(pcm),
                                                   pcm.ctypes.data_as(c.POINTER(c.c_float))) for row, pcm in rows))
        frames_rendered = 0
        velocity = 100
        for row, pcm in rows:
            output = np.empty((len(pcm) + 1, 2), np.float64)
            settled = fixture(pads, len(pads), row["note"], velocity,
                              output.ctypes.data_as(c.POINTER(c.c_double)), len(output))
            expected = pcm.astype(np.float64) * (velocity / 127)
            if not settled or not np.array_equal(output[:-1], expected) or np.any(output[-1]):
                raise ValueError(f"native PCM differs for MIDI {row['note']}")
            frames_rendered += len(output)
        return {"notes": len(rows), "frames": frames_rendered, "velocity": velocity, "exact": True,
                "rendererSha256": sha256((native / "alive_drum_rack.hpp").read_bytes())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path, nargs="*", help="Drum Rack .ultra files or directories")
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--native-kit", help="Exact device name to compare through the C++ rack renderer")
    parser.add_argument("--compiler", default="c++")
    args = parser.parse_args()
    files = set()
    for source in args.sources or [DATA / "devices/Drum Racks"]:
        if not source.exists():
            parser.error(f"missing rack path: {source}")
        files.update(path.resolve() for path in (source.rglob("*.ultra") if source.is_dir() else [source]))
    if not files:
        parser.error("no .ultra devices found")

    devices = []
    identifiers = defaultdict(list)
    native_matches = []
    for path in sorted(files):
        device, samples = verify_device(path, args.native_kit)
        devices.append(device)
        if device.get("id"):
            identifiers[device["id"]].append(device)
        if args.native_kit and device.get("name") == args.native_kit:
            native_matches.append((device, samples))
    for identifier, group in identifiers.items():
        if len(group) > 1:
            for device in group:
                device["errors"].append(f"Duplicate device ID: {identifier}")

    errors = []
    if args.native_kit:
        if len(native_matches) != 1:
            errors.append(f"Expected one exact native kit match for {args.native_kit}")
        else:
            device, samples = native_matches[0]
            if not device["errors"]:
                try:
                    device["nativePlayback"] = verify_native(samples, args.compiler)
                except (OSError, ValueError, subprocess.SubprocessError) as error:
                    device["errors"].append(str(error))

    summary = {"devices": len(devices), "verifiedDevices": sum(not row["errors"] for row in devices),
               "listedPads": sum(row.get("listedPads", 0) for row in devices),
               "validatedPads": sum(len(row["pads"]) for row in devices),
               "audiblePads": sum(pad["audible"] for row in devices for pad in row["pads"]),
               "silentPads": sum(pad["exactlySilent"] for row in devices for pad in row["pads"])}
    with os.fdopen(os.open(args.report, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as stream:
        json.dump({"sampleRate": RATE, "audiblePeakThreshold": MIN_AUDIBLE_PEAK, "summary": summary,
                   "errors": errors, "devices": devices}, stream, indent=2, allow_nan=False)
        stream.write("\n")
    print(f"{summary['verifiedDevices']}/{summary['devices']} racks verified. "
          f"{summary['audiblePads']}/{summary['listedPads']} pads audible. "
          f"{summary['silentPads']} entirely silent pads.")
    return int(bool(errors) or summary["verifiedDevices"] != summary["devices"])


if __name__ == "__main__":
    raise SystemExit(main())
