# On Android, `setTimeout(0)` waits for the next frame

React Native 0.83.6's bridgeless runtime hands every `setTimeout` to
`JavaTimerManager.createTimer`, which runs a timer from a Choreographer
frame callback "regardless of whether it has already expired (i.e. the
delay is 0)". The old bridge's zero-delay shortcut,
`createAndMaybeCallTimer`, isn't on that path. So `setTimeout(0)` costs
up to a frame: 8.3 ms on average on a Galaxy Z Fold at 120 Hz, and up to
16.7 ms on a 60 Hz screen.

A loop that yields per item pays that per item. The native model hash
yielded after every 1 MiB chunk, so the 309 MB EmbeddingGemma data file
took 294 yields and 2.5–6.6 s, against 0.45 s for the hash with no
yield. The CPU also clocks down in the gaps, so the hashing itself ran
2–4× slower between yields.

## How to apply

- To keep the JS thread responsive through a long loop on native, yield
  by elapsed time, not per item. `hashFile` in
  `lib/embedder/download/driver.native.ts` yields once 50 ms of hashing
  has passed since its last yield.
- Time loop variants on a device under the same input. Android's touch
  boost raises the CPU clock while `adb shell input tap` runs, so a run
  with taps comes out faster than an idle one.
