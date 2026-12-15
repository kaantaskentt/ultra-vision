import { expect, test } from '@playwright/test'

test('synthetic open palm reaches the simplified controls without a pickup jump', async ({ page }) => {
  test.setTimeout(360_000)
  await page.goto('/classic')
  await page.getByRole('button', { name: 'Try demo now' }).click()
  await expect(page.getByRole('region', { name: 'Deck A waveform' })).toBeVisible()
  await page.getByRole('button', { name: 'Start camera' }).click()
  await expect(page.getByText('Live on device', { exact: true })).toBeVisible({ timeout: 180_000 })
  // The fixture shows a palm facing the camera with its thumb on raw image right.
  await expect(page.locator('.uv-live-readout strong')).toContainText('RIGHT DETECTED')

  const volume = page.getByRole('button', { name: /^Volume\./ })
  const filter = page.getByRole('button', { name: /^Filter\./ })
  await expect(volume).toHaveAttribute('aria-pressed', 'true')
  await expect(volume).toHaveAccessibleName('Volume. 82%')

  await filter.click()
  await expect(filter).toHaveAttribute('aria-pressed', 'false')
  await filter.click()
  await expect(filter).toHaveAttribute('aria-pressed', 'true')
  await expect(filter).toHaveAccessibleName('Filter. Neutral')

  // The already-open hand must not pull the filter away from neutral. The user
  // must release and re-clutch before the continuous gesture can take over.
  await page.waitForTimeout(1_500)
  await expect(filter).toHaveAccessibleName('Filter. Neutral')

  await page.getByLabel('More performance actions').click()
  await page.getByRole('button', { name: 'Stop camera' }).click()
  await expect(page.locator('.camera-stage')).toHaveAttribute('data-camera-status', 'idle')
  await expect(filter).toHaveAccessibleName('Filter. Neutral')
  await expect(page.getByRole('button', { name: /Cue Deck A/ })).toBeEnabled()
  await expect(page.getByRole('button', { name: /Play Deck A/ })).toBeEnabled()
})
