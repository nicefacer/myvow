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

const USER_TEXT = "My husband didn't come home again. I don't know what to do."
const REPLY = "I'm so sorry you are carrying this tonight. You are not alone. Let's take it one step at a time."
// World English Bible, Psalm 34:18 -- the translation ChatRestore checks against.
const VERSE = 'Yahweh is near to those who have a broken heart, and saves those who have a crushed spirit.'

function Bubble({
  mine,
  children,
  opacity = 1,
  lift = 0,
}: {
  mine?: boolean
  children: React.ReactNode
  opacity?: number
  lift?: number
}) {
  return (
    <div
      style={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: '86%',
        padding: '18px 22px',
        borderRadius: 26,
        borderBottomRightRadius: mine ? 8 : 26,
        borderBottomLeftRadius: mine ? 26 : 8,
        background: mine ? C.rose : '#262626',
        color: mine ? '#3a0a22' : '#ececec',
        fontFamily: SANS,
        fontSize: 25,
        lineHeight: 1.35,
        fontWeight: mine ? 600 : 400,
        opacity,
        transform: `translateY(${lift}px)`,
      }}
    >
      {children}
    </div>
  )
}

export function ChatRestoreVideo() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const tl = React.useMemo(() => buildTimeline('chatrestore'), [])
  const s = tl.byId

  /* --- hook: the clock, alone in the dark ------------------------------- */
  const hookOut = ramp(frame, s.hook.from + s.hook.frames - 10, 10)
  const hookLines = ["It's 2 a.m.", "He's not home.", "And you can't call\nanyone from church."]
  const hookP = progress(frame, s.hook)
  // Line breaks land on the voice: roughly 22%, 45%, then the rest.
  const lineAt = [0, 0.27, 0.5]

  /* --- phone ------------------------------------------------------------ */
  const enter = pop(frame, s.type.from - 8, fps, 20)
  const leave = ramp(frame, s.cta.from - 6, 14)
  const back = ramp(frame, s.private.from, 12) * (1 - leave)
  const rotY = interpolate(enter, [0, 1], [62, 0]) + Math.sin(frame / 48) * 11
  const rotX = 5 + Math.cos(frame / 60) * 3
  const phoneY = -30 + (1 - enter) * 1500 + leave * 1700
  const phoneScale = 1 - back * 0.22

  /* --- chat content ----------------------------------------------------- */
  const typed = Math.floor(interpolate(frame, [s.type.from - 4, s.type.from + s.type.frames - 6], [0, USER_TEXT.length], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  }))
  const sent = frame >= s.answer.from
  const dots = frame >= s.answer.from && frame < s.answer.from + 14
  const replyIn = ramp(frame, s.answer.from + 14, 10)
  const verseIn = pop(frame, s.answer.from + 30, fps, 18)
  const answerP = progress(frame, s.answer)
  // The check sweeps across the verse while the voice says "word for word".
  const scan = interpolate(answerP, [0.3, 0.62], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const verified = pop(frame, s.answer.from + Math.round(s.answer.voiceFrames * 0.64), fps, 10)

  const crisis = during(frame, s.crisis, 9, 9)
  const crisisPop = pop(frame, s.crisis.from + 2, fps, 16)
  const handoff = pop(frame, s.handoff.from + 4, fps, 18) * (1 - ramp(frame, s.private.from + 4, 10))

  /* --- privacy chips ---------------------------------------------------- */
  const chips = ['Private', 'Encrypted', 'Free to start']
  const privP = progress(frame, s.private)

  return (
    <AbsoluteFill>
      <Background tone={frame < s.type.from ? 'night' : 'plum'} />
      <AbsoluteFill style={{ opacity: ramp(frame, s.type.from - 10, 20) }}>
        <Background tone="plum" />
      </AbsoluteFill>
      <Rings y={0.27} scale={0.95} opacity={ramp(frame, s.cta.from, 15) * 0.75} />

      {/* ============================ HOOK ============================ */}
      {frame < s.hook.from + s.hook.frames && (
        <AbsoluteFill style={{ alignItems: 'center', opacity: 1 - hookOut, perspective: 1400 }}>
          <div
            style={{
              marginTop: 300,
              fontFamily: SANS,
              fontWeight: 800,
              fontSize: 300,
              letterSpacing: -12,
              color: '#fff',
              textShadow: `0 0 120px ${C.rose}66`,
              transform: `rotateX(${14 - ramp(frame, 0, 40) * 14}deg) scale(${0.9 + ramp(frame, 0, s.hook.frames) * 0.1})`,
              opacity: ramp(frame, 0, 6),
            }}
          >
            2:07
            <span style={{ fontSize: 80, letterSpacing: 0, marginLeft: 16, color: C.roseSoft }}>AM</span>
          </div>
          <div style={{ marginTop: 90, width: 940, textAlign: 'center' }}>
            {hookLines.map((line, i) => {
              const at = s.hook.from + Math.round(lineAt[i] * s.hook.voiceFrames)
              const a = pop(frame, at, fps, 16)
              const spoken = hookP >= lineAt[i]
              return (
                <div
                  key={line}
                  style={{
                    fontFamily: SERIF,
                    fontWeight: 700,
                    fontSize: i === 2 ? 76 : 104,
                    lineHeight: 1.12,
                    whiteSpace: 'pre-line',
                    color: i === 1 ? C.rose : C.mist,
                    opacity: spoken ? a : 0,
                    transform: `translateY(${(1 - a) * 50}px) rotateX(${(1 - a) * 60}deg)`,
                    marginBottom: 26,
                  }}
                >
                  {line}
                </div>
              )
            })}
          </div>
        </AbsoluteFill>
      )}

      {/* ========================== HEADLINES ========================= */}
      <Headline scene={s.type} kicker="ChatRestore">No one to call.<br />So you type it.</Headline>
      <Headline scene={s.answer} kicker="Scripture, verified">Every verse checked.<br />Word for word.</Headline>
      <Headline scene={s.crisis} kicker="Safety first">In danger?<br />It stops.</Headline>
      <Headline scene={s.handoff} kicker="Human handoff">A real person<br />when you need one.</Headline>

      {/* ============================ PHONE =========================== */}
      <Phone rotY={rotY} rotX={rotX} y={phoneY + 70} scale={phoneScale * 0.86} opacity={frame >= s.type.from - 10 ? 1 - back * 0.55 : 0}>
        <AbsoluteFill style={{ background: '#171717', fontFamily: SANS }}>
          {/* app bar */}
          <div style={{ padding: '70px 26px 18px', borderBottom: '1px solid #2c2c2c', display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 14, height: 14, borderRadius: 7, background: C.leaf }} />
            <div style={{ color: '#fff', fontWeight: 800, fontSize: 28 }}>ChatRestore</div>
            <div style={{ marginLeft: 'auto', color: '#8f8f8f', fontSize: 18 }}>2:07 AM</div>
          </div>
          <div style={{ padding: '10px 26px', color: '#8f8f8f', fontSize: 16 }}>
            AI companion. Not a counsellor. Crisis help is always free.
          </div>

          {/* conversation */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 16, padding: '14px 22px' }}>
            {sent && <Bubble mine>{USER_TEXT}</Bubble>}
            {dots && <Bubble>● ● ●</Bubble>}
            {replyIn > 0 && (
              <Bubble opacity={replyIn} lift={(1 - replyIn) * 16}>
                {REPLY}
              </Bubble>
            )}
            {verseIn > 0.01 && (
              <div
                style={{
                  alignSelf: 'flex-start',
                  width: '92%',
                  borderRadius: 26,
                  padding: 22,
                  background: 'linear-gradient(160deg, #2b1522, #1f1f1f)',
                  border: `2px solid ${verified > 0.5 ? C.leaf : '#4a2a3b'}`,
                  opacity: verseIn,
                  transform: `translateY(${(1 - verseIn) * 24}px)`,
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                <div style={{ fontFamily: SERIF, fontStyle: 'italic', fontWeight: 600, fontSize: 26, lineHeight: 1.4, color: C.mist }}>
                  “{VERSE}”
                </div>
                <div style={{ marginTop: 10, color: C.roseSoft, fontSize: 19, fontWeight: 600 }}>Psalm 34:18</div>
                {/* the word-for-word check, sweeping the text */}
                {scan > 0 && scan < 1 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${scan * 100 - 14}%`,
                      width: '14%',
                      background: `linear-gradient(90deg, transparent, ${C.leaf}66, transparent)`,
                    }}
                  />
                )}
                <div
                  style={{
                    marginTop: 16,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    fontSize: 19,
                    fontWeight: 800,
                    color: verified > 0.5 ? '#b9f08a' : '#9a9a9a',
                  }}
                >
                  {verified > 0.5 ? (
                    <span style={{ transform: `scale(${verified})`, display: 'inline-flex' }}>
                      <Tick size={30} />
                    </span>
                  ) : (
                    <span>◌</span>
                  )}
                  {verified > 0.5 ? 'Verified against the World English Bible' : 'Checking the verse…'}
                </div>
              </div>
            )}
          </div>

          {/* composer */}
          <div style={{ padding: '14px 20px 34px' }}>
            <div
              style={{
                minHeight: 70,
                borderRadius: 28,
                background: '#262626',
                border: '1px solid #3a3a3a',
                padding: '18px 22px',
                color: sent ? '#6d6d6d' : '#f1f1f1',
                fontSize: 23,
                lineHeight: 1.35,
              }}
            >
              {sent ? 'Message ChatRestore' : USER_TEXT.slice(0, typed) || 'Message ChatRestore'}
              {!sent && frame % 16 < 9 && <span style={{ color: C.rose }}>|</span>}
            </div>
          </div>

          {/* ---- crisis lock: covers the whole conversation ---- */}
          {crisis > 0.01 && (
            <AbsoluteFill
              style={{
                background: 'rgba(18,6,10,0.97)',
                opacity: crisis,
                padding: '120px 30px 40px',
                alignItems: 'center',
                transform: `translateY(${(1 - crisisPop) * 80}px)`,
              }}
            >
              <div style={{ width: 96, height: 96, borderRadius: 48, background: `${C.danger}22`, border: `3px solid ${C.danger}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 54, color: C.danger, fontWeight: 800 }}>
                !
              </div>
              <div style={{ marginTop: 22, color: '#fff', fontFamily: SERIF, fontWeight: 700, fontSize: 40, textAlign: 'center', lineHeight: 1.15 }}>
                Your safety comes first.
              </div>
              <div style={{ marginTop: 10, color: '#c9c9c9', fontSize: 21, textAlign: 'center' }}>
                This conversation is paused. Please reach a person now.
              </div>
              {[
                ['Emergency', '911'],
                ['Suicide & Crisis Lifeline', '988'],
                ['Domestic Violence Hotline', '1-800-799-7233'],
              ].map(([label, num], i) => {
                const a = pop(frame, s.crisis.from + 10 + i * 6, fps, 14)
                return (
                  <div
                    key={num}
                    style={{
                      marginTop: 20,
                      width: '100%',
                      boxSizing: 'border-box',
                      borderRadius: 24,
                      padding: '20px 24px',
                      background: i === 0 ? C.danger : '#2a1218',
                      border: `2px solid ${C.danger}`,
                      color: '#fff',
                      opacity: a,
                      transform: `scale(${0.85 + a * 0.15})`,
                    }}
                  >
                    <div style={{ fontSize: 18, fontWeight: 600, opacity: 0.85 }}>{label}</div>
                    <div style={{ fontSize: 36, fontWeight: 800 }}>{num}</div>
                  </div>
                )
              })}
            </AbsoluteFill>
          )}

          {/* ---- counsellor handoff: a sheet rising from the bottom ---- */}
          {handoff > 0.01 && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                padding: '30px 26px 44px',
                borderRadius: '40px 40px 0 0',
                background: '#fff',
                transform: `translateY(${(1 - handoff) * 520}px)`,
                boxShadow: '0 -30px 80px rgba(0,0,0,0.6)',
              }}
            >
              <div style={{ color: C.plumBrand, fontWeight: 800, fontSize: 17, letterSpacing: 3, textTransform: 'uppercase' }}>
                Talk to a person
              </div>
              <div style={{ marginTop: 18, display: 'flex', gap: 18, alignItems: 'center' }}>
                <div style={{ width: 92, height: 92, borderRadius: 46, background: `linear-gradient(135deg, ${C.rose}, ${C.plumBrand})`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontFamily: SERIF, fontWeight: 700, fontSize: 40 }}>
                  ✝
                </div>
                <div>
                  <div style={{ color: C.ink, fontWeight: 800, fontSize: 27 }}>Christian counsellor</div>
                  <div style={{ color: '#6b5560', fontSize: 20 }}>Marriage restoration</div>
                </div>
              </div>
              <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 10, color: '#2f6b0a', fontWeight: 800, fontSize: 21 }}>
                <Tick size={30} /> Licence checked before listing
              </div>
              <div style={{ marginTop: 22, borderRadius: 22, padding: '20px 0', background: C.plumBrand, color: '#fff', textAlign: 'center', fontWeight: 800, fontSize: 25 }}>
                Meet your counsellor
              </div>
            </div>
          )}
        </AbsoluteFill>
      </Phone>

      {/* ======================== PRIVACY CHIPS ======================= */}
      {chips.map((chip, i) => {
        const at = s.private.from + Math.round((i / 3) * s.private.voiceFrames)
        const a = pop(frame, at, fps, 11) * (1 - ramp(frame, s.cta.from - 4, 8))
        const lit = privP >= i / 3
        return (
          <Card3D
            key={chip}
            width={760}
            y={-330 + i * 250}
            x={(i - 1) * 40}
            z={(1 - a) * -600}
            rotY={(i - 1) * -14 + Math.sin(frame / 30 + i) * 4}
            rotX={(1 - a) * 70}
            opacity={lit ? a : 0}
            light
            glow={`${C.rose}66`}
            style={{ padding: '44px 50px', display: 'flex', alignItems: 'center', gap: 28 }}
          >
            <Tick size={72} />
            <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 78, color: C.plumBrand }}>{chip}</div>
          </Card3D>
        )
      })}

      {/* ============================= CTA ============================ */}
      <EndCard
        scene={s.cta}
        product="ChatRestore"
        line={<>You don't have to carry tonight <span style={{ color: C.rose }}>alone.</span></>}
        cta="Start free"
        url="chatrestore.myvow.online"
      />

      <Captions tl={tl} hide={['hook', 'private', 'cta']} bottom={235} />
      <Soundtrack tl={tl} />
    </AbsoluteFill>
  )
}
