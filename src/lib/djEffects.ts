import { isRepeat, repeatBeats, snapRate, sweepHz } from './fxDial'

export type DjEffect = 'phaser' | 'flanger' | 'echo' | 'delay' | 'reverb'

/** Default to a quarter-note echo and an eighth-note delay. */
export function effectTiming(bpm: number | null, rate = 50) {
  const tempo = bpm && Number.isFinite(bpm) && bpm >= 40 && bpm <= 300 ? bpm : 120
  return { echo: 60 / tempo * repeatBeats('echo', rate).beats, delay: 60 / tempo * repeatBeats('delay', rate).beats }
}

export function effectMix(amount: number) {
  const wet = Math.max(0, Math.min(0.5, (Number.isFinite(amount) ? amount : 0) / 200))
  return { dry: 1 - wet, wet }
}

/** Lazily inserted per deck. Only the selected effect runs an oscillator/loop.
 * Delay feedback follows https://webaudio.github.io/web-audio-api/#DelayNode.
 * Changes ramp over ~50 ms; retired branches are silenced before disposal.
 */
export function createDeckEffects(context: AudioContext, input: AudioNode, output: AudioNode) {
  const dry = context.createGain()
  dry.gain.value = 1
  input.connect(dry)
  dry.connect(output)
  input.disconnect(output)
  let active: ReturnType<typeof createBranch> | null = null
  // Share one synthetic stereo room across repeated taps on this deck.
  let room: AudioBuffer | undefined
  let disposed = false
  const retired = new Map<ReturnType<typeof createBranch>, ReturnType<typeof setTimeout>>()
  const ramp = (param: AudioParam, value: number) => param.setTargetAtTime(value, context.currentTime, 0.018)

  function createBranch(effect: DjEffect, bpm: number | null, rate: number) {
    const send = context.createGain()
    const wet = context.createGain()
    wet.gain.value = 0
    const nodes: AudioNode[] = [send, wet]
    const oscillators: OscillatorNode[] = []
    let delay: DelayNode | null = null
    const cleanup = () => {
      for (const oscillator of oscillators) { oscillator.stop(); oscillator.disconnect() }
      for (const node of nodes) node.disconnect()
    }
    try {
      if (effect === 'reverb') {
        const convolver = context.createConvolver()
        nodes.push(convolver)
        if (!room) {
          const length = Math.floor(context.sampleRate * 1.6)
          const impulse = context.createBuffer(2, length, context.sampleRate)
          const preDelay = Math.round(context.sampleRate * 0.018)
          for (let channel = 0; channel < 2; channel++) {
            const data = impulse.getChannelData(channel)
            let previous = 0
            for (let i = preDelay; i < length; i++) {
              previous = 0.62 * previous + 0.38 * (Math.random() * 2 - 1)
              data[i] = previous * (1 - i / length) ** 3
            }
          }
          room = impulse
        }
        convolver.buffer = room
        send.connect(convolver)
        convolver.connect(wet)
      } else if (effect === 'phaser') {
        const lfo = context.createOscillator()
        lfo.frequency.value = sweepHz(effect, rate)
        lfo.start()
        oscillators.push(lfo)
        let last: AudioNode = send
        for (const frequency of [350, 700, 1400, 2800]) {
          const filter = context.createBiquadFilter()
          filter.type = 'allpass'
          filter.frequency.value = frequency
          filter.Q.value = 0.65
          const depth = context.createGain()
          depth.gain.value = frequency * 0.65
          lfo.connect(depth)
          depth.connect(filter.frequency)
          last.connect(filter)
          last = filter
          nodes.push(filter, depth)
        }
        last.connect(wet)
      } else {
        delay = context.createDelay(effect === 'echo' ? 3 : 2)
        const feedback = context.createGain()
        feedback.gain.value = effect === 'flanger' ? 0.25 : effect === 'echo' ? 0.38 : 0.26
        delay.delayTime.value = effect === 'flanger' ? 0.006 : effectTiming(bpm, rate)[effect]
        send.connect(delay)
        delay.connect(wet)
        // All feedback loops contain a DelayNode and stay well below unity gain.
        const tone = context.createBiquadFilter()
        tone.type = 'lowpass'
        tone.frequency.value = effect === 'echo' ? 3200 : 16000
        delay.connect(tone)
        tone.connect(feedback)
        feedback.connect(delay)
        nodes.push(delay, feedback, tone)
        if (effect === 'flanger') {
          const lfo = context.createOscillator()
          const depth = context.createGain()
          lfo.frequency.value = sweepHz(effect, rate)
          depth.gain.value = 0.003
          lfo.connect(depth)
          depth.connect(delay.delayTime)
          lfo.start()
          oscillators.push(lfo)
          nodes.push(depth)
        }
      }
      input.connect(send)
      wet.connect(output)
    } catch (error) {
      cleanup()
      throw error
    }

    return {
      effect, send, wet, rate,
      update(bpm: number | null, nextRate: number) {
        if (effect === 'flanger' || effect === 'phaser') ramp(oscillators[0].frequency, sweepHz(effect, nextRate))
        if (delay && (effect === 'echo' || effect === 'delay')) ramp(delay.delayTime, effectTiming(bpm, rate)[effect])
      },
      dispose() {
        input.disconnect(send)
        cleanup()
      },
    }
  }

  return {
    set(effect: DjEffect | null, amount: number, bpm: number | null, dial = 50) {
      if (disposed) return
      const rate = effect ? snapRate(effect, dial) : 50
      // Crossfade between taps on a beat change. Sliding a running delay's
      // read head over a whole beat produces an unwanted pitch bend.
      if (active?.effect !== effect || (isRepeat(effect) && active.rate !== rate)) {
        // Construct first: if a browser rejects a node the current audio stays intact.
        const next = effect ? createBranch(effect, bpm, rate) : null
        if (active) {
          const old = active
          ramp(old.wet.gain, 0)
          ramp(old.send.gain, 0)
          retired.set(old, setTimeout(() => { old.dispose(); retired.delete(old) }, 180))
        }
        active = next
      }
      const mix = effectMix(active ? amount : 0)
      ramp(dry.gain, mix.dry)
      if (active) { ramp(active.wet.gain, mix.wet); active.update(bpm, rate) }
    },
    dispose() {
      if (disposed) return
      disposed = true
      active?.dispose()
      for (const [branch, timer] of retired) { clearTimeout(timer); branch.dispose() }
      retired.clear()
      input.disconnect(dry)
      dry.disconnect()
    },
  }
}
