import { AccessToken } from 'livekit-server-sdk'

/**
 * LiveKit configuration is read from the environment at call time (never at
 * import), so an unconfigured deployment simply reports "not configured" and
 * every non-live feature keeps working. Callers MUST check
 * isLiveKitConfigured() before calling createAccessToken().
 *
 * The API secret never leaves this module: createAccessToken returns only the
 * signed, short-lived JWT.
 */
export function isLiveKitConfigured(): boolean {
  return Boolean(
    process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET
  )
}

export async function createAccessToken(opts: {
  room: string
  identity: string
  name?: string
  canPublish: boolean
}): Promise<string> {
  const token = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
    identity: opts.identity,
    name: opts.name,
    ttl: '2h',
  })
  token.addGrant({
    roomJoin: true,
    room: opts.room,
    canPublish: opts.canPublish,
    canSubscribe: true,
    canPublishData: true,
  })
  return await token.toJwt()
}
