'use client'

import { useState } from 'react'
import { LiveKitRoom, VideoConference } from '@livekit/components-react'
import '@livekit/components-styles'
import { Button } from '@/components/ui/button'

/**
 * The live prayer room. Rendered only after the token route returned
 * { url, token }, and loaded lazily by the hub, so none of the LiveKit client
 * ships with the circle page until someone actually joins.
 */
export default function LiveRoom({ url, token, onLeave }: { url: string; token: string; onLeave: () => void }) {
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="space-y-3" data-testid="live-room">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-700">You are in the live prayer session.</p>
        <Button size="sm" variant="outline" onClick={onLeave}>
          Leave
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div data-lk-theme="default" style={{ height: '70dvh', minHeight: 320 }} className="rounded-lg overflow-hidden">
        <LiveKitRoom
          serverUrl={url}
          token={token}
          connect
          video={false}
          audio
          onDisconnected={onLeave}
          onError={() => setError('We could not connect to the live session. Please leave and try again.')}
        >
          <VideoConference />
        </LiveKitRoom>
      </div>
    </div>
  )
}
