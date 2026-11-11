import React from 'react'
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion'
import { Background, Captions, EndCard, Rings, Soundtrack, Tick, during, pop, progress, ramp } from './common'
import { C, SANS, SERIF } from './theme'
import { buildTimeline } from './timeline'

// Prices and allowances as published in src/lib/pricing.ts and src/lib/chatrestore/caps.ts.
// Only features the code actually enforces per plan are shown here.
const PLANS = [
  {
    scene: 'basic',
    tag: 'Start here',
    name: 'Basic',
    price: 'Free',
    cadence: '',
    features: ['The Village community', 'Daily check-ins', '12 ChatRestore messages every 3 hours'],
  },
  {
    scene: 'stander',
    tag: 'Most chosen',
    name: 'Covenant Stander',
    price: '$19.99',
    cadence: '/month',
    features: ['Everything in Basic', 'The full Learning Path', '80 ChatRestore messages every 3 hours'],
  },
  {
    scene: 'miracle',
    tag: 'Deepest care',
    name: 'Miracle Mirror',
    price: '$49.99',
    cadence: '/month',
    features: ['Everything in Covenant Stander', 'Unlimited ChatRestore (fair use)', 'Prayer circles'],
  },
]

export function PlansVideo() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const tl = React.useMemo(() => buildTimeline('plans'), [])
  const s = tl.byId

  /* --- hook: the price of one session flips to the price of a day ------- */
  const hookP = progress(frame, s.hook)
  const flip = pop(frame, s.hook.from + Math.round(s.hook.voiceFrames * 0.52), fps, 13)
  const hookVis = during(frame, s.hook, 6, 8)

  /* --- carousel --------------------------------------------------------- */
  // A continuous "which card is in front" value, sprung from scene to scene.
  const active =
    pop(frame, s.stander.from, fps, 16) + pop(frame, s.miracle.from, fps, 16)
  const carouselIn = pop(frame, s.basic.from, fps, 18)
  const carouselOut = ramp(frame, s.crisis.from - 4, 12)

  const crisisVis = during(frame, s.crisis, 10, 8)
  const shield = pop(frame, s.crisis.from + 2, fps, 10)

  return (
    <AbsoluteFill>
      <Background />
      <Rings y={0.27} scale={0.95} opacity={ramp(frame, s.cta.from, 15) * 0.75} />

      {/* ============================ HOOK ============================ */}
      {hookVis > 0.01 && (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', perspective: 1400, opacity: hookVis }}>
          <div style={{ position: 'relative', width: 960, height: 760, transformStyle: 'preserve-3d', transform: `rotateX(${flip * 180}deg)`, marginTop: -260 }}>
            {/* front: the cost of one session */}
            <div style={{ position: 'absolute', inset: 0, backfaceVisibility: 'hidden', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 40, letterSpacing: 6, color: C.roseSoft, textTransform: 'uppercase' }}>One counselling session</div>
              <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 360, lineHeight: 1, color: C.mist, textShadow: '0 6px 0 #6b3a55, 0 12px 0 #532a42, 0 40px 90px rgba(0,0,0,0.6)', transform: `scale(${0.8 + pop(frame, 0, fps, 10) * 0.2})` }}>
                $100<span style={{ color: C.rose }}>+</span>
              </div>
            </div>
            {/* back: the cost of a day on Stander */}
            <div style={{ position: 'absolute', inset: 0, backfaceVisibility: 'hidden', transform: 'rotateX(180deg)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 40, letterSpacing: 6, color: C.roseSoft, textTransform: 'uppercase' }}>Standing for your marriage</div>
              <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 330, lineHeight: 1, color: C.rose, textShadow: '0 6px 0 #a8437a, 0 12px 0 #8a3364, 0 40px 90px rgba(0,0,0,0.6)' }}>
                67¢
              </div>
              <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 96, color: C.mist, marginTop: 10 }}>a day</div>
            </div>
          </div>
          <div style={{ position: 'absolute', top: 1180, fontFamily: SANS, fontWeight: 600, fontSize: 30, color: 'rgba(255,255,255,0.6)', opacity: hookP > 0.55 ? 1 : 0 }}>
            Covenant Stander, $19.99 a month
          </div>
        </AbsoluteFill>
      )}

      {/* ========================== CAROUSEL ========================== */}
      {frame >= s.basic.from - 2 && carouselOut < 0.99 && (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', perspective: 1900, opacity: 1 - carouselOut }}>
          <div style={{ position: 'relative', width: 760, height: 1040, marginTop: -330, transformStyle: 'preserve-3d', transform: `translateY(${(1 - carouselIn) * 1400}px) rotateX(4deg)` }}>
            {PLANS.map((plan, i) => {
              const d = i - active // signed distance from the front slot
              const front = Math.max(0, 1 - Math.abs(d))
              const highlight = plan.scene === 'stander'
              const sc = tl.byId[plan.scene]
              const fp = progress(frame, sc)
              return (
                <div
                  key={plan.name}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    boxSizing: 'border-box',
                    borderRadius: 56,
                    padding: '56px 54px',
                    background: highlight ? `linear-gradient(165deg, ${C.plumBrand}, #3a0a22)` : `linear-gradient(165deg, #ffffff, ${C.mist})`,
                    border: `4px solid ${highlight ? C.rose : 'rgba(255,255,255,0.9)'}`,
                    color: highlight ? C.mist : C.ink,
                    fontFamily: SANS,
                    boxShadow: `0 50px 110px rgba(0,0,0,0.55)${front > 0.6 ? `, 0 0 120px ${C.rose}77` : ''}`,
                    opacity: interpolate(Math.abs(d), [0, 1, 2], [1, 0.5, 0], { extrapolateRight: 'clamp' }),
                    transform: `translateX(${d * 560}px) translateZ(${-Math.abs(d) * 520}px) rotateY(${d * -48 + Math.sin(frame / 40) * 5 * front}deg)`,
                    zIndex: Math.round(10 - Math.abs(d) * 5),
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: 30, letterSpacing: 5, textTransform: 'uppercase', color: highlight ? C.roseSoft : '#3f7d10' }}>{plan.tag}</div>
                  <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 78, lineHeight: 1.05, marginTop: 14, color: highlight ? '#fff' : C.plumBrand }}>{plan.name}</div>
                  <div style={{ marginTop: 26, display: 'flex', alignItems: 'baseline', gap: 10 }}>
                    <span style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 150, lineHeight: 1, color: highlight ? C.roseSoft : C.plumBrand }}>{plan.price}</span>
                    <span style={{ fontWeight: 600, fontSize: 38, opacity: 0.7 }}>{plan.cadence}</span>
                  </div>
                  <div style={{ marginTop: 40 }}>
                    {plan.features.map((feat, j) => {
                      // Each feature lands as the voice reaches it.
                      const a = frame < sc.from ? 0 : fp >= 0.18 + j * 0.22 ? pop(frame, sc.from + Math.round((0.18 + j * 0.22) * sc.voiceFrames), fps, 12) : 0
                      const shown = frame >= sc.from + sc.frames ? 1 : a
                      return (
                        <div key={feat} style={{ display: 'flex', alignItems: 'center', gap: 22, marginBottom: 28, opacity: shown, transform: `translateX(${(1 - shown) * 60}px)` }}>
                          <Tick size={54} color={highlight ? C.rose : C.leaf} />
                          <span style={{ fontWeight: 600, fontSize: 42, lineHeight: 1.2 }}>{feat}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </AbsoluteFill>
      )}

      {/* ============================ CRISIS ========================== */}
      {crisisVis > 0.01 && (
        <AbsoluteFill style={{ alignItems: 'center', opacity: crisisVis, perspective: 1400 }}>
          <div style={{ marginTop: 330, transform: `scale(${0.5 + shield * 0.5}) rotateY(${Math.sin(frame / 24) * 22}deg)` }}>
            <svg width="420" height="480" viewBox="0 0 84 96">
              <path d="M42 3 L78 16 V46 C78 68 62 85 42 93 C22 85 6 68 6 46 V16 Z" fill={C.rose} stroke="#fff" strokeWidth="3" />
              <path d="M26 48 l11 11 L59 35" stroke="#fff" strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div style={{ marginTop: 40, width: 940, textAlign: 'center', fontFamily: SERIF, fontWeight: 700, fontSize: 96, lineHeight: 1.1, color: C.mist }}>
            Crisis support is <span style={{ color: C.rose }}>free</span>
            <br />
            on every plan.
          </div>
          <div style={{ marginTop: 26, fontFamily: SANS, fontWeight: 800, fontSize: 60, color: C.roseSoft, opacity: progress(frame, s.crisis) > 0.7 ? 1 : 0 }}>Always.</div>
        </AbsoluteFill>
      )}

      {/* ============================= CTA ============================ */}
      <EndCard
        scene={s.cta}
        product="MyVow"
        line={<>Invest in your <span style={{ color: C.rose }}>covenant.</span></>}
        cta="Start free today"
        url="myvow.online"
      />

      <Captions tl={tl} hide={['crisis', 'cta']} bottom={235} />
      <Soundtrack tl={tl} />
    </AbsoluteFill>
  )
}
