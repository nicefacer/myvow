/**
 * Render the demo videos to out/<id>.mp4.
 *
 *   node render.mjs                 all three
 *   node render.mjs chatrestore     one
 *   node render.mjs plans --still=120   a single frame, as out/plans-120.png
 *
 * CHROME points at a Chrome headless shell; leave it unset to let Remotion
 * download its own. The rings are WebGL, so the renderer needs a GL backend: software ANGLE (swangle) by default, which works
 * without a GPU. On a machine with one, REMOTION_GL=angle is faster.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundle } from '@remotion/bundler'
import { renderMedia, renderStill, selectComposition } from '@remotion/renderer'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const still = args.find((a) => a.startsWith('--still='))?.split('=')[1]
const ids = args.filter((a) => !a.startsWith('--'))
const wanted = ids.length ? ids : ['chatrestore', 'coaches', 'plans']

const browserExecutable = process.env.CHROME || undefined
const chromiumOptions = { gl: process.env.REMOTION_GL || 'swangle' }

const serveUrl = await bundle({ entryPoint: path.join(here, 'src/index.ts'), publicDir: path.join(here, 'public') })

for (const id of wanted) {
  const composition = await selectComposition({ serveUrl, id, browserExecutable, chromiumOptions })
  const seconds = (composition.durationInFrames / composition.fps).toFixed(1)
  if (still) {
    for (const f of still.split(',')) {
      const output = path.join(here, 'out', `${id}-${f}.png`)
      await renderStill({ composition, serveUrl, output, frame: Number(f), browserExecutable, chromiumOptions, scale: 0.5 })
      console.log('still', output)
    }
    continue
  }
  const outputLocation = path.join(here, 'out', `${id}.mp4`)
  console.log(`rendering ${id}: ${seconds}s`)
  let last = 0
  await renderMedia({
    composition,
    serveUrl,
    codec: 'h264',
    crf: 21,
    audioCodec: 'aac',
    outputLocation,
    browserExecutable,
    chromiumOptions,
    onProgress: ({ progress }) => {
      const pct = Math.floor(progress * 10) * 10
      if (pct > last) {
        last = pct
        console.log(`  ${id} ${pct}%`)
      }
    },
  })
  console.log('done', outputLocation)
}
