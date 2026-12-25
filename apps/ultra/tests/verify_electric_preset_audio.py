#!/usr/bin/env python3
"""Qualify local Electric or Tension preset vectors with the native adapter and ordinary MIDI."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import ctypes as c
import hashlib
import json
import math
import os
from pathlib import Path
import resource
import subprocess
import sys
import time

import numpy as np

from verify_analog_preset_audio import Adapter, BLOCK, Event, NOTES, SAMPLE_RATE, measure, pitch_interval, self_test


class Parameter(c.Structure):
    _fields_ = [("index", c.c_uint32), ("initialized", c.c_uint32), ("module", c.c_int32),
                ("property", c.c_int32), ("kind", c.c_int32), ("min", c.c_float),
                ("max", c.c_float), ("auxiliary", c.c_float)]


class InstrumentAdapter(Adapter):
    def __init__(self, library, contract):
        super().__init__(library)
        self.contract = contract
        self.parameter = self.bind("parameter", c.c_int, c.c_void_p, c.c_uint32, c.POINTER(Parameter))

    def validate_descriptors(self, device):
        descriptors = self.contract["descriptors"]
        if self.count(device) != len(descriptors):
            raise RuntimeError("Instrument parameter count changed")
        for expected in descriptors:
            index = expected["index"]
            actual = Parameter()
            if (not self.parameter(device, index, c.byref(actual)) or actual.initialized != expected.get("initialized", 1)
                    or any(getattr(actual, key) != value for key, value in expected.items())):
                raise RuntimeError(f"descriptor identity differs at slot {index}")

    def initialize(self, device, values):
        for index, value in enumerate(values):
            if not self.contract["descriptors"][index].get("initialized", 1):
                continue
            if not self.write(device, index, c.c_float(value)):
                raise RuntimeError(f"command refused for slot {index}: {self.error(device).decode()}")
        for index, value in enumerate(values):
            if not self.contract["descriptors"][index].get("initialized", 1):
                continue
            commanded = c.c_float()
            if not self.read(device, index, c.byref(commanded)) or commanded.value != c.c_float(value).value:
                raise RuntimeError(f"commanded state differs at slot {index}")

    def audio(self, dll, values, note, release_frames):
        error = c.create_string_buffer(512)
        identity = self.contract["identity"]["dllSha256"]
        opened = time.monotonic()
        device = self.open(os.fsencode(dll), identity.encode(), error, len(error))
        if not device:
            raise RuntimeError(error.value.decode(errors="replace"))
        try:
            self.validate_descriptors(device)
            self.initialize(device, values)
            prepared = time.monotonic()
            idle_frames = BLOCK * 16
            off = idle_frames + SAMPLE_RATE
            frames = off + release_frames
            pcm = np.empty((2, frames), dtype=np.float32)
            segments = ((0, idle_frames, None),
                        (idle_frames, off, Event(0, 0x90, note, 100, 0)),
                        (off, frames, Event(0, 0x80, note, 0, 0)))
            for start, end, event in segments:
                for position in range(start, end, BLOCK):
                    size = min(BLOCK, end - position)
                    left = pcm[0, position:].ctypes.data_as(c.POINTER(c.c_float))
                    right = pcm[1, position:].ctypes.data_as(c.POINTER(c.c_float))
                    midi = c.byref(event) if event is not None and position == start else None
                    if not self.render(device, size, left, right, midi, int(midi is not None)):
                        raise RuntimeError(f"render refused at frame {position}: {self.error(device).decode()}")
            return {**stereo_measure(pcm[:, :idle_frames], pcm[:, idle_frames:off], pcm[:, off:]),
                    "descriptor_count": len(self.contract["descriptors"]), "commanded_ack_count": sum(
                        row.get("initialized", 1) for row in self.contract["descriptors"]),
                    "open_and_initialize_ms": round((prepared - opened) * 1000, 3),
                    "render_ms": round((time.monotonic() - prepared) * 1000, 3)}
        finally:
            self.close(device)


def stereo_measure(idle, hold, tail):
    result = measure(idle, hold, tail)
    onset = []
    for channel in np.abs(hold):
        active = np.flatnonzero(channel >= max(1e-5, float(np.max(channel)) * 0.001))
        onset.append(round(float(active[0]) * 1000 / SAMPLE_RATE, 3) if active.size else None)
    result["onset_ms"] = onset
    result["stereo_onset"] = result["idle_peak"] < 1e-6 and all(value is not None and value <= 100 for value in onset)
    return result


def read_contract(instrument="electric"):
    if instrument == "tension":
        facts = Path(__file__).resolve().parents[1] / "ui/live-profiles/tension/profile.mjs"
        code = """const {tensionProfile, tensionDescriptors} = await import(process.argv[1]);
console.log(JSON.stringify({identity: tensionProfile, descriptors: tensionDescriptors}));"""
        return json.loads(subprocess.check_output(["node", "--input-type=module", "-e", code, facts.as_uri()]))
    facts = Path(__file__).resolve().parents[1] / "ui/live-profiles/electric/facts.mjs"
    code = """const {electricIdentity, electricDescriptors} = await import(process.argv[1]);
console.log(JSON.stringify({identity: electricIdentity, descriptors: electricDescriptors}));"""
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e", code, facts.as_uri()]))


def read_catalog(path, contract):
    with path.open("rb") as stream:
        contents = stream.read(16 * 1024 * 1024 + 1)
    if len(contents) > 16 * 1024 * 1024:
        raise ValueError("catalog exceeds 16 MiB")
    catalog = json.loads(contents)
    identity = contract["identity"]
    descriptors = contract["descriptors"]
    if catalog["version"] != identity["version"] or catalog["profile"] != identity["profile"]:
        raise ValueError("invalid instrument catalog version or profile")
    rows = catalog["presets"]
    if not isinstance(rows, list) or not 1 <= len(rows) <= 2048:
        raise ValueError("invalid instrument catalog preset count")
    keys = set()
    integer_slots = {0, 23, 30, 32} if identity["device"] == "Electric" else {121}
    for row in rows:
        name, category, values = row["name"], row["category"], row["values"]
        if (not isinstance(name, str) or not name or not isinstance(category, str) or not category
                or (category, name) in keys or not isinstance(values, list) or len(values) != len(descriptors)):
            raise ValueError("invalid instrument catalog row")
        keys.add((category, name))
        for value, signature in zip(values, descriptors, strict=True):
            if (type(value) not in (int, float) or not math.isfinite(value)
                    or not signature["min"] <= value <= signature["max"]
                    or (not signature.get("initialized", 1) and value != 0)
                    or ((signature["index"] in integer_slots or signature["kind"] == 3) and int(value) != value)):
                raise ValueError(f"invalid instrument value at slot {signature['index']}")
    return rows, hashlib.sha256(contents).hexdigest()


def verify_preset(args, contract, row):
    adapter = InstrumentAdapter(args.native, contract)
    observations = [adapter.audio(args.dll, row["values"], note, args.tail_seconds * SAMPLE_RATE) for note in NOTES]
    pitch = pitch_interval(observations)
    return {"observations": dict(zip(NOTES, observations)),
            "audio_pass": all(result["stereo_onset"] and result["settled"] for result in observations),
            **pitch}


def run_worker(args, contract, index, row):
    started = time.monotonic()
    command = [sys.executable, "-B", __file__, "--worker", "--native", str(args.native),
               "--dll", str(args.dll), "--tail-seconds", str(args.tail_seconds)]
    try:
        result = subprocess.run(command, input=json.dumps({"contract": contract, "row": row}),
                                text=True, capture_output=True, timeout=60)
        metrics = json.loads(result.stdout) if result.stdout else {}
        if result.returncode and "error" not in metrics:
            metrics = {"error": f"native worker exited {result.returncode}"}
    except (subprocess.TimeoutExpired, json.JSONDecodeError) as error:
        metrics = {"error": type(error).__name__}
    return {"index": index, "name": row["name"], "category": row["category"],
            "elapsed_seconds": round(time.monotonic() - started, 3), **metrics}


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--instrument", choices=("electric", "tension"), default="electric")
    parser.add_argument("--native", type=Path)
    parser.add_argument("--dll", type=Path)
    parser.add_argument("--catalog", type=Path)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--tail-seconds", type=int, default=6)
    parser.add_argument("--worker", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        hold = np.sin(2 * np.pi * 440 * np.arange(SAMPLE_RATE) / SAMPLE_RATE)
        silence = np.zeros((2, SAMPLE_RATE))
        assert stereo_measure(silence, np.array([hold, hold]), silence)["stereo_onset"]
        assert not stereo_measure(silence, np.array([hold, silence[0]]), silence)["stereo_onset"]
        return 0
    if not args.native or not args.dll or not 1 <= args.jobs <= 8 or not 1 <= args.tail_seconds <= 24:
        parser.error("pass --native and --dll with 1..8 jobs and 1..24 tail seconds")
    args.native = args.native.resolve(strict=True)
    args.dll = args.dll.resolve(strict=True)
    if args.worker:
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        try:
            request = json.load(sys.stdin)
            print(json.dumps(verify_preset(args, request["contract"], request["row"]), allow_nan=False))
            return 0
        except Exception as error:
            print(json.dumps({"error": str(error)}))
            return 1
    if not args.catalog or not args.report:
        parser.error("pass --catalog and --report")
    contract = read_contract(args.instrument)
    rows, catalog_hash = read_catalog(args.catalog, contract)
    native_hash, dll_hash = file_hash(args.native), file_hash(args.dll)
    if dll_hash != contract["identity"]["dllSha256"]:
        raise RuntimeError("installed instrument DLL identity differs")
    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(lambda pair: run_worker(args, contract, *pair), enumerate(rows)))
    audio_passed = sum(bool(row.get("audio_pass")) for row in results)
    pitch_passed = sum(row.get("pitch_tracks") is True for row in results)
    if (native_hash, dll_hash, catalog_hash) != (file_hash(args.native), file_hash(args.dll), file_hash(args.catalog)):
        raise RuntimeError("native library, installed DLL or catalog changed during verification")
    report = {"profile": contract["identity"]["profile"], "catalog_sha256": catalog_hash,
              "native_sha256": native_hash, "dll_sha256": dll_hash,
              "sample_rate": SAMPLE_RATE, "hold_seconds": 1, "tail_bound_seconds": args.tail_seconds,
              "elapsed_seconds": round(time.monotonic() - started, 3), "results": results}
    with os.fdopen(os.open(args.report, os.O_WRONLY | os.O_EXCL | os.O_CREAT, 0o600), "w") as stream:
        json.dump(report, stream, indent=2, allow_nan=False)
        stream.write("\n")
    print(f"{audio_passed}/{len(results)} passed stereo onset and release. "
          f"{pitch_passed}/{len(results)} tracked relative pitch. Elapsed {report['elapsed_seconds']:.2f} s.")
    return int(audio_passed != len(results) or pitch_passed != len(results))


if __name__ == "__main__":
    sys.exit(main())
