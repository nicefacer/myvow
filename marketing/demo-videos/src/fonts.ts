import '@fontsource/inter/400.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/800.css'
import '@fontsource/playfair-display/600.css'
import '@fontsource/playfair-display/700.css'
import '@fontsource/playfair-display/600-italic.css'
import { continueRender, delayRender } from 'remotion'

// Hold every frame until the brand fonts are in, so no frame renders in a fallback face.
const handle = delayRender('Loading fonts')
Promise.all([
  document.fonts.load('400 40px Inter'),
  document.fonts.load('600 40px Inter'),
  document.fonts.load('800 40px Inter'),
  document.fonts.load('600 40px "Playfair Display"'),
  document.fonts.load('700 40px "Playfair Display"'),
  document.fonts.load('italic 600 40px "Playfair Display"'),
])
  .catch(() => undefined)
  .then(() => continueRender(handle))
