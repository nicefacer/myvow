import React from 'react'
import { Composition } from 'remotion'
import './fonts'
import { ChatRestoreVideo } from './ChatRestoreVideo'
import { CoachesVideo } from './CoachesVideo'
import { PlansVideo } from './PlansVideo'
import { FPS, HEIGHT, WIDTH, buildTimeline } from './timeline'

export function Root() {
  return (
    <>
      <Composition id="chatrestore" component={ChatRestoreVideo} fps={FPS} width={WIDTH} height={HEIGHT} durationInFrames={buildTimeline('chatrestore').totalFrames} />
      <Composition id="coaches" component={CoachesVideo} fps={FPS} width={WIDTH} height={HEIGHT} durationInFrames={buildTimeline('coaches').totalFrames} />
      <Composition id="plans" component={PlansVideo} fps={FPS} width={WIDTH} height={HEIGHT} durationInFrames={buildTimeline('plans').totalFrames} />
    </>
  )
}
