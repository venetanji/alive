//! Private, opt-in Linux callback attribution. Never used as timing acceptance.
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, OnceLock,
    },
    time::Instant,
};

pub const CAPACITY: usize = 4096;
pub const FIELDS: [&str; 12] = [
    "epoch_id",
    "callback_ordinal",
    "tid",
    "frames",
    "rate_hz",
    "wall_start_ns",
    "wall_end_ns",
    "cpu_before_ns",
    "cpu_after_ns",
    "render_calls",
    "flags",
    "native_render_failures",
];
pub const CPU_UNAVAILABLE: u64 = 1;
pub const CPU_REGRESSION: u64 = 2;
pub const WALL_REGRESSION: u64 = 4;
pub const IDENTITY_INVALID: u64 = 8;
pub const SILENCED: u64 = 16;

#[derive(Clone, Copy)]
pub struct Sample {
    pub epoch: u64,
    pub ordinal: u64,
    pub frames: Option<u64>,
    pub rate: u32,
    pub wall_start: u64,
    pub wall_end: u64,
    pub cpu_before: Option<u64>,
    pub cpu_after: Option<u64>,
    pub render_calls: u64,
    pub native_render_failures: u64,
    pub silenced: bool,
}

pub struct Store {
    slots: Box<[[AtomicU64; 12]]>,
    samples: AtomicU64,
    observed: AtomicU64,
    stored: AtomicU64,
    dropped: AtomicU64,
    invalid: AtomicU64,
    overflow: AtomicU64,
    anchor_invalid: AtomicU64,
}

impl Default for Store {
    fn default() -> Self {
        let slots = (0..CAPACITY)
            .map(|_| std::array::from_fn(|_| AtomicU64::new(0)))
            .collect::<Vec<_>>()
            .into_boxed_slice();
        // Force writable pages before stream creation, even if allocation used lazy zero pages.
        for row in &slots {
            for slot in row {
                slot.store(0, Ordering::SeqCst);
            }
        }
        Self {
            slots,
            samples: AtomicU64::new(0),
            observed: AtomicU64::new(0),
            stored: AtomicU64::new(0),
            dropped: AtomicU64::new(0),
            invalid: AtomicU64::new(0),
            overflow: AtomicU64::new(0),
            anchor_invalid: AtomicU64::new(0),
        }
    }
}

impl Store {
    // One callback writer, bounded stores only. Readers never access ordinary callback memory.
    fn tick(&self, counter: &AtomicU64) {
        let old = counter.load(Ordering::Relaxed);
        if old == u64::MAX {
            self.overflow.store(1, Ordering::Release);
        } else {
            counter.store(old + 1, Ordering::Release);
        }
    }
    pub fn observe(&self, sample: Sample, tid: impl FnOnce() -> Option<u64>) {
        self.tick(&self.samples);
        let mut flags = 0;
        if sample.cpu_before.is_none() || sample.cpu_after.is_none() {
            flags |= CPU_UNAVAILABLE;
        } else if sample.cpu_after < sample.cpu_before {
            flags |= CPU_REGRESSION;
        }
        let elapsed = sample.wall_end.checked_sub(sample.wall_start);
        if elapsed.is_none() {
            flags |= WALL_REGRESSION;
        }
        if sample.epoch == 0 || sample.ordinal == 0 || sample.ordinal == u64::MAX {
            flags |= IDENTITY_INVALID;
        }
        let over =
            sample
                .frames
                .filter(|n| *n > 0)
                .zip(elapsed)
                .is_some_and(|(frames, elapsed)| {
                    elapsed as u128 * sample.rate as u128 > frames as u128 * 1_000_000_000
                });
        if over {
            self.tick(&self.observed);
            let tid = tid().filter(|n| *n > 0);
            if tid.is_none() {
                flags |= IDENTITY_INVALID;
            }
            let index = self.stored.load(Ordering::Relaxed) as usize;
            if index == CAPACITY {
                self.tick(&self.dropped);
            } else {
                let row = [
                    sample.epoch,
                    sample.ordinal,
                    tid.unwrap_or(0),
                    sample.frames.unwrap_or(0),
                    sample.rate as u64,
                    sample.wall_start,
                    sample.wall_end,
                    sample.cpu_before.unwrap_or(0),
                    sample.cpu_after.unwrap_or(0),
                    sample.render_calls,
                    flags | if sample.silenced { SILENCED } else { 0 },
                    sample.native_render_failures,
                ];
                for (slot, value) in self.slots[index].iter().zip(row) {
                    slot.store(value, Ordering::Relaxed);
                }
                self.stored.store(index as u64 + 1, Ordering::Release);
            }
        }
        if flags != 0 {
            self.tick(&self.invalid);
        }
    }
    // The owner may request rows only after every stream callback has retired.
    pub fn json(&self, quiescent: bool) -> serde_json::Value {
        let stored = self.stored.load(Ordering::Acquire);
        let observed = self.observed.load(Ordering::Acquire);
        let dropped = self.dropped.load(Ordering::Acquire);
        let invalid = self.invalid.load(Ordering::Acquire);
        let overflow = self.overflow.load(Ordering::Acquire) != 0;
        let anchor_invalid = self.anchor_invalid.load(Ordering::Acquire) != 0;
        let mut value = serde_json::json!({"schema":"alive-callback-attribution-v1",
            "capacity":CAPACITY,"record_fields":FIELDS,"record_bytes":12 * 8,
            "samples":self.samples.load(Ordering::Acquire).to_string(),
            "observed":observed.to_string(),"stored":stored.to_string(),"dropped":dropped.to_string(),
            "invalid_samples":invalid.to_string(),"counter_overflow":overflow,
            "anchor_invalid":anchor_invalid,
            "quiescent":quiescent,"complete":quiescent && dropped == 0 && invalid == 0 && !overflow && !anchor_invalid && observed == stored,
            "clock_boundary":"calling-thread CPU before wall-start through after wall-end; enclosing interval includes wall clock read costs",
            "flag_bits":{"cpu_unavailable":CPU_UNAVAILABLE,"cpu_regression":CPU_REGRESSION,
                "wall_regression":WALL_REGRESSION,"identity_invalid":IDENTITY_INVALID,"silenced":SILENCED},
            "timing_acceptance":false});
        if quiescent {
            value["events"] = (0..stored as usize)
                .map(|i| {
                    self.slots[i]
                        .iter()
                        .map(|n| n.load(Ordering::Relaxed).to_string())
                        .collect::<Vec<_>>()
                })
                .collect::<Vec<_>>()
                .into();
        }
        value
    }
}

pub fn clock_ns(id: libc::clockid_t) -> Option<u64> {
    let mut value = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    if unsafe { libc::clock_gettime(id, &mut value) } != 0 {
        return None;
    }
    if !(0..1_000_000_000).contains(&value.tv_nsec) {
        return None;
    }
    u64::try_from(value.tv_sec)
        .ok()?
        .checked_mul(1_000_000_000)?
        .checked_add(value.tv_nsec as u64)
}
pub fn cpu_ns() -> Option<u64> {
    clock_ns(libc::CLOCK_THREAD_CPUTIME_ID)
}
pub fn tid() -> Option<u64> {
    u64::try_from(unsafe { libc::gettid() })
        .ok()
        .filter(|n| *n > 0)
}

#[derive(Clone, Copy)]
pub struct Anchor {
    pub mono_before: Option<u64>,
    pub mono_after: Option<u64>,
    pub cpu_resolution: Option<u64>,
}
impl Anchor {
    pub fn json(self) -> serde_json::Value {
        serde_json::json!({"clock":"CLOCK_MONOTONIC","origin_before_ns":self.mono_before.map(|n|n.to_string()),
            "origin_after_ns":self.mono_after.map(|n|n.to_string()),
            "valid":self.mono_before.zip(self.mono_after).is_some_and(|(a,b)|b>=a),
            "cpu_clock":"CLOCK_THREAD_CPUTIME_ID","cpu_resolution_ns":self.cpu_resolution.map(|n|n.to_string())})
    }
}
pub struct Context {
    pub epoch: u64,
    pub store: Arc<Store>,
    pub anchor: OnceLock<Anchor>,
}
impl Context {
    pub fn new(epoch: u64, store: Arc<Store>) -> Self {
        Self {
            epoch,
            store,
            anchor: OnceLock::new(),
        }
    }
    pub fn origin(&self) -> Instant {
        // Resolve/prewarm libc paths and touch the preallocated store off the callback.
        let _ = cpu_ns();
        let _ = tid();
        let mut res = libc::timespec {
            tv_sec: 0,
            tv_nsec: 0,
        };
        let cpu_resolution =
            if unsafe { libc::clock_getres(libc::CLOCK_THREAD_CPUTIME_ID, &mut res) } == 0 {
                u64::try_from(res.tv_sec)
                    .ok()
                    .and_then(|n| n.checked_mul(1_000_000_000))
                    .and_then(|n| {
                        u64::try_from(res.tv_nsec)
                            .ok()
                            .and_then(|v| n.checked_add(v))
                    })
            } else {
                None
            };
        let mono_before = clock_ns(libc::CLOCK_MONOTONIC);
        let origin = Instant::now();
        let mono_after = clock_ns(libc::CLOCK_MONOTONIC);
        if !mono_before.zip(mono_after).is_some_and(|(a, b)| b >= a)
            || !cpu_resolution.is_some_and(|n| n > 0)
        {
            self.store.anchor_invalid.store(1, Ordering::Release);
        }
        if self
            .anchor
            .set(Anchor {
                mono_before,
                mono_after,
                cpu_resolution,
            })
            .is_err()
        {
            self.store.anchor_invalid.store(1, Ordering::Release);
        }
        origin
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Sample {
        Sample {
            epoch: 7,
            ordinal: 11,
            frames: Some(512),
            rate: 48000,
            wall_start: 123,
            wall_end: 11_000_123,
            cpu_before: Some(1000),
            cpu_after: Some(501_000),
            render_calls: 1,
            native_render_failures: 0,
            silenced: false,
        }
    }
    #[test]
    fn strict_budget_and_ordered_identity_are_retained() {
        let store = Store::default();
        let mut s = sample();
        s.frames = Some(480);
        s.wall_end = s.wall_start + 10_000_000;
        store.observe(s, || panic!("equal budget must not request TID"));
        s.wall_end += 1;
        store.observe(s, || Some(42));
        s.epoch = 8;
        s.ordinal = 1;
        store.observe(s, || Some(43));
        let value = store.json(true);
        assert_eq!(value["observed"], "2");
        assert_eq!(value["events"][0][0], "7");
        assert_eq!(value["events"][0][1], "11");
        assert_eq!(value["events"][0][2], "42");
        assert_eq!(value["events"][1][0], "8");
        assert_eq!(value["events"][1][2], "43");
    }
    #[test]
    fn active_export_hides_events_and_cannot_claim_completeness() {
        let store = Store::default();
        store.observe(sample(), || Some(42));
        let active = store.json(false);
        assert!(active["events"].is_null());
        assert_eq!(active["complete"], false);
        assert_eq!(store.json(true)["complete"], true);
    }
    #[test]
    fn full_capacity_preserves_first_events_and_reports_every_drop() {
        let store = Store::default();
        for ordinal in 1..=CAPACITY as u64 + 2 {
            store.observe(
                Sample {
                    ordinal,
                    ..sample()
                },
                || Some(42),
            );
        }
        let value = store.json(true);
        assert_eq!(value["stored"], CAPACITY.to_string());
        assert_eq!(value["dropped"], "2");
        assert_eq!(value["events"][0][1], "1");
        assert_eq!(value["events"][CAPACITY - 1][1], CAPACITY.to_string());
        assert_eq!(value["complete"], false);
    }
    #[test]
    fn unavailable_regressing_clocks_and_identity_are_explicit() {
        let store = Store::default();
        store.observe(
            Sample {
                cpu_before: None,
                ..sample()
            },
            || Some(42),
        );
        store.observe(
            Sample {
                cpu_after: Some(0),
                ..sample()
            },
            || Some(42),
        );
        store.observe(sample(), || None);
        store.observe(
            Sample {
                wall_end: 0,
                ..sample()
            },
            || panic!("not over budget"),
        );
        let value = store.json(true);
        assert_eq!(value["invalid_samples"], "4");
        assert_eq!(value["events"][0][10], CPU_UNAVAILABLE.to_string());
        assert_eq!(value["events"][1][10], CPU_REGRESSION.to_string());
        assert_eq!(value["events"][2][10], IDENTITY_INVALID.to_string());
        assert_eq!(value["complete"], false);
    }
    #[test]
    fn counter_exhaustion_invalidates_instead_of_wrapping() {
        let store = Store::default();
        store.samples.store(u64::MAX, Ordering::Relaxed);
        store.observe(sample(), || Some(42));
        let value = store.json(true);
        assert_eq!(value["samples"], u64::MAX.to_string());
        assert_eq!(value["counter_overflow"], true);
        assert_eq!(value["complete"], false);
    }
    #[test]
    fn actual_linux_clocks_tid_and_origin_anchor_are_available() {
        let context = Context::new(1, Arc::default());
        let origin = context.origin();
        let before = cpu_ns().unwrap();
        let after = cpu_ns().unwrap();
        assert!(after >= before);
        assert!(tid().unwrap() > 0);
        assert!(origin.elapsed().as_nanos() > 0);
        let anchor = context.anchor.get().unwrap().json();
        assert_eq!(anchor["valid"], true);
        assert!(
            anchor["cpu_resolution_ns"]
                .as_str()
                .unwrap()
                .parse::<u64>()
                .unwrap()
                > 0
        );
        assert_eq!(clock_ns(-12345), None);
    }
    #[test]
    fn zero_or_invalid_frames_never_create_budget_events() {
        let store = Store::default();
        for frames in [None, Some(0)] {
            store.observe(Sample { frames, ..sample() }, || panic!("no budget"));
        }
        assert_eq!(store.json(true)["observed"], "0");
        assert_eq!(store.json(true)["samples"], "2");
    }
}
