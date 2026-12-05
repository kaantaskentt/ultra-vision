/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import MusicStudio from './MusicStudio'

let root: Root
let container: HTMLDivElement
const importTrack = vi.fn()
const writeText = vi.fn()
beforeEach(async () => {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  importTrack.mockReset()
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  container = document.createElement('div')
  root = createRoot(container)
  await act(async () => root.render(<MusicStudio onImport={importTrack} />))
})
afterEach(async () => { await act(async () => root.unmount()) })

it('copies a usable music brief and routes import without claiming a connected generator', async () => {
  const buttons = container.querySelectorAll('button')
  await act(async () => buttons[0].click())
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Deep house instrumental, 120 BPM'))
  expect(container.querySelector('output')?.textContent).toContain('Copied')
  expect(container.querySelector('a')?.href).toBe('https://suno.com/create')
  await act(async () => buttons[1].click())
  expect(importTrack).toHaveBeenCalledOnce()
})

it('reveals the selectable brief when clipboard permission fails', async () => {
  writeText.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
  await act(async () => container.querySelector('button')!.click())
  expect(container.querySelector('details')?.open).toBe(true)
  expect(container.querySelector('output')?.textContent).toContain('copy it manually')
})
