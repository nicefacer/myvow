export const defaultLocale = 'en'
export const locales = ['en', 'es', 'fr', 'pt'] as const
export type Locale = (typeof locales)[number]

const dictionaries: Record<Locale, () => Promise<Record<string, string>>> = {
  en: () => import('@/locales/en.json').then((m) => m.default),
  es: () => import('@/locales/es.json').then((m) => m.default),
  fr: () => import('@/locales/fr.json').then((m) => m.default),
  pt: () => import('@/locales/pt.json').then((m) => m.default),
}

export async function getDictionary(locale: Locale) {
  return dictionaries[locale]()
}

export function t(dict: Record<string, string>, key: string, replacements?: Record<string, string>) {
  let text = dict[key] ?? key
  if (replacements) {
    for (const [k, v] of Object.entries(replacements)) {
      text = text.replace(`{${k}}`, v)
    }
  }
  return text
}
