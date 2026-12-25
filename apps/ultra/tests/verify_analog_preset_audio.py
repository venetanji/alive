#!/usr/bin/env python3
"""Render the local Analog catalog through the installed experimental adapter.

Requires NumPy and the opt-in, Linux x86-64 libultra_native.so. The JSON report
contains measurements, never the preset values or rendered samples.
"""

import argparse
import concurrent.futures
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


ANALOG_SHA256 = "4528afb1fbc78d49ed92161ed13ae1df50606e2e2b2c4f28caeca0cbc1476133"
PROFILE = "live12-analog-v1"
SAMPLE_RATE = 48000
BLOCK = 256
NOTES = (60, 67)
PARAMETERS = 203


class Event(c.Structure):
    _fields_ = [("offset", c.c_uint32), ("status", c.c_uint8), ("pitch", c.c_uint8),
                ("velocity", c.c_uint8), ("reserved", c.c_uint8)]


class Adapter:
    def __init__(self, library):
        self.api = c.CDLL(library)
        self.open = self.bind("open", c.c_void_p, c.c_char_p, c.c_char_p, c.c_char_p, c.c_size_t)
        self.error = self.bind("error", c.c_char_p, c.c_void_p)
        self.close = self.bind("close", None, c.c_void_p)
        self.count = self.bind("parameter_count", c.c_uint32, c.c_void_p)
        self.write = self.bind("set_parameter", c.c_int, c.c_void_p, c.c_uint32, c.c_float)
        self.read = self.bind("get_commanded_parameter", c.c_int, c.c_void_p, c.c_uint32, c.POINTER(c.c_float))
        self.render = self.bind("render", c.c_int, c.c_void_p, c.c_uint32, c.POINTER(c.c_float),
                                c.POINTER(c.c_float), c.POINTER(Event), c.c_uint32)

    def bind(self, name, result, *arguments):
        function = getattr(self.api, f"ultra_external_device_{name}")
        function.restype = result
        function.argtypes = arguments
        return function

    def audio(self, dll, values, note, release_frames):
        error = c.create_string_buffer(512)
        device = self.open(os.fsencode(dll), ANALOG_SHA256.encode(), error, len(error))
        if not device:
            raise RuntimeError(error.value.decode(errors="replace"))
        try:
            if self.count(device) != PARAMETERS:
                raise RuntimeError("Analog parameter count changed")
            for index, value in enumerate(values):
                submitted = c.c_float(value)
                observed = c.c_float()
                if not self.write(device, index, submitted):
                    raise RuntimeError(f"command refused for slot {index}: {self.error(device).decode()}")
                if not self.read(device, index, c.byref(observed)) or observed.value != submitted.value:
                    raise RuntimeError(f"commanded state differs at slot {index}")
            idle_frames = BLOCK * 16
            hold_frames = SAMPLE_RATE
            frames = idle_frames + hold_frames + release_frames
            boundaries = {idle_frames: Event(0, 0x90, note, 100, 0),
                          idle_frames + hold_frames: Event(0, 0x80, note, 0, 0)}
            channels = np.empty((2, frames), dtype=np.float32)
            for start, end in ((0, idle_frames), (idle_frames, idle_frames + hold_frames),
                               (idle_frames + hold_frames, frames)):
                for position in range(start, end, BLOCK):
                    size = min(BLOCK, end - position)
                    left = channels[0, position:].ctypes.data_as(c.POINTER(c.c_float))
                    right = channels[1, position:].ctypes.data_as(c.POINTER(c.c_float))
                    event = boundaries.get(position)
                    if not self.render(device, size, left, right, c.byref(event) if event else None, bool(event)):
                        raise RuntimeError(f"render refused at frame {position}: {self.error(device).decode()}")
            return channels[:, :idle_frames], channels[:, idle_frames:idle_frames + hold_frames], channels[:, -release_frames:]
        finally:
            self.close(device)


def tonal_peaks(signal):
    segment = SAMPLE_RATE // 4
    # Take the strongest post-attack window so plucks or slow pad attacks can qualify.
    windows = signal[:, SAMPLE_RATE // 10:].copy()
    windows = windows[:, :windows.shape[1] // segment * segment].reshape(2, -1, segment)
    channel, sample = np.unravel_index(np.mean(windows.astype(np.float64)**2, axis=2).argmax(), windows.shape[:2])
    window = windows[channel, sample].astype(np.float64)
    if np.max(np.abs(window)) < 1e-5:
        return []
    spectrum = np.abs(np.fft.rfft((window - window.mean()) * np.hanning(segment), n=65536))**2
    step = SAMPLE_RATE / 65536
    band = slice(math.ceil(22 / step), math.floor(2000 / step) + 1)
    candidates = np.flatnonzero((spectrum[1:-1] > spectrum[:-2]) & (spectrum[1:-1] >= spectrum[2:])) + 1
    candidates = candidates[(candidates >= band.start) & (candidates < band.stop)]
    total = max(float(spectrum[band].sum()), 1e-30)
    peaks = []
    for peak in sorted(candidates, key=lambda index: -spectrum[index]):
        if any(abs(peak - previous[0]) < 14 for previous in peaks):
            continue
        concentration = spectrum[peak - 7:peak + 8].sum() / total
        if concentration < 0.06:
            continue
        left, center, right = np.log(np.maximum(spectrum[peak - 1:peak + 2], 1e-30))
        curve = left - 2 * center + right
        offset = 0.5 * (left - right) / curve if curve else 0
        peaks.append((peak, {"hz": round(float((peak + offset) * step), 3),
                             "concentration": round(float(concentration), 3)}))
        if len(peaks) == 8:
            break
    return [peak for _, peak in peaks]


def rms_windows(signal, width):
    usable = signal.shape[1] // width * width
    return np.sqrt(np.mean(signal[:, :usable].reshape(2, -1, width).astype(np.float64)**2, axis=(0, 2)))


def measure(idle, hold, tail):
    if not all(np.isfinite(samples).all() for samples in (idle, hold, tail)):
        raise RuntimeError("nonfinite stereo PCM")
    width = SAMPLE_RATE // 20
    hold_rms = rms_windows(hold, width)
    tail_rms = rms_windows(tail, width)
    peaks = np.abs(hold).max(axis=1)
    threshold = max(1e-6, float(hold_rms.max()) * 0.01)
    loud_tail = np.flatnonzero(tail_rms > threshold)
    settled = len(tail_rms) >= 4 and (not loud_tail.size or loud_tail[-1] < len(tail_rms) - 4)
    pitch_peaks = tonal_peaks(hold)
    dominant = pitch_peaks[0] if pitch_peaks and pitch_peaks[0]["concentration"] >= 0.2 else None
    return {"channel_peak": peaks.tolist(), "idle_peak": float(np.abs(idle).max()),
            "audible": bool(peaks.max() >= 1e-5), "finite_stereo": True, "settled": bool(settled),
            "tail_seconds": round(float((loud_tail[-1] + 1) * width / SAMPLE_RATE), 3) if loud_tail.size else 0,
            "final_rms": float(tail_rms[-4:].max()), "release_threshold": threshold,
            "pitch": dominant, "pitch_peaks": pitch_peaks}


def pitch_interval(observations):
    def cents(first, second):
        return round(1200 * math.log2(second["hz"] / first["hz"]))

    first, second = observations
    dominant = cents(first["pitch"], second["pitch"]) if first["pitch"] and second["pitch"] else None
    evidence = {"dominant_interval_cents": dominant, "interval_cents": None, "pitch_method": None,
                "pitch_tracks": None}
    if dominant is not None and abs(dominant - 700) <= 40:
        return {**evidence, "interval_cents": dominant, "pitch_method": "dominant", "pitch_tracks": True}
    matching = []
    for lower in first["pitch_peaks"]:
        for higher in second["pitch_peaks"]:
            interval = cents(lower, higher)
            if abs(interval - 700) <= 40:
                matching.append((min(lower["concentration"], higher["concentration"]), interval))
    if matching:
        _, interval = max(matching)
        return {**evidence, "interval_cents": interval, "pitch_method": "shared-partial", "pitch_tracks": True}
    return evidence


def verify(adapter, dll, preset, release_frames):
    observations = [measure(*adapter.audio(dll, preset["values"], note, release_frames)) for note in NOTES]
    return {"observations": dict(zip(NOTES, observations)),
            "audio_pass": all(result["audible"] and result["settled"] for result in observations),
            **pitch_interval(observations)}


def read_catalog(path):
    with path.open("rb") as stream:
        contents = stream.read(16 * 1024 * 1024 + 1)
    if len(contents) > 16 * 1024 * 1024:
        raise ValueError("catalog exceeds 16 MiB")
    catalog = json.loads(contents)
    if catalog["version"] != 1 or catalog["profile"] != PROFILE or not 1 <= len(catalog["presets"]) <= 2048:
        raise ValueError("invalid Analog catalog version, profile or preset count")
    for row in catalog["presets"]:
        if (not isinstance(row["name"], str) or not row["name"] or not isinstance(row["category"], str)
                or len(row["values"]) != PARAMETERS or any(type(value) not in (int, float) or not math.isfinite(value)
                                                          for value in row["values"])):
            raise ValueError("preset requires a name, category and 203 finite values")
    return catalog["presets"], hashlib.sha256(contents).hexdigest()


def run_worker(arguments, index, row):
    started = time.monotonic()
    command = [sys.executable, "-B", __file__, "--worker", "--native", str(arguments.native),
               "--dll", str(arguments.dll), "--tail-seconds", str(arguments.tail_seconds)]
    try:
        result = subprocess.run(command, input=json.dumps(row), text=True, capture_output=True, timeout=60)
        metrics = json.loads(result.stdout) if result.stdout else {}
        if result.returncode and "error" not in metrics:
            metrics = {"error": f"native worker exited {result.returncode}"}
    except (subprocess.TimeoutExpired, json.JSONDecodeError) as error:
        metrics = {"error": type(error).__name__}
    return {"index": index, "name": row["name"], "category": row["category"],
            "elapsed_seconds": round(time.monotonic() - started, 3), **metrics}


def self_test():
    clock = np.arange(SAMPLE_RATE) / SAMPLE_RATE
    hold = np.array([0.2 * np.sin(2 * np.pi * 440 * clock), 0.1 * np.sin(2 * np.pi * 440 * clock)])
    silent = np.zeros_like(hold)
    receipt = measure(silent[:, :4096], hold, silent)
    assert receipt["audible"] and receipt["settled"] and abs(receipt["pitch"]["hz"] - 440) < 0.1
    assert not measure(silent[:, :4096], hold, hold)["settled"]
    assert not measure(silent[:, :4096], silent, silent)["audible"]
    other = np.array([0.45 * np.sin(2 * np.pi * 1320 * clock) + 0.2 * np.sin(2 * np.pi * 660 * clock)] * 2)
    comparison = pitch_interval([receipt, measure(silent[:, :4096], other, silent)])
    assert comparison["pitch_method"] == "shared-partial" and abs(comparison["interval_cents"] - 700) <= 2
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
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
        return self_test()
    if not args.native or not args.dll or not 1 <= args.jobs <= 8 or not 1 <= args.tail_seconds <= 24:
        parser.error("pass --native and --dll with 1..8 jobs and 1..24 tail seconds")
    args.native = args.native.resolve(strict=True)
    args.dll = args.dll.resolve(strict=True)
    if args.worker:
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        try:
            print(json.dumps(verify(Adapter(args.native), args.dll, json.load(sys.stdin), args.tail_seconds * SAMPLE_RATE)))
            return 0
        except Exception as error:
            print(json.dumps({"error": str(error)}))
            return 1
    if not args.catalog or not args.report:
        parser.error("pass --catalog and --report")
    rows, catalog_hash = read_catalog(args.catalog)
    identity = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
    native_hash, dll_hash = identity(args.native), identity(args.dll)
    started = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(lambda pair: run_worker(args, *pair), enumerate(rows)))
    audio_passed = sum(bool(row.get("audio_pass")) for row in results)
    if (native_hash, dll_hash) != (identity(args.native), identity(args.dll)):
        raise RuntimeError("native library or installed DLL changed during verification")
    report = {"profile": PROFILE, "catalog_sha256": catalog_hash,
              "native_sha256": native_hash, "dll_sha256": dll_hash,
              "sample_rate": SAMPLE_RATE, "hold_seconds": 1, "tail_bound_seconds": args.tail_seconds,
              "elapsed_seconds": round(time.monotonic() - started, 3), "results": results}
    with os.fdopen(os.open(args.report, os.O_WRONLY | os.O_EXCL | os.O_CREAT, 0o600), "w") as stream:
        json.dump(report, stream, indent=2, allow_nan=False)
        stream.write("\n")
    print(f"{audio_passed}/{len(results)} presets passed both note/release checks in {report['elapsed_seconds']:.2f} s.")
    return int(audio_passed != len(results))


if __name__ == "__main__":
    sys.exit(main())
