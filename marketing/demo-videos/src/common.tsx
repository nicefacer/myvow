import React from 'react'
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion'
import { ThreeCanvas } from '@remotion/three'
import { C, SANS, SERIF } from './theme'
import type { Scene, Timeline } from './timeline'

/* ------------------------------------------------------------------ helpers */

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const SMOOTH = Easing.bezier(0.2, 0.8, 0.2, 1)

/** 0 to 1 over `dur` frames starting at `from`, eased. */
export function ramp(frame: number, from: number, dur: number): number {
  return interpolate(frame, [from, from + dur], [0, 1], { ...CLAMP, easing: SMOOTH })
}

/** A spring that starts at `from`. */
export function pop(frame: number, from: number, fps: number, damping = 14): number {
  return spring({ frame: frame - from, fps, config: { damping, mass: 0.7, stiffness: 120 } })
}

/** 1 while the scene is on screen, easing in at its start and out at its end. */
export function during(frame: number, s: Scene, fadeIn = 10, fadeOut = 8): number {
  return Math.min(ramp(frame, s.from, fadeIn), 1 - ramp(frame, s.from + s.frames - fadeOut, fadeOut))
}

/** 0 to 1 across the spoken part of a scene. */
export function progress(frame: number, s: Scene): number {
  return interpolate(frame, [s.from, s.from + s.voiceFrames], [0, 1], CLAMP)
}

/* --------------------------------------------------------------- background */

function Ring({ frame, offset, color }: { frame: number; offset: number; color: string }) {
  const t = frame / 30
  return (
    <mesh
      position={[offset, 0, 0]}
      rotation={[Math.PI / 2 + Math.sin(t * 0.5 + offset) * 0.35, t * 0.45 + offset * 2, offset > 0 ? Math.PI / 2.4 : 0]}
    >
      <torusGeometry args={[1.25, 0.085, 48, 160]} />
      <meshStandardMaterial color={color} metalness={0.75} roughness={0.22} />
    </mesh>
  )
}

/** Two interlocked wedding rings, turning slowly in real 3D. The brand motif. */
export function Rings({
  y = 0,
  scale = 1,
  opacity = 1,
}: {
  /** Vertical centre as a fraction of the frame height, 0 = middle. */
  y?: number
  scale?: number
  opacity?: number
}) {
  const frame = useCurrentFrame()
  const { width } = useVideoConfig()
  if (opacity <= 0.01) return null
  const size = width
  return (
    <AbsoluteFill style={{ opacity, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: size, height: size, transform: `translateY(${y * 1920}px) scale(${scale})` }}>
        <ThreeCanvas width={size} height={size} camera={{ position: [0, 0, 6.2], fov: 42 }}>
          <ambientLight intensity={0.9} />
          <directionalLight position={[4, 6, 6]} intensity={3.2} color="#fff1d6" />
          <directionalLight position={[-6, -2, 3]} intensity={2.2} color={C.rose} />
          <pointLight position={[0, 0, 4]} intensity={18} color="#ffffff" />
          <group rotation={[0.25, Math.sin(frame / 90) * 0.5, 0]}>
            <Ring frame={frame} offset={-0.62} color={C.gold} />
            <Ring frame={frame} offset={0.62} color={C.roseSoft} />
          </group>
        </ThreeCanvas>
      </div>
    </AbsoluteFill>
  )
}

export function Background({ tone = 'plum' }: { tone?: 'plum' | 'night' }) {
  const frame = useCurrentFrame()
  const a = Math.sin(frame / 70) * 60
  const b = Math.cos(frame / 90) * 80
  const base =
    tone === 'night'
      ? `linear-gradient(180deg, #05020a 0%, ${C.night} 55%, #1a0713 100%)`
      : `linear-gradient(165deg, ${C.plumDeep} 0%, ${C.plum} 52%, #2b0b1f 100%)`
  return (
    <AbsoluteFill style={{ background: base }}>
      <div
        style={{
          position: 'absolute',
          left: -260 + a,
          top: -200 + b,
          width: 900,
          height: 900,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${C.rose}55 0%, transparent 65%)`,
          filter: 'blur(40px)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          right: -320 - a,
          bottom: -260 - b,
          width: 1000,
          height: 1000,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${C.gold}33 0%, transparent 62%)`,
          filter: 'blur(50px)',
        }}
      />
      <AbsoluteFill
        style={{ background: 'radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,0.55) 100%)' }}
      />
    </AbsoluteFill>
  )
}

/* -------------------------------------------------------------------- audio */

/** The spoken line for each scene, plus a quiet pad underneath. */
export function Soundtrack({ tl }: { tl: Timeline }) {
  return (
    <>
      {tl.scenes.map((s) => (
        <Sequence key={s.id} from={s.from} durationInFrames={s.frames} layout="none">
          <Audio src={staticFile(s.audio)} />
        </Sequence>
      ))}
      <Audio
        src={staticFile('audio/pad.mp3')}
        volume={(f) =>
          0.16 *
          interpolate(f, [0, 20, tl.totalFrames - 30, tl.totalFrames], [0, 1, 1, 0], CLAMP)
        }
      />
    </>
  )
}

/* ----------------------------------------------------------------- captions */

interface Chunk {
  words: string[]
  start: number
  end: number
  wordStarts: number[]
}

/** Break a caption into short phrases, timed by their share of the characters. */
function chunkCaption(caption: string, voiceFrames: number): Chunk[] {
  const words = caption.split(/\s+/).filter(Boolean)
  const groups: string[][] = []
  let cur: string[] = []
  for (const w of words) {
    cur.push(w)
    const stop = /[.,?!:]$/.test(w)
    if (cur.length >= 4 || (stop && cur.length >= 2)) {
      groups.push(cur)
      cur = []
    }
  }
  if (cur.length) {
    if (cur.length === 1 && groups.length) groups[groups.length - 1].push(...cur)
    else groups.push(cur)
  }
  // A full stop costs a beat of silence, so it weighs more than its one character.
  const weight = (w: string) => w.length + (/[.?!]$/.test(w) ? 5 : /,$/.test(w) ? 2 : 0) + 1
  const total = words.reduce((n, w) => n + weight(w), 0)
  let acc = 0
  return groups.map((g) => {
    const start = (acc / total) * voiceFrames
    const wordStarts = g.map((w) => {
      const at = (acc / total) * voiceFrames
      acc += weight(w)
      return at
    })
    return { words: g, start, end: (acc / total) * voiceFrames, wordStarts }
  })
}

/** Burned-in captions: one short phrase at a time, the spoken word lit in rose. */
export function Captions({ tl, hide = [], bottom = 330 }: { tl: Timeline; hide?: string[]; bottom?: number }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const scene = tl.scenes.find((s) => frame >= s.from && frame < s.from + s.frames)
  if (!scene || hide.includes(scene.id)) return null
  const local = frame - scene.from
  const chunks = chunkCaption(scene.caption, scene.voiceFrames)
  const idx = Math.max(0, chunks.findIndex((c, i) => local < c.end || i === chunks.length - 1))
  const chunk = chunks[idx]
  const enter = spring({ frame: local - chunk.start, fps, config: { damping: 16, stiffness: 220, mass: 0.5 } })
  const out = 1 - ramp(local, scene.frames - 5, 5)
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', paddingBottom: bottom }}>
      <div
        style={{
          transform: `scale(${0.86 + enter * 0.14})`,
          opacity: Math.min(1, enter * 1.6) * out,
          maxWidth: 940,
          textAlign: 'center',
          fontFamily: SANS,
          fontWeight: 800,
          fontSize: 66,
          lineHeight: 1.15,
          letterSpacing: -1,
          color: '#fff',
          textShadow: '0 4px 0 rgba(0,0,0,0.55), 0 10px 40px rgba(0,0,0,0.75)',
        }}
      >
        {chunk.words.map((w, i) => {
          const lit = local >= chunk.wordStarts[i]
          const current = lit && (i === chunk.words.length - 1 || local < chunk.wordStarts[i + 1])
          return (
            <span key={i} style={{ color: current ? C.rose : lit ? '#fff' : 'rgba(255,255,255,0.55)' }}>
              {w}{' '}
            </span>
          )
        })}
      </div>
    </AbsoluteFill>
  )
}

/* ----------------------------------------------------------------- headline */

/** The short line at the top of the frame that names what the scene shows. */
export function Headline({
  scene,
  children,
  kicker,
  top = 150,
  size = 84,
}: {
  scene: Scene
  children: React.ReactNode
  kicker?: string
  top?: number
  size?: number
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  if (frame < scene.from - 2 || frame > scene.from + scene.frames) return null
  const enter = pop(frame, scene.from + 2, fps, 18)
  const exit = ramp(frame, scene.from + scene.frames - 7, 7)
  return (
    <AbsoluteFill style={{ alignItems: 'center', perspective: 1400 }}>
      <div
        style={{
          marginTop: top,
          width: 940,
          textAlign: 'center',
          opacity: Math.min(1, enter * 1.4) * (1 - exit),
          transform: `translateY(${(1 - enter) * 60 - exit * 40}px) rotateX(${(1 - enter) * 50}deg)`,
          transformOrigin: '50% 100%',
        }}
      >
        {kicker && (
          <div
            style={{
              fontFamily: SANS,
              fontWeight: 800,
              fontSize: 28,
              letterSpacing: 6,
              textTransform: 'uppercase',
              color: C.rose,
              marginBottom: 16,
            }}
          >
            {kicker}
          </div>
        )}
        <div
          style={{
            fontFamily: SERIF,
            fontWeight: 700,
            fontSize: size,
            lineHeight: 1.08,
            color: C.mist,
            textShadow: '0 8px 40px rgba(0,0,0,0.5)',
          }}
        >
          {children}
        </div>
      </div>
    </AbsoluteFill>
  )
}

/* -------------------------------------------------------------------- phone */

export const PHONE_W = 520
export const PHONE_H = 1080

/**
 * A phone with real depth: the body is a stack of slabs along Z, so turning it
 * shows an edge rather than a flat card. The screen is ordinary HTML.
 */
export function Phone({
  rotY = 0,
  rotX = 0,
  x = 0,
  y = 0,
  scale = 1,
  opacity = 1,
  children,
}: {
  rotY?: number
  rotX?: number
  x?: number
  y?: number
  scale?: number
  opacity?: number
  children: React.ReactNode
}) {
  const depth = 16
  const radius = 76
  if (opacity <= 0.01) return null
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', perspective: 2200, opacity }}>
      {/* contact shadow */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          width: PHONE_W * scale,
          height: 90,
          marginLeft: (-PHONE_W * scale) / 2 + x - rotY * 4,
          marginTop: (PHONE_H * scale) / 2 + y + 10,
          borderRadius: '50%',
          background: 'rgba(0,0,0,0.6)',
          filter: 'blur(38px)',
        }}
      />
      <div
        style={{
          width: PHONE_W,
          height: PHONE_H,
          transformStyle: 'preserve-3d',
          transform: `translate3d(${x}px, ${y}px, 0) scale(${scale}) rotateX(${rotX}deg) rotateY(${rotY}deg)`,
        }}
      >
        {Array.from({ length: depth }).map((_, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: radius,
              background: i === depth - 1 ? '#0a0407' : '#2a1a22',
              border: '1px solid #4b3340',
              transform: `translateZ(${-(i + 1) * 2}px)`,
            }}
          />
        ))}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: radius,
            background: 'linear-gradient(145deg, #3a2732, #0d0509)',
            padding: 14,
            boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.12)',
          }}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              borderRadius: radius - 14,
              overflow: 'hidden',
              background: '#171717',
            }}
          >
            {children}
            {/* dynamic island */}
            <div
              style={{
                position: 'absolute',
                top: 16,
                left: '50%',
                width: 130,
                height: 34,
                marginLeft: -65,
                borderRadius: 20,
                background: '#000',
              }}
            />
            {/* glare that slides as the phone turns */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: `linear-gradient(${105 + rotY}deg, transparent 30%, rgba(255,255,255,${
                  0.05 + Math.abs(rotY) * 0.004
                }) ${46 + rotY}%, transparent ${60 + rotY}%)`,
                pointerEvents: 'none',
              }}
            />
          </div>
        </div>
      </div>
    </AbsoluteFill>
  )
}

/* ----------------------------------------------------------------- 3D card */

/** A glass card placed in 3D space. */
export function Card3D({
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  rotX = 0,
  rotZ = 0,
  scale = 1,
  opacity = 1,
  width,
  height,
  light = false,
  glow,
  children,
  style,
}: {
  x?: number
  y?: number
  z?: number
  rotY?: number
  rotX?: number
  rotZ?: number
  scale?: number
  opacity?: number
  width: number
  height?: number
  light?: boolean
  glow?: string
  children: React.ReactNode
  style?: React.CSSProperties
}) {
  if (opacity <= 0.01) return null
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', perspective: 1800, opacity }}>
      <div
        style={{
          width,
          height,
          transform: `translate3d(${x}px, ${y}px, ${z}px) rotateX(${rotX}deg) rotateY(${rotY}deg) rotateZ(${rotZ}deg) scale(${scale})`,
          borderRadius: 40,
          padding: 40,
          boxSizing: 'border-box',
          background: light
            ? `linear-gradient(160deg, #ffffff, ${C.mist})`
            : 'linear-gradient(160deg, rgba(255,255,255,0.16), rgba(255,255,255,0.05))',
          border: light ? '2px solid rgba(255,255,255,0.9)' : '2px solid rgba(255,255,255,0.22)',
          boxShadow: `0 40px 90px rgba(0,0,0,0.5)${glow ? `, 0 0 90px ${glow}` : ''}`,
          color: light ? C.ink : C.mist,
          fontFamily: SANS,
          ...style,
        }}
      >
        {children}
      </div>
    </AbsoluteFill>
  )
}

/* ----------------------------------------------------------------- end card */

export function EndCard({
  scene,
  line,
  cta,
  url,
  product,
}: {
  scene: Scene
  line: React.ReactNode
  cta: string
  url: string
  product: string
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  if (frame < scene.from) return null
  const a = pop(frame, scene.from + 2, fps, 18)
  const b = pop(frame, scene.from + 12, fps, 14)
  const c = pop(frame, scene.from + 22, fps, 12)
  const pulse = 1 + Math.sin((frame - scene.from) / 6) * 0.025
  return (
    <AbsoluteFill style={{ alignItems: 'center', perspective: 1600 }}>
      <div
        style={{
          marginTop: 250,
          display: 'flex',
          alignItems: 'center',
          gap: 22,
          opacity: a,
          transform: `translateY(${(1 - a) * 40}px)`,
        }}
      >
        <Img src={staticFile('logo.png')} style={{ width: 96, height: 96, borderRadius: 24 }} />
        <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 64, color: C.mist }}>{product}</div>
      </div>
      <div
        style={{
          marginTop: 420,
          width: 940,
          textAlign: 'center',
          fontFamily: SERIF,
          fontWeight: 700,
          fontSize: 92,
          lineHeight: 1.1,
          color: C.mist,
          opacity: b,
          transform: `translateY(${(1 - b) * 50}px) rotateX(${(1 - b) * 40}deg)`,
          textShadow: '0 8px 50px rgba(0,0,0,0.6)',
        }}
      >
        {line}
      </div>
      <div
        style={{
          marginTop: 70,
          padding: '34px 70px',
          borderRadius: 999,
          background: `linear-gradient(135deg, ${C.rose}, ${C.roseSoft})`,
          color: '#3a0a22',
          fontFamily: SANS,
          fontWeight: 800,
          fontSize: 58,
          opacity: c,
          transform: `scale(${(0.7 + c * 0.3) * pulse})`,
          boxShadow: `0 20px 70px ${C.rose}88`,
        }}
      >
        {cta}
      </div>
      <div
        style={{
          marginTop: 40,
          fontFamily: SANS,
          fontWeight: 600,
          fontSize: 44,
          color: C.roseSoft,
          opacity: c,
        }}
      >
        {url}
      </div>
    </AbsoluteFill>
  )
}

/* -------------------------------------------------------------------- bits */

export function Tick({ size = 44, color = C.leaf }: { size?: number; color?: string }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: color,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none">
        <path d="M4 12.5l5 5L20 6.5" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )
}
