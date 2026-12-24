import { screen } from 'storybook/test'

/** An unmount before the opening slide starts would leave gorhom's sheet on screen. */
export async function sheetAtRest() {
  let top = Number.NaN
  for (let still = 0; still < 10; ) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const next = screen.getByRole('dialog').getBoundingClientRect().top
    still = next === top && next < window.innerHeight / 2 ? still + 1 : 0
    top = next
  }
}
