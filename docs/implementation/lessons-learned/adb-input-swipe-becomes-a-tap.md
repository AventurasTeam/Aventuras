# `adb shell input swipe` over a frozen app can land as a tap

A swipe sent with `adb shell input swipe` while the app is frozen, or far
behind, can reach it as a press down and a release, with no move between
them. Nothing takes the touch from the row under it, which fires
`onPress`. It looks like a product bug, a swipe that opens a row, and a
guard against it would guard the app from the test tool.

Found in Slice 7b.8 on an Android 16 emulator, on the memory probe's
score table with a filter change right after each swipe:

| Swipes sent through         | Swipes | Reached a row | Taken as a press |
| --------------------------- | ------ | ------------- | ---------------- |
| `input swipe`               | 192    | 185           | 16               |
| the emulator's touch screen | 168    | 103           | 0                |

Both ran on an emulator slowed by busy loops and on a loaded host. In
all 31 presses that came from a swipe, with and without a trial guard,
`onPressIn` and `onPress` were the swipe's whole length apart, and the
row got no move event. No real phone was tried.

## Why

Read in the image's `services.jar`, `InputShellCommand.sendSwipe`: it
sends the down, then moves for as long as the swipe's own time lasts,
then the up at the end point. It waits after each event until the app
has handled it. Over a frozen app that first wait alone outlasts an 80
or 120 ms swipe, so its time is up before a single move is sent, and a
scroller has no move to take the touch over with. The presses measured
fit that: each lasted longer than the swipe was asked to.

## How to apply

- Before calling a press after a swipe a bug, send the same swipe
  through the emulator's own touch screen. Its console
  (`localhost:<console port>`, 5556 for `emulator-5556`; `auth` with the
  token in `~/.emulator_console_auth_token`) takes
  `event mouse <x> <y> 0 1` for each point, about every 8 ms, and the
  same with a last `0` to lift. Android gets the moves whether or not
  the app is frozen.
- Check that the swipes arrived: under a heavy host load, in three of
  the runs 58 of 72 console strokes never reached a row. Count
  `onPressIn` beside `onPress`.
- `input swipe` is fine for scrolling an app that keeps up, and
  `input tap` for a tap.
- Don't measure a guard from `onPressOut`: when a scroller takes the
  touch over, its position is wrong. And a press sent by an
  accessibility service has no position at all, so a guard that asks for
  a short distance, in place of refusing a long one, blocks TalkBack.
