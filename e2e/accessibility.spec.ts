import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const WCAG_A_AA_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
]

type DemoPerformanceWindow = Window & {
  __ultraVisionDemoLongTasks?: number[]
  __ultraVisionDemoObserver?: PerformanceObserver
}

async function expectNoWcagViolations(page: Page, state: string) {
  const results = await new AxeBuilder({ page })
    .withTags(WCAG_A_AA_TAGS)
    .analyze()

  const summary = results.violations
    .map((violation) => {
      const targets = violation.nodes
        .map((node) => node.target.join(' '))
        .join(', ')
      return `${violation.id} (${violation.impact ?? 'impact unknown'}): ${targets}`
    })
    .join('\n')

  expect(
    results.violations,
    `${state} has WCAG A/AA violations${summary ? `:\n${summary}` : ''}`,
  ).toEqual([])
}

async function loadGeneratedDemo(page: Page) {
  await page.getByRole('button', { name: 'Try demo now' }).click()
  await expect(page.getByRole('region', { name: 'Deck A waveform' })).toBeVisible()
}

test('camera-off DJ Room meets WCAG A/AA and exposes its keyboard path', async ({ page }) => {
  await page.goto('/classic')
  await expect(page.getByRole('heading', { name: 'Your browser. Your DJ booth.' })).toBeVisible()
  await expectNoWcagViolations(page, 'Camera-off DJ Room')

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Ultra Vision home' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Vision' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'DJ Room' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Camera', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Try demo now' })).toBeFocused()
})

test('loaded-demo DJ Room stays responsive and meets WCAG A/AA', async ({ page }) => {
  await page.goto('/classic')
  await page.getByRole('button', { name: 'Use your own tracks' }).click()
  const supportsLongTasks = await page.evaluate(() => {
    if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) return false
    const performanceWindow = window as DemoPerformanceWindow
    performanceWindow.__ultraVisionDemoLongTasks = []
    performanceWindow.__ultraVisionDemoObserver = new PerformanceObserver((list) => {
      performanceWindow.__ultraVisionDemoLongTasks?.push(
        ...list.getEntries().map((entry) => entry.duration),
      )
    })
    performanceWindow.__ultraVisionDemoObserver.observe({ type: 'longtask' })
    return true
  })
  expect(supportsLongTasks).toBe(true)

  // Measure fetching/preparing the demo separately from the browser's first
  // AudioContext activation. The one-click path is covered in performance-polish.
  await page.getByRole('button', { name: 'Try demo tracks' }).click()
  await expect(page.getByRole('button', { name: 'Start performance' })).toBeEnabled()
  const longTasks = await page.evaluate(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    const performanceWindow = window as DemoPerformanceWindow
    performanceWindow.__ultraVisionDemoObserver?.disconnect()
    return performanceWindow.__ultraVisionDemoLongTasks ?? []
  })
  expect(longTasks, `Demo loading created long tasks: ${longTasks.join(', ')} ms`).toEqual([])
  await page.getByRole('button', { name: 'Start performance' }).click()
  await expectNoWcagViolations(page, 'Loaded-demo DJ Room')

  const cueA = page.getByRole('button', { name: /Cue Deck A/ })
  await cueA.focus()
  await expect(cueA).toBeFocused()
  await expect(page.locator('.uv-performance-target')).toHaveCount(6)
  await expect(page.getByRole('button', { name: 'Toggle BPM Sync' })).toHaveCount(1)
})

test('camera-off Vision workspace meets WCAG A/AA', async ({ page }) => {
  await page.goto('/classic')
  await page.getByRole('button', { name: 'Vision' }).click()
  await expect(page.getByRole('heading', {
    name: 'See what the camera understands.',
  })).toBeVisible()
  await expectNoWcagViolations(page, 'Camera-off Vision workspace')
})

test('390px Vision permission error keeps its recovery visible', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    const auditWindow = window as Window & { __ultraVisionCameraAttempts?: number }
    auditWindow.__ultraVisionCameraAttempts = 0
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: () => {
        auditWindow.__ultraVisionCameraAttempts =
          (auditWindow.__ultraVisionCameraAttempts ?? 0) + 1
        return Promise.reject(new DOMException('Denied by test', 'NotAllowedError'))
      },
    })
  })
  await page.goto('/classic')
  await loadGeneratedDemo(page)
  await page.getByRole('button', { name: 'Vision' }).click()
  await page.getByRole('button', { name: 'Start camera' }).click()

  const recoveryMessage = page.getByText(
    'Camera permission was blocked. Allow access in your browser, then try again.',
    { exact: true },
  ).first()
  await expect(page.locator('.camera-stage')).toHaveAttribute('data-camera-status', 'error')
  await expect(recoveryMessage).toBeVisible()
  const retry = page.getByRole('button', { name: 'Retry camera' })
  await expect(retry).toBeVisible()
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { __ultraVisionCameraAttempts?: number })
      .__ultraVisionCameraAttempts ?? 0,
  )).toBe(1)

  await retry.click()
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { __ultraVisionCameraAttempts?: number })
      .__ultraVisionCameraAttempts ?? 0,
  )).toBe(2)
  await expect(page.locator('.camera-stage')).toHaveAttribute('data-camera-status', 'error')
  await expect(recoveryMessage).toBeVisible()
  await expectNoWcagViolations(page, '390px Vision permission error')
  await page.getByRole('button', { name: 'DJ Room' }).click()
  const djRecoveryMessage = page.locator('.uv-camera-shell .camera-empty p')
  await expect(djRecoveryMessage).toHaveText(
    'Camera permission was blocked. Allow access in your browser, then try again.',
  )
  await expect(djRecoveryMessage).toBeVisible()
  const djRetry = page.getByRole('button', { name: 'Retry camera', exact: true })
  await expect(djRetry).toBeInViewport()
  await djRetry.click()
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { __ultraVisionCameraAttempts?: number })
      .__ultraVisionCameraAttempts ?? 0,
  )).toBe(3)
  await expect(djRecoveryMessage).toBeVisible()
  const djRecoveryFit = await djRecoveryMessage.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      horizontalFit: element.scrollWidth <= element.clientWidth,
      verticalFit: element.scrollHeight <= element.clientHeight,
      whiteSpace: style.whiteSpace,
      overflow: style.overflow,
      overflowWrap: style.overflowWrap,
    }
  })
  expect(djRecoveryFit, JSON.stringify(djRecoveryFit)).toMatchObject({
    horizontalFit: true,
    verticalFit: true,
  })
  await expectNoWcagViolations(page, '390px DJ Room permission error')
  await page.screenshot({ path: testInfo.outputPath('camera-retry-390.png'), fullPage: true })
})

test('demo camera cancellation keeps the music playing and its action reachable at 390px', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: () => new Promise<MediaStream>(() => {}),
    })
  })
  await page.goto('/classic')
  await loadGeneratedDemo(page)
  await page.getByRole('button', { name: 'Start camera', exact: true }).click()
  const progress = page.locator('.camera-loading')
  await expect(progress).toContainText('Hand tracking ready · requesting camera permission…')
  // The status must occupy the gap between the cancel action and transport
  // controls, rather than merely existing underneath either overlay.
  const progressBounds = await progress.boundingBox()
  const controlBounds = await page.locator('.uv-target-rail.rail-a').boundingBox()
  expect(progressBounds!.y + progressBounds!.height).toBeLessThan(controlBounds!.y)
  const cancel = page.getByRole('button', { name: 'Cancel camera', exact: true })
  await expect(cancel).toBeInViewport()
  const cancelBounds = await cancel.boundingBox()
  expect(cancelBounds!.y + cancelBounds!.height).toBeLessThan(progressBounds!.y)
  await expectNoWcagViolations(page, '390px DJ Room waiting for permission')
  await page.screenshot({ path: testInfo.outputPath('camera-cancel-390.png'), fullPage: true })
  await cancel.click()
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeInViewport()
  await expect(page.locator('.camera-stage')).toHaveAttribute('data-camera-status', 'idle')
  await expect.poll(() => page.locator('audio').first().evaluate((audio) => (audio as HTMLAudioElement).paused)).toBe(false)
})

test('390px loaded-demo DJ Room meets WCAG A/AA', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/classic')
  await loadGeneratedDemo(page)
  await expectNoWcagViolations(page, '390px loaded-demo DJ Room')
})

test('Casa entrance, controls and recording options meet WCAG A/AA checks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/studio')
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('button', { name: 'Enter studio' })).toBeVisible()
  await expectNoWcagViolations(page, 'Casa entrance')
  await press('Vision Lab')
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible()
  await expectNoWcagViolations(page, 'Vision Lab')
  await press('Rooms')
  await press('Enter studio')
  await press('Play demo')
  await expectNoWcagViolations(page, 'Casa desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await expectNoWcagViolations(page, 'Casa phone')
  await press('Mix tools')
  await expectNoWcagViolations(page, 'Casa tools')
  await press('Close mix tools')
  await press('Record mix')
  await expectNoWcagViolations(page, 'Casa recorder')
})

test('Casa landing opens the studio once and keeps the camera off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 720 })
    await expectNoWcagViolations(page, 'Casa landing')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (width === 390) expect((await page.locator('.uv-shots').boundingBox())!.width).toBeGreaterThan(330)
  }
  await page.getByRole('button', { name: 'Hand controls' }).click()
  await expect(page.getByText(/Raise your left palm/)).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Enter studio' }).click()
  await expect(page.locator('.casa')).toHaveAttribute('data-phase', 'mixing')
  await expect(page.locator('.cs-mirror video')).toHaveJSProperty('srcObject', null)
  await page.getByRole('button', { name: 'Rooms', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Enter studio' })).toBeVisible()
})
