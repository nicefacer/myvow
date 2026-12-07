import React from 'react'
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion'
import {
  Background,
  Captions,
  Card3D,
  EndCard,
  Headline,
  Phone,
  Rings,
  Soundtrack,
  Tick,
  during,
  pop,
  progress,
  ramp,
} from './common'
import { C, SANS, SERIF } from './theme'
import { buildTimeline } from './timeline'

/** The admin a solo practice carries. Each one orbits the frame, then collapses. */
const CHAOS = [
  { label: 'Chasing invoices', x: -230, y: -250, rot: -9 },
  { label: 'Five different apps', x: 220, y: -90, rot: 7 },
  { label: 'Monthly listing fees', x: -200, y: 90, rot: 5 },
  { label: 'Card statements', x: 230, y: 270, rot: -6 },
  { label: 'No referrals', x: -160, y: 430, rot: 8 },
]

// The same worked example the fee terms give a counsellor (src/lib/coach-marketplace.ts):
// $100.00 session, 17% platform fee, Stripe's standard 2.9% + 30c.
const FEE = { gross: '$100.00', platform: '$17.00', processor: '$3.20', payout: '$79.80' }

export function CoachesVideo() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const tl = React.useMemo(() => buildTimeline('coaches'), [])
  const s = tl.byId

  const hookP = progress(frame, s.hook)
  const collapse = ramp(frame, s.oneplace.from, 16)
  const hubIn = pop(frame, s.oneplace.from + 8, fps, 14)
  const hubOut = ramp(frame, s.yours.from - 2, 10)

  const yours = [
    { title: 'Your storefront', sub: 'Your profile, your story, your services', badge: 'Licence verified' },
    { title: 'Your prices', sub: 'You set every fee and every discount', badge: '$120 / session' },
    { title: 'Your courses', sub: 'Build once, sell to every couple', badge: 'Course builder' },
  ]
  const yoursOut = ramp(frame, s.escrow.from - 4, 10)

  const escrowVis = during(frame, s.escrow, 10, 8)
  const escrowP = progress(frame, s.escrow)
  const coin = interpolate(escrowP, [0.05, 0.4, 0.62, 0.95], [0, 1, 1, 2], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const released = escrowP > 0.62

  const betweenVis = during(frame, s.between, 10, 8)
  const betweenIn = pop(frame, s.between.from, fps, 18)
  const included = pop(frame, s.between.from + Math.round(s.between.voiceFrames * 0.78), fps, 9)

  const feeVis = during(frame, s.fee, 8, 8)
  const feeP = progress(frame, s.fee)
  const big = pop(frame, s.fee.from + Math.round(s.fee.voiceFrames * 0.42), fps, 10)

  return (
    <AbsoluteFill>
      <Background />
      <Rings y={0.27} scale={0.95} opacity={ramp(frame, s.cta.from, 15) * 0.75} />

      {/* ============================ HOOK ============================ */}
      {frame < s.oneplace.from + 20 && (
        <AbsoluteFill style={{ alignItems: 'center', perspective: 1400, opacity: 1 - ramp(frame, s.oneplace.from + 6, 10) }}>
          <div
            style={{
              marginTop: 170,
              width: 960,
              textAlign: 'center',
              fontFamily: SERIF,
              fontWeight: 700,
              fontSize: 96,
              lineHeight: 1.08,
              color: C.mist,
              opacity: pop(frame, 0, fps, 18),
              transform: `rotateX(${(1 - pop(frame, 0, fps, 18)) * 50}deg) scale(${1 - collapse * 0.2})`,
            }}
          >
            You trained to
            <br />
            <span style={{ color: C.rose }}>restore marriages.</span>
            <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 46, color: C.roseSoft, marginTop: 26, opacity: hookP > 0.3 ? 1 : 0 }}>
              Not to do this:
            </div>
          </div>
        </AbsoluteFill>
      )}
      {CHAOS.map((c, i) => {
        const at = s.hook.from + Math.round((0.3 + i * 0.13) * s.hook.voiceFrames)
        const a = pop(frame, at, fps, 9)
        const wobble = Math.sin(frame / 14 + i * 2) * 14
        return (
          <Card3D
            key={c.label}
            width={560}
            x={c.x * (1 - collapse) + wobble * (1 - collapse)}
            y={(c.y * 0.82 + 130) * (1 - collapse) + 120 * collapse + Math.cos(frame / 18 + i) * 10}
            z={(1 - a) * -900 - collapse * 500}
            rotZ={c.rot * (1 - collapse)}
            rotY={Math.sin(frame / 22 + i) * 16}
            scale={1 - collapse * 0.7}
            opacity={a * (1 - collapse)}
            glow={`${C.danger}44`}
            style={{
              padding: '34px 40px',
              border: `2px solid ${C.danger}aa`,
              background: 'linear-gradient(160deg, rgba(255,107,107,0.25), rgba(40,10,20,0.75))',
              fontWeight: 800,
              fontSize: 50,
              textAlign: 'center',
            }}
          >
            {c.label}
          </Card3D>
        )
      })}

      {/* ========================= ONE PLACE ========================== */}
      <Card3D
        width={860}
        y={40}
        z={(1 - hubIn) * -700}
        rotY={Math.sin(frame / 40) * 10}
        rotX={6 + (1 - hubIn) * 40}
        scale={0.6 + hubIn * 0.4 + hubOut * 0.1}
        opacity={frame >= s.oneplace.from + 6 ? hubIn * (1 - hubOut) : 0}
        light
        glow={`${C.rose}88`}
        style={{ padding: '70px 60px', textAlign: 'center' }}
      >
        <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 28, letterSpacing: 6, color: C.plumBrand, textTransform: 'uppercase' }}>
          Your whole practice
        </div>
        <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 132, color: C.plumBrand, lineHeight: 1.05, marginTop: 14 }}>
          Matrimony<span style={{ color: C.rose }}>+</span>
        </div>
        <div style={{ fontFamily: SANS, fontWeight: 600, fontSize: 40, color: '#6b5560', marginTop: 18 }}>One place. One login.</div>
      </Card3D>

      {/* ============================ YOURS =========================== */}
      <Headline scene={s.yours} kicker="Matrimony+" top={130}>It stays yours.</Headline>
      {yours.map((card, i) => {
        const at = s.yours.from + Math.round((i / 3) * s.yours.voiceFrames)
        const a = pop(frame, at, fps, 12)
        return (
          <Card3D
            key={card.title}
            width={860}
            y={-250 + i * 300}
            x={(i - 1) * 30 + (1 - a) * (i % 2 ? -700 : 700)}
            rotY={(i - 1) * -10 + Math.sin(frame / 34 + i) * 5 + (1 - a) * (i % 2 ? 60 : -60)}
            rotX={4}
            opacity={frame >= s.yours.from ? a * (1 - yoursOut) : 0}
            light
            style={{ padding: '40px 46px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 20 }}>
              <div>
                <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 66, color: C.plumBrand }}>{card.title}</div>
                <div style={{ fontSize: 30, color: '#6b5560', marginTop: 6 }}>{card.sub}</div>
              </div>
            </div>
            <div style={{ marginTop: 20, display: 'inline-flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderRadius: 999, background: '#eaf6df', color: '#2f6b0a', fontWeight: 800, fontSize: 28 }}>
              <Tick size={32} /> {card.badge}
            </div>
          </Card3D>
        )
      })}

      {/* =========================== ESCROW =========================== */}
      <Headline scene={s.escrow} kicker="Milestone escrow" top={130}>Never chase<br />an invoice again.</Headline>
      {escrowVis > 0.01 && (
        <AbsoluteFill style={{ opacity: escrowVis, alignItems: 'center', perspective: 1600 }}>
          <div style={{ marginTop: 560, width: 900, transformStyle: 'preserve-3d', transform: `rotateY(${Math.sin(frame / 36) * 8}deg) rotateX(8deg)` }}>
            {[
              { label: 'Client pays', icon: '$' },
              { label: 'Held in escrow', icon: '🔒' },
              { label: 'You are paid', icon: '✓' },
            ].map((node, i) => {
              const a = pop(frame, s.escrow.from + 4 + i * 6, fps, 13)
              const active = (i === 0 && coin < 0.5) || (i === 1 && coin >= 0.5 && coin < 1.5) || (i === 2 && coin >= 1.5)
              const done = i === 2 && coin >= 1.9
              return (
                <div
                  key={node.label}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 34,
                    marginBottom: 46,
                    padding: '34px 44px',
                    borderRadius: 40,
                    background: active ? '#fff' : 'rgba(255,255,255,0.1)',
                    border: `3px solid ${active ? C.rose : 'rgba(255,255,255,0.25)'}`,
                    boxShadow: active ? `0 0 90px ${C.rose}88` : 'none',
                    opacity: a,
                    transform: `translateZ(${active ? 90 : 0}px) scale(${0.9 + a * 0.1})`,
                  }}
                >
                  <div
                    style={{
                      width: 120,
                      height: 120,
                      borderRadius: 60,
                      background: done ? C.leaf : active ? C.plumBrand : 'rgba(255,255,255,0.15)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontFamily: SANS,
                      fontWeight: 800,
                      fontSize: 62,
                    }}
                  >
                    {node.icon}
                  </div>
                  <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 68, color: active ? C.plumBrand : C.mist }}>{node.label}</div>
                </div>
              )
            })}
          </div>
          <div
            style={{
              marginTop: 6,
              padding: '18px 40px',
              borderRadius: 999,
              background: released ? C.leaf : 'rgba(255,255,255,0.14)',
              color: '#fff',
              fontFamily: SANS,
              fontWeight: 800,
              fontSize: 38,
              transform: `scale(${released ? 1 + pop(frame, s.escrow.from + Math.round(s.escrow.voiceFrames * 0.62), fps, 8) * 0.08 : 1})`,
            }}
          >
            {released ? 'Milestone confirmed. Funds released.' : 'Waiting for the milestone…'}
          </div>
        </AbsoluteFill>
      )}

      {/* ====================== BETWEEN SESSIONS ====================== */}
      <Headline scene={s.between} kicker="Between sessions" top={130}>Your couples are<br />never left alone.</Headline>
      <Phone
        rotY={interpolate(betweenIn, [0, 1], [60, -6]) + Math.sin(frame / 44) * 9}
        rotX={5}
        y={130 + (1 - betweenIn) * 1500}
        scale={0.74}
        opacity={betweenVis}
      >
        <AbsoluteFill style={{ background: '#171717', fontFamily: SANS, padding: '80px 24px 30px' }}>
          <div style={{ color: '#fff', fontWeight: 800, fontSize: 28, marginBottom: 6 }}>ChatRestore</div>
          <div style={{ color: '#8f8f8f', fontSize: 17, marginBottom: 20 }}>Tuesday, 11:40 PM · between sessions</div>
          <div style={{ alignSelf: 'flex-end', marginLeft: 'auto', maxWidth: '86%', padding: '18px 22px', borderRadius: 26, borderBottomRightRadius: 8, background: C.rose, color: '#3a0a22', fontSize: 25, fontWeight: 600, lineHeight: 1.35 }}>
            We argued again after counselling. I want to give up.
          </div>
          <div style={{ marginTop: 16, maxWidth: '90%', padding: '18px 22px', borderRadius: 26, borderBottomLeftRadius: 8, background: '#262626', color: '#ececec', fontSize: 25, lineHeight: 1.35, opacity: ramp(frame, s.between.from + 16, 10) }}>
            That sounds exhausting. Before your next session, let's try the step your counsellor gave you.
          </div>
          <div style={{ marginTop: 16, borderRadius: 26, padding: 22, background: 'linear-gradient(160deg, #2b1522, #1f1f1f)', border: `2px solid ${C.leaf}`, opacity: ramp(frame, s.between.from + 30, 10) }}>
            <div style={{ fontFamily: SERIF, fontStyle: 'italic', fontWeight: 600, fontSize: 25, lineHeight: 1.4, color: C.mist }}>
              “Let's not be weary in doing good, for we will reap in due season, if we don't give up.”
            </div>
            <div style={{ marginTop: 8, color: C.roseSoft, fontSize: 19, fontWeight: 600 }}>Galatians 6:9</div>
            <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10, color: '#b9f08a', fontWeight: 800, fontSize: 18 }}>
              <Tick size={28} /> Verified against the World English Bible
            </div>
          </div>
        </AbsoluteFill>
      </Phone>
      {betweenVis > 0.01 && (
        <Card3D
          width={620}
          y={-250}
          x={170}
          rotZ={6}
          rotY={-14}
          scale={0.6 + included * 0.4}
          opacity={included * betweenVis}
          glow={`${C.gold}88`}
          style={{ padding: '26px 30px', background: `linear-gradient(135deg, ${C.gold}, #ffe9b8)`, border: 'none', color: '#4a2a00', fontWeight: 800, fontSize: 46, textAlign: 'center' }}
        >
          Included with your listing
        </Card3D>
      )}

      {/* ============================= FEE ============================ */}
      {feeVis > 0.01 && (
        <AbsoluteFill style={{ opacity: feeVis, alignItems: 'center', perspective: 1500 }}>
          <div style={{ marginTop: 170, display: 'flex', flexDirection: 'column', gap: 22, alignItems: 'center' }}>
            {['Listing fee', 'Monthly fee'].map((label, i) => {
              const a = pop(frame, s.fee.from + Math.round(i * 0.17 * s.fee.voiceFrames), fps, 12)
              return (
                <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 26, opacity: a, transform: `translateX(${(1 - a) * (i ? 300 : -300)}px)` }}>
                  <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 64, color: C.mist }}>{label}</div>
                  <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 64, color: '#b9f08a' }}>$0</div>
                </div>
              )
            })}
          </div>
          <div
            style={{
              marginTop: 30,
              fontFamily: SERIF,
              fontWeight: 700,
              fontSize: 420,
              lineHeight: 1,
              color: C.rose,
              textShadow: `0 1px 0 #c4578e, 0 2px 0 #c4578e, 0 4px 0 #a8437a, 0 6px 0 #a8437a, 0 8px 0 #8a3364, 0 12px 0 #8a3364, 0 30px 80px rgba(0,0,0,0.6)`,
              opacity: big,
              transform: `rotateY(${Math.sin(frame / 26) * 22}deg) rotateX(8deg) scale(${0.5 + big * 0.5})`,
            }}
          >
            17%
          </div>
          <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 40, color: C.mist, opacity: big, marginTop: 44 }}>
            plus card processing. Only when you are paid.
          </div>
          <div
            style={{
              marginTop: 44,
              width: 880,
              boxSizing: 'border-box',
              borderRadius: 36,
              padding: '32px 40px',
              background: 'rgba(255,255,255,0.1)',
              border: '2px solid rgba(255,255,255,0.22)',
              fontFamily: SANS,
              color: C.mist,
              opacity: ramp(frame, s.fee.from + Math.round(s.fee.voiceFrames * 0.6), 12),
            }}
          >
            {[
              ['A session at', FEE.gross],
              ['Platform fee (17%)', `− ${FEE.platform}`],
              ['Card processing (example)', `− ${FEE.processor}`],
            ].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 36, fontWeight: 600, marginBottom: 10, opacity: 0.85 }}>
                <span>{k}</span>
                <span>{v}</span>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 52, fontWeight: 800, borderTop: '2px solid rgba(255,255,255,0.25)', paddingTop: 14, color: '#b9f08a' }}>
              <span>You receive</span>
              <span>{feeP > 0.6 ? FEE.payout : ''}</span>
            </div>
          </div>
        </AbsoluteFill>
      )}

      {/* ============================= CTA ============================ */}
      <EndCard
        scene={s.cta}
        product="Matrimony+"
        line={<>Bring your practice <span style={{ color: C.rose }}>home.</span></>}
        cta="Apply in 15 minutes"
        url="coach.myvow.online/apply"
      />

      <Captions tl={tl} hide={['cta']} bottom={235} />
      <Soundtrack tl={tl} />
    </AbsoluteFill>
  )
}
