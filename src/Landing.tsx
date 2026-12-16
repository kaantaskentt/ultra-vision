import { useState } from 'react'
import { ArrowUpRight, Minus, Plus } from 'lucide-react'
import './landing.css'

const features = [
  {
    name: 'Two decks', image: 'terrace', alt: 'Dual waveform displays and a sunset crowd behind the mixer',
    copy: 'Match tempos, set hot cues and mix your own tracks. Switch to the terrace and the crowd dances to your set.',
  },
  {
    name: 'Hand controls', image: 'hands', alt: 'A simulated open palm tracked in the live camera preview',
    copy: 'Raise your left palm for volume. Tilt your right hand to filter. Point and pinch for reverb, or play entirely by touch.',
  },
  {
    name: 'Record a set', image: 'record', alt: 'Casa recording menu with video and audio options',
    copy: 'Capture up to three minutes of audio or video. Preview your take, keep it in the tab or download it.',
  },
]
const studio = '/studio?layout=duo&enter=1'

export default function Landing() {
  const [selected, select] = useState<number | null>(0)
  const [photo, show] = useState(0)
  return <div className="landing" id="home">
    <header>
      <a className="uv-brand" href="#home"><img src="/casa/sun.svg" alt="" width="48" height="34" />Ultra Vision</a>
      <nav aria-label="Main"><a href="#features">Features</a><a href="/studio?lab=1">Vision Lab <ArrowUpRight /></a></nav>
    </header>
    <main>
      <section className="uv-hero" aria-labelledby="product">
        <div>
          <h1 id="product">Casa<span>.</span></h1>
          <h2>A DJ studio you play with your hands.</h2>
          <p>Mix two tracks, shape effects and record your set, right in the browser.</p>
          <a className="uv-enter" href={studio}>Enter studio <ArrowUpRight /></a>
        </div>
        <a href={studio} className="uv-room" tabIndex={-1} aria-label="Open Casa">
          <img alt="Sunlit oak DJ booth in Casa, with two decks between the speakers" src="/casa/hero.webp" fetchPriority="high" />
        </a>
      </section>
      <section id="features" aria-label="Features">
        <div className="uv-shots">
          {features.map(({image,alt},i) => <img key={image} alt={alt} aria-hidden={photo!==i}
            src={'/casa/'+image+'.webp'} loading="lazy" width="1280" height="720" />)}
        </div>
        <div>{features.map(({name,copy},i) => {
          const active = selected === i
          return <div className="uv-item" key={name}>
            <h2><button aria-expanded={active} aria-controls={'feature-'+i} onClick={() => {
              select(active ? null : i)
              show(i)
            }}>
              <span aria-hidden="true">0{i+1}</span>{name}{active ? <Minus /> : <Plus />}
            </button></h2>
            <p hidden={!active} id={'feature-'+i}>{copy}</p>
          </div>
        })}</div>
      </section>
    </main>
    <footer><a href="#home">Ultra Vision</a><span>Camera and audio processing stay on your device.</span>
      <a href={studio}>Enter studio <ArrowUpRight /></a>
    </footer>
  </div>
}
