import { expect, test } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { readFile, writeFile } from 'node:fs/promises'
import ts from 'typescript'

test('renders a transparent neutral filter and an audible sweep in Web Audio', async ({ page }) => {
  for (const file of ['djAudio', 'vision']) {
    const source = await readFile(new URL(`../src/lib/${file}.ts`, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
    })
    await page.route(`**/test-audio/${file}`, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: outputText }))
  }

  await page.goto('/classic')
  const signals = await page.evaluate(async (url) => {
    const { createDeckFilter } = await import(url)
    const result: Record<string, number> = {}
    for (const [filter, frequency] of [[50, 60], [50, 12_000], [0, 12_000], [100, 60]]) {
      const rate = 48_000
      const context = new OfflineAudioContext(1, rate / 4, rate)
      const source = context.createBufferSource()
      const buffer = context.createBuffer(1, context.length, rate)
      const input = buffer.getChannelData(0)
      for (let index = 0; index < input.length; index += 1) {
        input[index] = 0.5 * Math.sin(index * frequency / rate * Math.PI * 2)
      }
      source.buffer = buffer
      createDeckFilter(context, source, filter).output.connect(context.destination)
      source.start()
      const output = (await context.startRendering()).getChannelData(0)
      result[`${filter}/${frequency}`] = output.subarray(4_800).reduce(
        (peak, value, index) => Math.max(peak, filter === 50 ? Math.abs(value - input[index + 4_800]) : Math.abs(value)),
        0,
      )
    }
    return result
  }, '/test-audio/djAudio')
  expect(signals['50/60']).toBe(0)
  expect(signals['50/12000']).toBe(0)
  expect(signals['0/12000']).toBeLessThan(0.01)
  expect(signals['100/60']).toBeLessThan(0.01)
})

test('keeps a four-beat loop on the audio clock across repeated wraps', async ({ page }) => {
  const manifest = JSON.parse(await readFile(new URL('../dist/.vite/manifest.json', import.meta.url), 'utf8'))
  await page.goto('/classic')
  const result = await page.evaluate(async (moduleUrl) => {
    const { createDeckLoop } = await import(moduleUrl)
    const rate = 48_000
    const context = new OfflineAudioContext(1, rate * 8, rate)
    const input = context.createBuffer(1, rate * 5, rate)
    const samples = input.getChannelData(0)
    for (const [index, amplitude] of [0.25, 0.4, 0.55, 0.7].entries()) {
      samples[rate + 2_400 + index * rate / 2] = amplitude
    }
    samples[rate] = -1
    samples[rate * 3 - 1] = 1
    const loop = createDeckLoop(context, context.destination, input, { start: 1, end: 3 }, 1)
    loop.play()
    const output = (await context.startRendering()).getChannelData(0)
    const peaks: number[] = []
    for (let index = 0; index < output.length; index += 1) {
      if (Math.abs(output[index]) > 0.2) peaks.push(index)
    }
    return { peaks, expected: Array.from({ length: 16 }, (_, index) => 2_400 + index * rate / 2) }
  }, `/${manifest['src/lib/deckLoop.ts'].file}`)
  expect(result.peaks).toEqual(result.expected)
})

test('recovers from loop preparation failure and clears the loop on cue', async ({ page }) => {
  await page.addInitScript(() => {
    const decode = AudioContext.prototype.decodeAudioData
    let shouldFail = true
    AudioContext.prototype.decodeAudioData = function (...args) {
      if (!shouldFail) return decode.apply(this, args)
      shouldFail = false
      return Promise.reject(new DOMException('Test decoder failure', 'EncodingError'))
    }
  })
  await page.goto('/classic')
  await page.getByRole('button', { name: 'Try demo now' }).click()
  const deck = page.getByRole('region', { name: 'Deck A waveform' })
  const loop = deck.getByRole('button', { name: '4-beat loop for Deck A' })
  await loop.click()
  await expect(deck.getByRole('status')).toContainText('Could not prepare the loop')
  const media = page.locator('audio').first()
  expect(await media.evaluate((element) => (element as HTMLAudioElement).paused)).toBe(false)
  await loop.click()
  await expect(loop).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^Cue Deck A/ }).click()
  await expect(loop).toHaveAttribute('aria-pressed', 'false')
  await expect(deck.getByRole('slider', { name: 'Seek Deck A' })).toHaveValue('0')
})

for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  test(`cues, loops, mixes, records and shares at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    await page.addInitScript(() => {
      let attempts = 0
      Object.defineProperty(navigator, 'canShare', { value: ({ files }: ShareData) => files?.length === 1 })
      Object.defineProperty(navigator, 'share', { value: (data: ShareData) => {
        attempts += 1
        if (attempts === 1) return Promise.reject(new DOMException('Share target unavailable', 'NotAllowedError'))
        const file = data.files?.[0]
        document.documentElement.dataset.sharedMix = JSON.stringify(file && {
          type: file.type, name: file.name, size: file.size, keys: Object.keys(data),
        })
        return Promise.resolve()
      } })
    })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    await page.goto('/classic')
    await page.getByRole('button', { name: 'Try demo now' }).click()
    const deckB = page.getByRole('region', { name: 'Deck B waveform' })
    const seek = deckB.getByRole('slider', { name: 'Seek Deck B' })
    const position = async () => Number(await seek.inputValue())
    await expect(seek).toBeEnabled()
    await seek.press('Home')
    for (let index = 0; index < 16; index += 1) await seek.press('ArrowRight')
    const cueTime = await position()
    expect(cueTime).toBeGreaterThan(0.6)
    await deckB.getByRole('button', { name: 'Set cue for Deck B' }).click()
    await seek.press('End')
    const cue = page.getByRole('button', { name: /^Cue Deck B/ })
    await cue.click()
    await expect.poll(position).toBeCloseTo(cueTime, 1)

    const loop = deckB.getByRole('button', { name: '4-beat loop for Deck B' })
    await loop.click()
    await expect(loop).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: /^Play Deck B/ }).click()
    const crossfader = page.getByRole('slider', { name: 'Crossfader' })
    await crossfader.press('End')
    await expect(crossfader).toHaveValue('100')
    await expect.poll(() => deckB.getByRole('meter').evaluate((element) =>
      (element as HTMLMeterElement).value)).toBeGreaterThan(20)
    await expect.poll(position).toBeGreaterThan(1.7)
    await expect.poll(position).toBeLessThan(1.4)
    const buttons = await deckB.getByRole('button').evaluateAll((items) => items.map((item) => {
      const { top, height } = item.getBoundingClientRect()
      return { top, height }
    }))
    expect(buttons[0].top).toBe(buttons[1].top)
    expect(buttons.every(({ height }) => height >= 24)).toBe(true)
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(() => deckB.evaluate((region) => region.getBoundingClientRect().bottom))
      .toBeLessThanOrEqual(viewport.height)
    await page.screenshot({ path: testInfo.outputPath(`active-loop-${viewport.width}.png`) })
    await page.getByRole('button', { name: 'Record audio-only master mix' }).click()
    const stop = page.getByRole('button', { name: 'Stop audio-only master mix recording' })
    await expect(stop).toContainText('0:01')
    await loop.click()
    await expect(loop).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => page.locator('audio').nth(1).evaluate((element) =>
      (element as HTMLAudioElement).paused)).toBe(false)
    await stop.click()
    const dialog = page.getByRole('dialog', { name: 'Your master mix is ready' })
    await expect(dialog).toBeVisible()
    const preview = dialog.locator('audio')
    await expect(preview).toHaveAttribute('src', /^blob:/)
    await preview.evaluate((audio) => (audio as HTMLAudioElement).play())
    await expect.poll(() => preview.evaluate((audio) => (audio as HTMLAudioElement).currentTime)).toBeGreaterThan(0.1)
    await preview.evaluate((audio) => (audio as HTMLAudioElement).pause())
    const share = dialog.getByRole('button', { name: 'Share mix' })
    const download = dialog.getByRole('link', { name: 'Download mix' })
    await expect(share).toBeInViewport()
    await share.click()
    await expect(dialog.getByRole('status')).toContainText('Download the mix')
    await share.click()
    const file = await page.locator('html').getAttribute('data-shared-mix')
    expect(JSON.parse(file ?? 'null')).toEqual({
      type: expect.stringMatching(/^audio\/(webm|mp4)$/),
      name: expect.stringMatching(/\.(webm|m4a)$/),
      size: expect.any(Number),
      keys: ['files'],
    })
    expect(JSON.parse(file!).size).toBeGreaterThan(512)
    await page.screenshot({ path: testInfo.outputPath(`share-mix-${viewport.width}.png`) })
    const [saved] = await Promise.all([page.waitForEvent('download'), download.click()])
    expect(saved.suggestedFilename()).toBe(JSON.parse(file!).name)
    await dialog.getByRole('button', { name: 'Keep for this tab' }).click()
    await expect(dialog).toHaveCount(0)
    const replay = page.getByRole('button', { name: 'Open local master mix replay' })
    await expect(replay).toBeFocused()
    await replay.click()
    await dialog.getByRole('button', { name: 'Discard' }).click()
    await expect(dialog).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

test('fits the responsive booth and honors reduced motion', async ({ page }, testInfo) => {
  await page.goto('/classic')
  await page.getByRole('button', { name: 'Try demo now' }).click()
  await expect(page.getByRole('region', { name: 'Deck A waveform' })).toBeVisible()
  const records = page.locator('.uv-platter i')
  await expect(records.first()).toHaveCSS('animation-play-state', 'running')
  await expect(records.last()).toHaveCSS('animation-play-state', 'paused')
  for (const viewport of [
    { width: 320, height: 740 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 844, height: 390 },
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport)
    const layout = await page.evaluate(() => {
      const selectors = ['.uv-camera-shell', '.uv-mix-strip', '.uv-waveform-stack']
      return {
        width: document.documentElement.scrollWidth,
        boxes: selectors.map((selector) => {
          const { left, right, height } = document.querySelector(selector)!.getBoundingClientRect()
          return { left, right, height }
        }),
      }
    })
    expect(layout.width).toBeLessThanOrEqual(viewport.width)
    for (const box of layout.boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(viewport.width)
      expect(box.height).toBeGreaterThan(0)
    }
    if (viewport.width === 1280 || viewport.width === 390) {
      await page.screenshot({ path: testInfo.outputPath(`booth-${viewport.width}.png`) })
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(records.first()).toHaveCSS('animation-name', 'none')
})

for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  test(`larger camera and per-deck audio effects at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    await page.goto('/classic')
    await expect(page).toHaveTitle(/Ultra Vision/)
    await page.getByRole('button', { name: 'Try demo now' }).click()
    await expect(page.getByRole('region', { name: 'Deck B waveform' })).toBeVisible()
    const camera = page.locator('.uv-camera-shell')
    await expect(camera).toBeVisible()
    expect((await camera.boundingBox())!.height).toBeGreaterThanOrEqual(viewport.width === 1280 ? 370 : 350)
    const firstAudio = page.locator('audio').first()
    const before = await firstAudio.evaluate((audio) => (audio as HTMLAudioElement).currentTime)
    for (const effect of ['Phaser', 'Flanger', 'Echo', 'Delay']) {
      const button = page.getByRole('button', { name: `${effect} effect`, exact: true })
      await expect(button).toBeInViewport()
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('.uv-fx-buttons [aria-pressed="true"]')).toHaveCount(1)
      await expect(firstAudio).toHaveJSProperty('paused', false)
    }
    const depth = page.getByRole('slider', { name: 'Effect depth' })
    await depth.focus()
    await page.keyboard.press('Home')
    await expect(depth).toHaveValue('0')
    await page.keyboard.press('End')
    await expect(depth).toHaveValue('100')
    await page.getByRole('button', { name: 'Deck B', exact: true }).click()
    await expect(page.locator('.uv-fx-buttons [aria-pressed="true"]')).toHaveCount(0)
    await expect(depth).toHaveValue('35')
    await page.getByRole('button', { name: 'Deck A', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Delay effect' })).toHaveAttribute('aria-pressed', 'true')
    await page.screenshot({ path: testInfo.outputPath(`effects-active-${viewport.width}.png`), fullPage: true })
    await page.getByRole('button', { name: 'Reset Deck A FX' }).click()
    await expect(page.locator('.uv-fx-buttons [aria-pressed="true"]')).toHaveCount(0)
    await expect(depth).toHaveValue('35')
    await expect(page.locator('.uv-waveform-canvas[data-beat-view="true"]')).toHaveCount(2)
    await expect.poll(() => firstAudio.evaluate((audio) => (audio as HTMLAudioElement).currentTime)).toBeGreaterThan(before)
    await expect.poll(() => page.getByRole('region', { name: 'Deck B waveform' }).evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(viewport.height)
    const issues = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(issues.violations).toEqual([])
    await page.screenshot({ path: testInfo.outputPath(`feedback-effects-${viewport.width}.png`), fullPage: true })
    expect(errors).toEqual([])
  })
}

test('effect failure preserves playback and supports retry', async ({ page }) => {
  await page.addInitScript(() => {
    const original = AudioContext.prototype.createDelay
    let failOnce = true
    AudioContext.prototype.createDelay = function (...args) {
      if (failOnce) { failOnce = false; throw new Error('Test effect failure') }
      return original.apply(this, args)
    }
  })
  await page.goto('/classic')
  await page.getByRole('button', { name: 'Try demo now' }).click()
  await page.getByRole('button', { name: 'Echo effect' }).click()
  await expect(page.getByRole('alert')).toContainText('Effect could not start')
  await expect(page.locator('audio').first()).toHaveJSProperty('paused', false)
  await page.getByRole('button', { name: 'Echo effect' }).click()
  await expect(page.getByRole('button', { name: 'Echo effect' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('renders every effect through real Web Audio and verifies repeat timing', async ({ page }, testInfo) => {
  const manifest = JSON.parse(await readFile(new URL('../dist/.vite/manifest.json', import.meta.url), 'utf8'))
  const moduleUrl = `/${manifest['src/lib/djEffects.ts'].file}`
  await page.goto('/classic')
  const rendered = await page.evaluate(async (url) => {
    const { createDeckEffects } = await import(url)
    const results = []
    for (const effect of ['phaser', 'flanger', 'echo', 'delay', null]) {
      const context = new OfflineAudioContext(1, 48000 * 2, 48000)
      const source = context.createBufferSource()
      const buffer = context.createBuffer(1, 48000 * 2, 48000)
      buffer.getChannelData(0)[4800] = 1
      source.buffer = buffer
      const input = context.createGain()
      const output = context.createGain()
      source.connect(input)
      input.connect(output)
      output.connect(context.destination)
      const rack = createDeckEffects(context, input, output)
      rack.set(effect, 100, 120)
      source.start()
      const audio = await context.startRendering()
      const samples = audio.getChannelData(0)
      let peak = 0, difference = 0, delayedPeak = 0, delayedIndex = 0
      for (let index = 0; index < samples.length; index++) {
        const value = samples[index]
        if (!Number.isFinite(value)) throw new Error('Non-finite audio sample')
        peak = Math.max(peak, Math.abs(value))
        difference += (value - (index === 4800 ? 1 : 0)) ** 2
        if (index > 4800 + 4800 && Math.abs(value) > delayedPeak) { delayedPeak = Math.abs(value); delayedIndex = index }
      }
      rack.dispose()
      results.push({ effect, peak, difference, delayedPeak, repeatSeconds: (delayedIndex - 4800) / 48000 })
    }
    return results
  }, moduleUrl)
  for (const result of rendered) {
    expect(result.peak).toBeGreaterThan(.1)
    expect(result.peak).toBeLessThanOrEqual(1.001)
    if (result.effect) expect(result.difference).toBeGreaterThan(.001)
    else expect(result.difference).toBe(0)
    if (result.effect === 'echo' || result.effect === 'delay') {
      expect(result.delayedPeak).toBeGreaterThan(.1)
      expect(result.repeatSeconds).toBeCloseTo(result.effect === 'echo' ? .5 : .25, 2)
    }
  }
  await testInfo.attach('rendered-effect-evidence', { body: JSON.stringify(rendered, null, 2), contentType: 'application/json' })
})

for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  test(`one-click mix, accessible controls and track creation at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/classic')
    await expect(page.getByRole('button', { name: 'Try demo now' })).toBeInViewport()
    await page.screenshot({ path: testInfo.outputPath(`start-${viewport.width}.png`), fullPage: true })
    await page.getByRole('button', { name: 'Try demo now' }).click()
    await expect(page.getByRole('region', { name: 'Deck A waveform' })).toBeVisible()
    await expect.poll(() => page.locator('audio').first().evaluate((audio) => !(audio as HTMLAudioElement).paused)).toBe(true)
    await expect(page.locator('.camera-stage')).toHaveAttribute('data-camera-status', 'idle')
    await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeInViewport()
    const signal = page.getByRole('meter', { name: 'Deck A post-fader signal' })
    const volume = page.getByRole('slider', { name: 'Selected deck volume', exact: true })
    const meterValue = () => signal.evaluate((element) => (element as HTMLMeterElement).value)
    await expect.poll(meterValue).toBeGreaterThan(20)
    await volume.focus()
    await page.keyboard.press('Home')
    await expect(volume).toHaveValue('0')
    await expect.poll(meterValue).toBe(0)
    await page.keyboard.press('End')
    await expect.poll(meterValue).toBeGreaterThan(20)
    const menu = page.locator('summary[aria-label="More performance actions"]')
    await menu.click()
    const sensitivity = page.getByLabel('Air sensitivity')
    await expect(sensitivity).toBeInViewport()
    await expect(sensitivity).toHaveValue('balanced')
    await menu.focus()
    await page.keyboard.press('Tab')
    await expect(sensitivity).toBeFocused()
    await sensitivity.selectOption('responsive')
    await expect(sensitivity).toHaveValue('responsive')
    await page.screenshot({ path: testInfo.outputPath(`air-sensitivity-${viewport.width}.png`) })
    await menu.click()
    const blend = page.getByRole('slider', { name: 'Crossfader', exact: true })
    await blend.focus()
    await page.keyboard.press('End')
    await expect(blend).toHaveValue('100')
    await page.keyboard.press('Home')
    await expect(blend).toHaveValue('-100')
    await page.getByRole('button', { name: 'Toggle BPM Sync' }).click()
    await expect.poll(() => page.locator('audio').nth(1).evaluate((audio) => (audio as HTMLAudioElement).playbackRate)).toBeCloseTo(120 / 126, 10)
    await page.getByRole('button', { name: /Play Deck B/ }).click()
    await page.getByRole('button', { name: 'Align beats', exact: true }).click()
    await expect(page.getByText(/beat aligned once/)).toBeVisible()
    await expect.poll(() => page.getByRole('region', { name: 'Deck B waveform' })
      .evaluate((element) => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(viewport.height)
    await page.screenshot({ path: testInfo.outputPath(`performance-${viewport.width}.png`), fullPage: true })
    await page.getByRole('button', { name: 'Tracks + Create', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Build your set' })).toBeVisible()
    await page.getByRole('button', { name: 'Create with Suno', exact: true }).click()
    await expect(page.getByLabel('What should it sound like?')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Create in Suno' })).toHaveAttribute('href', 'https://suno.com/create')
    await page.getByLabel('Tempo', { exact: false }).fill('124')
    await page.getByText('Your DJ-ready brief').click()
    await expect(page.locator('.uv-brief-text')).toContainText('124 BPM')
    const studioAccessibility = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
      .analyze()
    expect(studioAccessibility.violations).toEqual([])
    await page.screenshot({ path: testInfo.outputPath(`studio-${viewport.width}.png`), fullPage: true })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Build your set' })).not.toBeVisible()
    await expect(page.getByRole('button', { name: 'Tracks + Create', exact: true })).toBeFocused()
    if (viewport.width === 1280) {
      await page.getByRole('button', { name: 'Start Demo Air Mix' }).click()
      await expect(page.locator('.uv-air-mix-rail')).toBeVisible()
      expect(await page.getByRole('region', { name: 'Deck B waveform' }).evaluate((element) => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(viewport.height)
      await expect(page.getByText('Air Mix complete · Deck B is live', { exact: true })).toBeVisible({ timeout: 15_000 })
      await expect(blend).toHaveValue('100')
      await expect.poll(() => page.locator('audio').first().evaluate((audio) => (audio as HTMLAudioElement).paused)).toBe(true)
      await expect.poll(() => page.locator('audio').nth(1).evaluate((audio) => (audio as HTMLAudioElement).paused)).toBe(false)
      // Starting a second transition exercises real AudioParam automation
      // replacement; manually cancelling must keep the source audible.
      await page.getByRole('button', { name: 'Start Demo Air Mix' }).click()
      await expect(page.locator('.uv-air-mix-rail')).toHaveClass(/phase-fading/, { timeout: 15_000 })
      await expect.poll(() => page.locator('.uv-air-mix b').innerText()
        .then((text) => Number.parseFloat(text))).toBeGreaterThan(10)
      await page.getByRole('button', { name: 'Cancel Demo Air Mix' }).click()
      await expect(blend).toHaveValue('100')
      await expect.poll(() => page.locator('audio').nth(1).evaluate((audio) => (audio as HTMLAudioElement).paused)).toBe(false)
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(errors).toEqual([])
  })
}

for (const width of [1280, 390]) {
  test(`local import recovers transitions without stopping the live deck at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1280 ? 720 : 844 })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/classic')
    await page.getByRole('button', { name: 'Try demo now' }).click()
    await expect(page.getByRole('region', { name: 'Deck A waveform' })).toBeVisible()
    await page.getByRole('button', { name: 'Tracks + Create', exact: true }).click()
    const originalAudio = await readFile(new URL('../public/demo/neon-pulse.mp3', import.meta.url))
    await page.locator('input[type="file"][multiple]').setInputFiles([
      { name: 'Next local track.mp3', mimeType: 'audio/mpeg', buffer: originalAudio },
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Not audio') },
    ])
    await expect(page.locator('.uv-local-crate li')).toHaveCount(1)
    await expect(page.locator('.uv-local-crate-notice')).toContainText('1 unsupported or oversized file skipped')
    await page.getByRole('button', { name: 'Load Next local track into Deck B', exact: true }).click()
    await expect(page.locator('.uv-track-slot.deck-b strong')).toHaveText('Next local track')
    await expect(page.locator('.uv-track-slot.deck-b small').filter({ hasText: '120.0 BPM' })).toBeVisible()
    const tapTempo = page.getByRole('button', { name: 'Tap BPM for Deck B', exact: true })
    await tapTempo.click()
    await page.waitForTimeout(500)
    await tapTempo.click()
    await page.waitForTimeout(500)
    await tapTempo.click()
    await expect(page.locator('.uv-track-slot.deck-b output')).toContainText('BPM tapped')
    await expect(page.getByRole('button', { name: 'Back to mix', exact: true })).toBeInViewport()
    const libraryIssues = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(libraryIssues.violations).toEqual([])
    await page.screenshot({ path: testInfo.outputPath(`import-library-${width}.png`), fullPage: true })
    await page.getByRole('button', { name: 'Back to mix', exact: true }).click()
    const source = page.locator('audio').first()
    const target = page.locator('audio').nth(1)
    await expect.poll(() => target.evaluate((audio) => (audio as HTMLAudioElement).duration)).toBeGreaterThan(0)
    const cue = page.getByRole('slider', { name: 'Seek Deck B', exact: true })
    await cue.focus()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    const parkedTime = await target.evaluate((audio) => (audio as HTMLAudioElement).currentTime)
    expect(parkedTime).toBeGreaterThan(0)
    const enable = page.getByRole('button', { name: 'Enable transitions', exact: true })
    await expect(enable).toBeInViewport()
    await page.screenshot({ path: testInfo.outputPath(`import-enable-${width}.png`), fullPage: true })
    const issues = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(issues.violations).toEqual([])
    const sourceTime = await source.evaluate((audio) => (audio as HTMLAudioElement).currentTime)
    await enable.click()
    await expect(page.getByRole('button', { name: 'Start Assisted Fade', exact: true })).toBeVisible()
    expect(await target.evaluate((audio) => (audio as HTMLAudioElement).currentTime)).toBeCloseTo(parkedTime, 3)
    expect(await target.evaluate((audio) => (audio as HTMLAudioElement).paused)).toBe(true)
    expect(await source.evaluate((audio) => (audio as HTMLAudioElement).paused)).toBe(false)
    await expect.poll(() => source.evaluate((audio) => (audio as HTMLAudioElement).currentTime)).toBeGreaterThan(sourceTime)
    await expect(page.getByRole('slider', { name: 'Crossfader', exact: true })).toHaveValue('-100')
    await page.getByRole('button', { name: 'Start Assisted Fade', exact: true }).click()
    await expect(page.getByText('Air Mix complete · Deck B is live', { exact: true })).toBeVisible({ timeout: 15_000 })
    await expect.poll(() => target.evaluate((audio) => (audio as HTMLAudioElement).paused)).toBe(false)
    expect(errors).toEqual([])
  })
}

test('measures playing waveform redraws with normal and reduced motion', async ({ page }, testInfo) => {
  const measurements = []
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion })
    await page.goto('/classic')
    await page.getByRole('button', { name: 'Try demo now' }).click()
    await expect(page.getByRole('region', { name: 'Deck A waveform' })).toBeVisible()
    await page.getByRole('button', { name: /Play Deck B/ }).click()
    const measurement = await page.evaluate(async () => {
      const canvases = [...document.querySelectorAll('.uv-waveform canvas')]
      const paints = canvases.map(() => 0)
      const frameIntervals: number[] = []
      const longTasks: number[] = []
      const clearRect = CanvasRenderingContext2D.prototype.clearRect
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        const index = canvases.indexOf(this.canvas)
        if (index !== -1) paints[index] += 1
        return clearRect.apply(this, args)
      }
      const observer = new PerformanceObserver((list) => {
        longTasks.push(...list.getEntries().map((entry) => entry.duration))
      })
      observer.observe({ type: 'longtask' })
      const started = performance.now()
      let previous = started
      let frame = 0
      const sample = (now: number) => {
        frameIntervals.push(now - previous)
        previous = now
        frame = requestAnimationFrame(sample)
      }
      frame = requestAnimationFrame(sample)
      try {
        await new Promise((resolve) => setTimeout(resolve, 30_000))
        const elapsedMs = performance.now() - started
        const ordered = frameIntervals.slice().sort((a, b) => a - b)
        return {
          elapsedMs,
          waveformPaints: paints,
          waveformPaintsPerSecond: paints.map((count) => count / elapsedMs * 1000),
          animationFrames: frameIntervals.length,
          frameP95Ms: ordered[Math.floor(ordered.length * 0.95)] ?? null,
          frameP99Ms: ordered[Math.floor(ordered.length * 0.99)] ?? null,
          longestFrameMs: Math.max(0, ...frameIntervals),
          longTaskCount: longTasks.length,
          longestTaskMs: Math.max(0, ...longTasks),
        }
      } finally {
        cancelAnimationFrame(frame)
        observer.disconnect()
        CanvasRenderingContext2D.prototype.clearRect = clearRect
      }
    })
    measurements.push({ reducedMotion, ...measurement })
    expect(measurement.waveformPaints).toHaveLength(2)
    for (const rate of measurement.waveformPaintsPerSecond) {
      expect(rate).toBeGreaterThan(0)
      // Allow one extra paint per second for metadata or size changes. Frame
      // timing is reported, not used as a device-independent smoothness claim.
      expect(rate).toBeLessThanOrEqual(reducedMotion === 'reduce' ? 11 : 31)
    }
  }
  await writeFile(testInfo.outputPath('rendering-measurements.json'), JSON.stringify({
    scenario: 'Production Chromium, camera off, two playing bundled decks; 30 seconds per motion preference',
    measurements,
  }, null, 2))
})
