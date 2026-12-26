use std::time::Instant;

/// Milliseconds on a clock that never goes backwards. Tests drive a fake one.
pub trait Clock: Send + Sync {
    fn now(&self) -> u64;
}

pub struct SystemClock(Instant);

impl Default for SystemClock {
    fn default() -> Self {
        Self(Instant::now())
    }
}

impl Clock for SystemClock {
    fn now(&self) -> u64 {
        u64::try_from(self.0.elapsed().as_millis()).unwrap_or(u64::MAX)
    }
}
