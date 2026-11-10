/**
 * ESLint config.
 *
 * Why this is a .js file: package.json overrides `minimatch` to ^11 for a
 * security advisory. minimatch 11 ships only a named export, but
 * eslint-plugin-jsx-a11y 6.x calls `require('minimatch').default`, so its
 * `label-has-associated-control` rule crashed ESLint outright and had to be
 * switched off. Rather than pin an old minimatch for the plugin (re-opening
 * the advisory), this aliases `default` to the named export on the one module
 * instance the plugin loads. It changes nothing for anything else: every other
 * consumer already uses the named export.
 */
const path = require('path')

try {
  const pluginDir = path.dirname(require.resolve('eslint-plugin-jsx-a11y/package.json'))
  const minimatch = require(require.resolve('minimatch', { paths: [pluginDir] }))
  if (typeof minimatch.default !== 'function' && typeof minimatch.minimatch === 'function') {
    minimatch.default = minimatch.minimatch
  }
} catch {
  // If either package is missing, ESLint reports that itself below.
}

module.exports = {
  extends: ['next/core-web-vitals', 'plugin:jsx-a11y/recommended'],
  ignorePatterns: ['node_modules', '.next', '.claude', 'prisma/migrations'],
  rules: {
    'jsx-a11y/aria-role': ['error', { ignoreNonDOM: true }],
    'jsx-a11y/no-autofocus': ['error', { ignoreNonDOM: true }],
    // A labelled scroll region must be focusable so keyboard users can scroll it
    // (axe: scrollable-region-focusable).
    'jsx-a11y/no-noninteractive-tabindex': ['error', { tags: [], roles: ['tabpanel', 'region'], allowExpressionValues: true }],
    // Labels must name their control: by wrapping it, or with htmlFor/id.
    // The design-system field components count as controls.
    'jsx-a11y/label-has-associated-control': [
      'error',
      {
        assert: 'either',
        controlComponents: ['Input', 'Textarea', 'Select', 'SelectTrigger', 'Switch', 'Checkbox'],
        depth: 4,
      },
    ],
    // Member-uploaded video renders through <CaptionedVideo>, which adds its
    // caption track; a bare <video> or <audio> needs a reason in a disable comment.
    'jsx-a11y/media-has-caption': 'error',
  },
}
