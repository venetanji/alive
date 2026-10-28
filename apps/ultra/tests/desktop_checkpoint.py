"""Terminal lifecycle and bounded pilot projection for the desktop journey."""
import math
from stream_measurement import MAX_AUDIO, MAX_METADATA, MAX_WALL, PlayingIntervals


def playing_dwell(required, played):
    return min(90, max(0, required - played))


class AuditedPlayingIntervals(PlayingIntervals):
    def __init__(self, writer):
        super().__init__()
        self.writer = writer

    def observe(self, now, running, frames, action, rate=48000):
        previous, before = self.last, self.seconds
        result = super().observe(now, running, frames, action, rate)
        self.writer.write({'monotonic': now, 'running': running, 'frame': frames,
                           'action': action, 'rate': rate,
                           'previous_monotonic': previous[0] if previous else None,
                           'previous_running': previous[1] if previous else None,
                           'previous_frame': previous[2] if previous else None,
                           'previous_action': previous[3] if previous else None,
                           'elapsed_seconds': now - previous[0] if previous else None,
                           'credited_seconds': self.seconds - before})
        return result


class DesktopCheckpoint:
    def __init__(self):
        self.retired = False
        self.complete = False

    def retire(self, operation):
        if self.retired or self.complete:
            raise RuntimeError('retirement already completed')
        result = operation()
        self.retired = True
        return result

    def quit(self, operation):
        if not self.retired or self.complete:
            raise RuntimeError('retirement required before terminal quit')
        result = operation()
        self.complete = True
        return result


def project_pilot(*, playing_seconds, capture_wall_seconds, audio_bytes,
                  metadata_bytes, epoch_attempts, fixed_wall_seconds,
                  fixed_audio_bytes, fixed_metadata_bytes, fixed_epoch_attempts,
                  target_seconds):
    values = (playing_seconds, capture_wall_seconds, audio_bytes, metadata_bytes,
              epoch_attempts, fixed_wall_seconds, fixed_audio_bytes,
              fixed_metadata_bytes, fixed_epoch_attempts, target_seconds)
    if any(not math.isfinite(v) or v < 0 for v in values) or not playing_seconds or not target_seconds:
        raise ValueError('pilot quantities must be finite and nonnegative with positive playing and target')
    totals = (capture_wall_seconds, audio_bytes, metadata_bytes, epoch_attempts)
    fixed = (fixed_wall_seconds, fixed_audio_bytes, fixed_metadata_bytes, fixed_epoch_attempts)
    if any(f > t for f, t in zip(fixed, totals)):
        raise ValueError('fixed overhead exceeds pilot total')
    scale = target_seconds / playing_seconds
    names = ('wall_seconds', 'audio_bytes', 'metadata_bytes', 'epoch_attempts')
    result = {name: f + (total - f) * scale for name, total, f in zip(names, totals, fixed)}
    limits = dict(zip(names, (MAX_WALL, MAX_AUDIO, MAX_METADATA, 256)))
    result['limits'] = limits
    result['headroom'] = {name: limits[name] - result[name] for name in names}
    result['headroom_fraction'] = {name: result['headroom'][name] / limits[name] for name in names}
    result['exceeded_limits'] = [name for name in names if result[name] > limits[name]]
    result['within_limits'] = not result['exceeded_limits']
    return result


class DrivingObserver:
    """Observe on the calling thread, bracketing controls and long waits."""
    def __init__(self, measure, read, clock, sleep):
        self.measure, self.read, self.clock, self.raw_sleep = measure, read, clock, sleep
        self.reading = False
        self.action_depth = 0
        self.last_observation = None

    def observe(self):
        if self.reading:
            return None
        self.reading = True
        try:
            return self.measure.observe(self.read)
        finally:
            self.last_observation = self.clock()
            self.reading = False

    def action(self, name, operation):
        outer = self.action_depth == 0
        if outer:
            self.observe()
        failures, result = [], None
        self.action_depth += 1
        try:
            with self.measure.action(name):
                result = operation()
        except BaseException as error:
            failures.append(error)
        finally:
            self.action_depth -= 1
        if outer:
            try:
                self.observe()
            except BaseException as error:
                failures.append(error)
        if len(failures) == 1:
            raise failures[0]
        if failures:
            raise BaseExceptionGroup('action and observation failures', failures)
        return result

    def sleep(self, seconds):
        deadline = self.clock() + seconds
        while True:
            remaining = deadline - self.clock()
            if remaining <= 0:
                break
            self.raw_sleep(min(1, remaining))
            self.observe()
