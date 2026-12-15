import { expect, test } from '@playwright/test'

test('Casa entrance, sound, hand pickup, manual mixing and release', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  // Record the short entrance before clicking. Software WebGL can finish
  // the entire transition before Playwright gets its next frame.
  const desk = page.locator('.casa')
  await desk.evaluate(element => {
    const phases: string[] = []
    const observer = new MutationObserver(() => {
      phases.push(element.getAttribute('data-phase') ?? '')
      if (phases.at(-1) === 'mixing') observer.disconnect()
    })
    observer.observe(element, { attributes: true, attributeFilter: ['data-phase'] })
    Object.assign(element, { phases })
  })
  await button('Enter studio').click()
  await expect(desk).toHaveAttribute('data-phase', 'mixing')
  expect(await desk.evaluate(element => Reflect.get(element, 'phases'))).toEqual(['moving', 'mixing'])
  await button('Play demo').click()
  await expect(button('Pause Deck A')).toBeVisible()
  await expect(page.locator('.cs-hardware')).toHaveAttribute('data-ready', 'true')
  await expect(page.locator('.cs-mirror').getByRole('button', { name: 'Start camera' })).toBeVisible()
  await expect(page.locator('.cs-mirror video')).toHaveJSProperty('srcObject', null)
  await expect.poll(() => page.locator('audio').first().evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0)
  const filter = page.getByLabel('Deck A filter')
  await expect(filter).toHaveValue('50')
  const dial = page.locator('.cs-channel.cs-a .cs-dial').first()
  const rect = (await dial.boundingBox())!
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2 + 40, rect.y + rect.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(filter).toHaveValue('80')
  await filter.press('Enter')
  await expect(filter).toHaveValue('50')
  await button('Beat sync Deck B').click()
  await expect(button('Beat sync Deck B')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('Beat sync Deck A')).toHaveText('Lead')
  expect(await page.locator('audio').nth(1).evaluate((el: HTMLAudioElement) => el.playbackRate)).toBeCloseTo(120 / 126)
  await button('Beat sync Deck B').click()
  await expect(page.locator('audio').nth(1)).toHaveJSProperty('playbackRate', 1)
  await button('Beat sync Deck A').click()
  await expect(button('Beat sync Deck B')).toHaveText('Lead')
  expect(await page.locator('audio').first().evaluate((el: HTMLAudioElement) => el.playbackRate)).toBeCloseTo(126 / 120)
  await button('Beat sync Deck A').click()
  await expect(page.locator('audio').first()).toHaveJSProperty('playbackRate', 1)
  await button('Deck A echo').click()
  await expect(button('Deck A echo')).toHaveAttribute('aria-pressed', 'true')
  await button('Start camera').click()
  await expect(page.locator('.cs-mirror')).toHaveAttribute('data-live', 'true', { timeout: 120_000 })
  await expect(page.locator('.cs-mirror')).toContainText('Engaged', { timeout: 180_000 })
  await expect(page.getByLabel('Deck A volume')).toHaveValue('82')
  await expect(filter).toHaveValue('50')
  await button('Control Deck B').click()
  await expect(page.locator('.cs-mirror')).toContainText('Deck B')
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Stop camera').click()
  await expect(page.locator('.cs-mirror video')).toHaveJSProperty('srcObject', null)
  await expect(button('Start camera')).toBeVisible()
  await button('Play Deck B').click()
  await expect(button('Pause Deck B')).toBeVisible()
  await button('Pause all').click()
  await expect(button('Play Deck A')).toBeVisible()
  await expect(button('Play Deck B')).toBeVisible()
  expect(errors).toEqual([])
})

test('reduced motion, missing demo and a successful retry', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/demo/neon-pulse.mp3', route => route.fulfill({ status: 404 }))
  await page.goto('/studio')
  await page.getByRole('button', { name: 'Enter studio' }).click()
  await expect(page.locator('.casa')).toHaveAttribute('data-phase', 'mixing')
  await expect(page.getByRole('button', { name: /Demo unavailable/ })).toBeVisible()
  await page.unroute('**/demo/neon-pulse.mp3')
  await page.getByRole('button', { name: /Demo unavailable/ }).click()
  await expect(page.getByRole('button', { name: 'Play demo' })).toBeEnabled()
})

test('the desk and camera prompt work without WebGL hardware', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value(this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
        return kind === 'webgl2' ? null : Reflect.apply(original, this, [kind, ...args])
      },
    })
  })
  await page.goto('/studio')
  await page.getByRole('button', { name: 'Enter studio' }).click()
  await page.getByRole('button', { name: 'Play demo' }).click()
  await expect(page.locator('.cs-hardware')).toBeHidden()
  await expect(page.locator('.cs-vinyl').first()).toBeVisible()
  const filter = page.getByLabel('Deck A filter')
  await filter.press('ArrowRight')
  await expect(filter).toHaveValue('51')
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible()
})

test('fixed demo follows the audible deck, takes over a blend and records on mobile', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/fixed-demo')
  await button('Enter studio').click()
  await button('Play demo').click()
  const fader = page.getByRole('slider', { name: 'Crossfader' })
  await expect(fader).toHaveValue('-100')
  await button('Deck A echo').click()
  await button('Reset Deck A FX').click()
  await expect(button('Deck A echo')).toHaveAttribute('aria-pressed', 'false')
  await button('Blend to B').click()
  await expect(button('Control Deck B')).toHaveAttribute('aria-pressed', 'true')
  await expect(fader).toHaveValue('100')
  await expect(button('Pause Deck B')).toBeVisible()
  await button('Blend to A').click()
  await expect.poll(async () => Number(await fader.inputValue())).toBeLessThan(95)
  await fader.press('Home')
  await expect(button('Cancel blend')).toHaveCount(0)
  await expect(fader).toHaveValue('-100')
  await expect(button('Pause Deck A')).toBeVisible()
  await expect(button('Pause Deck B')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Mix tools').click()
  await page.locator('.cs-pages .cs-a').click()
  await button('Set cue for Deck A').click()
  await expect(button('Set cue for Deck A')).toHaveAttribute('title', /Replace cue/)
  const loop = button('4-beat loop for Deck A')
  await loop.click()
  await expect(loop).toHaveAttribute('aria-pressed', 'true')
  await loop.click()
  await expect(loop).toHaveAttribute('aria-pressed', 'false')
  await button('Close mix tools').click()
  await button('Record mix').click()
  await button('Record Casa video').click()
  await expect(page.locator('.cs-record time')).toHaveText(/0:0[1-9]/)
  await button('Stop recording').click()
  const player = page.locator('dialog video')
  await expect(player).toBeVisible()
  await player.evaluate((element: HTMLAudioElement) => element.play())
  await expect.poll(() => player.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0)
  expect(await player.evaluate((video: HTMLVideoElement) => video.videoHeight)).toBe(1280)
  await page.screenshot({ path: 'artifacts/fixed-demo/portrait-take.png' })
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download mix' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.(webm|mp4)$/)
  await button('Keep for this tab').click()
  await button('Saved takes').click()
  await button('Discard').click()
  await button('Confirm discard').click()
  await expect(button('Saved takes')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('Casa wrist pickup and fingertip FX follow simulated hand landmarks', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  // Deliberately scripted landmarks for motions the static open-palm fixture cannot do.
  await page.route('**/vision_bundle-*.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      export class DrawingUtils { drawConnectors() {} drawLandmarks() {} }
      export const FilesetResolver = { forVisionTasks: async () => ({}) }
      export const HandLandmarker = { createFromOptions: async () => ({
        close() {},
        detectForVideo() {
          const { pose = 'open', x = '0.5', y = '0.55' } = document.body.dataset
          if (pose === 'gone' && innerWidth === 390) {
            const now = performance.now()
            if (!this.lastFrame || now - this.lastFrame > 300) this.stableSince = now
            this.lastFrame = now
            if (now - this.stableSince > 1500) document.body.dataset.mobileReady = 'true'
          }
          if (pose === 'gone') return { handedness: [], landmarks: [] }
          const wrist = Number(y)
          const points = Array.from({length: 21}, () => ({ x: .5, y: wrist, z: 0 }))
          for (const index of [5,9,13,17]) {
            const xx = index === 5 ? 1 - Number(x) : .5
            points[index] = {x: xx, y: wrist - .12, z: 0}
            points[index+1] = {x: xx, y: wrist - .19, z: 0}
            points[index+3] = {x: xx, y: pose === 'open' || index === 5 || (pose === 'relax' && index === 9) ? wrist - .31 : wrist - .10, z: 0}
          }
          if (pose === 'pinch') points[4] = { ...points[8], x: points[8].x + .006 }
          if (pose === 'open' && document.body.dataset.duo) {
            const other = points.map(p => ({x: p.x - .28, y: p.y - wrist + .55, z: 0}))
            if (document.body.dataset.duo === 'turn') other[0].x = .30
            return { handedness: [[{categoryName: 'Right'}], [{categoryName: 'Left'}]], landmarks: [points, other] }
          }
          return { handedness: [[{categoryName: 'Right'}]], landmarks: [points] }
        }
      }) }
    `,
  }))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const hand = (pose: string, y = .55, x = .5) => page.evaluate(data => {
    Object.assign(document.body.dataset, data)
  }, { pose, y, x })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/fixed-demo')
  await button('Enter studio').click()
  await button('Play demo').click()
  await button('Start camera').click()
  await expect(page.locator('.cs-level')).toBeVisible()
  const volume = page.getByLabel('Deck A volume')
  await expect(volume).toHaveValue('82')
  await hand('open', .75)
  await expect.poll(async () => Number(await volume.inputValue())).toBeLessThan(45)
  await hand('gone')
  await expect(page.locator('.cs-level')).toHaveCount(0)
  const held = await volume.inputValue()
  await hand('open', .45)
  await expect(page.locator('.cs-level')).toBeVisible()
  await expect(volume).toHaveValue(held)
  await expect(page.locator('.cs-level')).toBeVisible()
  await hand('relax', .63)
  await expect(page.locator('.cs-level')).toHaveCount(0)
  await expect(volume).toHaveValue(held)
  const reverb = button('Deck A reverb')
  const monitor = page.locator('.cs-point-surface')
  const target = button('Toggle Reverb on deck A')
  await expect(target).toBeVisible()
  await expect(target).toHaveAttribute('aria-pressed', 'false')
  await expect(monitor).toBeHidden()
  await page.locator('.cs-mirror').screenshot({ path: 'artifacts/fixed-demo/reverb-ready.png' })
  async function checkTip(x: number, y: number) {
    await expect(monitor).toBeVisible()
    await expect.poll(() => monitor.evaluate((surface, target) => {
      const bounds = surface.getBoundingClientRect()
      const video = document.querySelector('video')!
      const tip = surface.querySelector('.cs-tip')!.getBoundingClientRect()
      const frame = video.getBoundingClientRect()
      const scale = Math.min(frame.width / video.videoWidth, frame.height / video.videoHeight)
      const width = video.videoWidth * scale
      const height = video.videoHeight * scale
      return Math.max(Math.abs(bounds.width - width), Math.abs(bounds.height - height),
        Math.abs(tip.left + tip.width / 2 - (frame.left + (frame.width - width) / 2 + target.x * width)),
        Math.abs(tip.top + tip.height / 2 - (frame.top + (frame.height - height) / 2 + target.y * height)))
    }, { x, y })).toBeLessThan(1)
  }
  await hand('point', .55, .17)
  await checkTip(.17, .24)
  await expect(monitor.getByText('Pinch to select')).toBeVisible()
  await expect(target).toHaveCSS('background-color', 'rgb(162, 255, 202)')
  await page.waitForTimeout(850)
  await expect(reverb).toHaveAttribute('aria-pressed', 'false')
  await expect(button('Deck A delay')).toHaveAttribute('aria-pressed', 'false')
  await hand('pinch', .55, .17)
  await expect(reverb).toHaveAttribute('aria-pressed', 'true')
  await expect(target.locator('strong')).toHaveText('35%')
  await hand('pinch', .4, .17)
  await expect(target.locator('strong')).toHaveText('74%')
  await expect(volume).toHaveValue(held)
  await page.screenshot({ path: 'artifacts/fixed-demo/pinch-desktop.png' })
  await hand('gone')
  await expect(monitor).toBeHidden()
  await expect(reverb).toContainText('74%')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(target).toBeVisible()
  await expect(target).toContainText('74%')
  // A software WebGL resize can stall the camera for over a second. That
  // correctly drops a pending gesture. Start a fresh point on a steady feed.
  await expect(page.locator('body')).toHaveAttribute('data-mobile-ready', 'true')
  await page.evaluate(() => { document.body.dataset.duo = 'straight' })
  await hand('open', .55)
  await expect(page.locator('.cs-level')).toBeVisible()
  await expect(target.locator('strong')).toHaveText('74%')
  const filter = page.getByLabel('Deck A filter')
  await expect(page.locator('.cs-coach small')).toContainText('R ↻')
  await expect(filter).toHaveValue('50')
  await page.evaluate(() => { document.body.dataset.duo = 'turn' })
  await hand('open', .7)
  await expect(filter).not.toHaveValue('50')
  await expect.poll(async () => parseInt(await target.locator('strong').innerText())).toBeLessThan(60)
  await expect(volume).toHaveValue(held)
  await page.screenshot({ path: 'artifacts/fixed-demo/pinch-phone.png' })
  await page.evaluate(() => { delete document.body.dataset.duo })
  await hand('point', .55, .83)
  await checkTip(.83, .24)
  await expect(filter).toHaveValue('50')
  await expect(monitor.getByText('Pinch to turn off')).toBeVisible()
  await hand('pinch', .55, .83)
  await expect(reverb).toHaveAttribute('aria-pressed', 'false')
  await expect(volume).toHaveValue(held)
  await hand('gone')
  await expect(monitor).toBeHidden()
  await target.click()
  await expect(reverb).toHaveAttribute('aria-pressed', 'true')
  await target.click()
  await expect(reverb).toHaveAttribute('aria-pressed', 'false')
  await button('Stop camera').click()
  await expect(target).toHaveCount(0)
  await button('Mix tools').click()
  await expect(page.getByLabel('Deck A channel level')).toHaveValue(held)
  await page.getByLabel('Deck A channel level').press('Home')
  await expect(volume).toHaveValue('0')
  await page.getByLabel('Deck A effect', { exact: true }).selectOption('phaser')
  await expect(page.getByLabel('Deck A effect', { exact: true })).toHaveValue('phaser')
  expect(errors).toEqual([])
})
