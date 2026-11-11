import scripts from './scripts.json'
import durations from './durations.json'

export const FPS = 30
export const WIDTH = 1080
export const HEIGHT = 1920
/** Breath between lines, and the hold on the closing card after the last word. */
const GAP_SECONDS = 0.28
const TAIL_SECONDS = 1.3

export type VideoId = keyof typeof scripts

export interface Scene {
  id: string
  caption: string
  /** First frame of the scene. */
  from: number
  /** Length of the scene, including the breath after the line. */
  frames: number
  /** Length of the spoken line alone. */
  voiceFrames: number
  audio: string
}

export interface Timeline {
  video: VideoId
  scenes: Scene[]
  byId: Record<string, Scene>
  totalFrames: number
}

export function buildTimeline(video: VideoId): Timeline {
  const secs = (durations as Record<string, Record<string, number>>)[video] ?? {}
  let cursor = 0
  const list = scripts[video].scenes
  const scenes: Scene[] = list.map((s, i) => {
    const voice = secs[s.id] ?? 3
    const last = i === list.length - 1
    // `hold` keeps a scene on screen longer than its line, for action that needs the time.
    const hold = (s as { hold?: number }).hold ?? 0
    const frames = Math.ceil(Math.max(voice + (last ? TAIL_SECONDS : GAP_SECONDS), hold) * FPS)
    const scene: Scene = {
      id: s.id,
      caption: s.caption,
      from: cursor,
      frames,
      voiceFrames: Math.ceil(voice * FPS),
      audio: `audio/${video}/${s.id}.mp3`,
    }
    cursor += frames
    return scene
  })
  return {
    video,
    scenes,
    byId: Object.fromEntries(scenes.map((s) => [s.id, s])),
    totalFrames: cursor,
  }
}
