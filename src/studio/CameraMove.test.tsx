/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { CameraMove } from './CameraMove'
import Landing from '../Landing'

afterEach(() => vi.unstubAllGlobals())

it('moves from the actual grab offset, ignores secondary input and redocks', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const el = document.createElement('div')
  const root = createRoot(el)
  act(() => root.render(<CameraMove />))
  const grip = el.querySelector('button')!
  const capture = vi.fn()
  grip.setPointerCapture = capture
  grip.hasPointerCapture = () => true
  el.getBoundingClientRect = () => new DOMRect(300, 100, 200, 120)
  const pointer = (type: string, x: number, primary = true) => {
    grip.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 2, clientX: x, clientY: 120, isPrimary: primary }))
  }
  pointer('pointerdown', 380, false)
  pointer('pointermove', 400)
  expect(el.dataset.floating).toBeUndefined()
  pointer('pointerdown', 380)
  expect(capture).toHaveBeenCalledWith(2)
  pointer('pointermove', 280)
  expect(el.style.getPropertyValue('--move-x')).toBe('300px')
  expect(el.style.getPropertyValue('--move-y')).toBe('160px')
  pointer('lostpointercapture', 280)
  pointer('pointermove', 90)
  expect(el.style.getPropertyValue('--move-x')).toBe('300px')
  const press = (key: string) => grip.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, shiftKey: true }))
  press('ArrowUp')
  expect(el.style.getPropertyValue('--move-y')).toBe('120px')
  press('Home')
  expect(el.dataset.floating).toBeUndefined()
  press('ArrowLeft')
  el.querySelector<HTMLButtonElement>('.cs-dock')!.click()
  expect(el.style.getPropertyValue('--move-x')).toBe('')
  press('ArrowDown')
  grip.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  expect(el.dataset.floating).toBeUndefined()
  act(() => root.unmount())
})

it('pairs each feature with its own screenshot without starting the studio', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const el = document.createElement('div')
  const root = createRoot(el)
  act(() => root.render(<Landing />))
  const item = el.querySelectorAll('button')[1]
  act(() => item.click())
  expect(item.getAttribute('aria-expanded')).toBe('true')
  expect(el.querySelector('.uv-shots img[aria-hidden=false]')?.getAttribute('src')).toBe('/casa/hands.webp')
  act(() => item.click())
  expect(el.querySelector('button[aria-expanded=true]')).toBeNull()
  expect(el.querySelector('video')).toBeNull()
  act(() => root.unmount())
})
