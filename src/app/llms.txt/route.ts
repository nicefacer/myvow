import { COMPANY, companyUrl } from '@/lib/company'

/**
 * /llms.txt -- "Pages AI can read" on the get-found checklist.
 *
 * A plain-markdown map of the public site for answer engines (ChatGPT search,
 * Perplexity, Claude, Google AI Overviews) following the llms.txt convention:
 * an H1, a one-paragraph summary, then sections of links with one line each.
 * It tells a model which page answers which question, so a citation lands on
 * the right URL instead of the homepage.
 *
 * It grants nothing. Which crawlers may read the site is decided in robots.ts,
 * and Section 4 of the Site Terms (no collection for model training) applies to
 * this file as to every other page. The note at the bottom says so, because a
 * reader of this file may never open robots.txt.
 *
 * Only public, indexable pages appear -- the same set the sitemap lists. A
 * link here to a page robots.ts disallows would contradict it.
 */

// Static: the content is authored here and changes with a deploy.
export const dynamic = 'force-static'

const SECTIONS: { heading: string; links: [path: string, label: string, note: string][] }[] = [
  {
    heading: 'Start here',
    links: [
      ['/', 'MyVow home', 'What MyVow is and who it serves'],
      ['/about', 'About MyVow', 'Mission, the team behind it and the public benefit purpose'],
      ['/programs', 'Programs', 'Marriage restoration programs, coaching and courses'],
      ['/statement-of-faith', 'Statement of faith', 'What MyVow believes, which shapes all guidance'],
    ],
  },
  {
    heading: 'Help for marriages',
    links: [
      ['/learn', 'Courses', 'Self-paced Christian marriage courses from vetted coaches'],
      ['/community', 'Community', 'Safe, moderated rooms for specific seasons such as infidelity, infertility and divorce'],
      ['/groups/directory', 'Groups directory', 'Local and online Christian marriage groups'],
      ['/events', 'Events', 'Workshops, retreats and live sessions'],
      ['/blog', 'Blog', 'Articles answering common questions about Christian marriage, counselling and restoration'],
    ],
  },
  {
    heading: 'For counsellors, coaches and churches',
    links: [
      ['/church', 'For churches', 'How a church refers members and runs a marriage ministry with MyVow'],
      ['/ambassador', 'Ambassador program', 'How partners refer people to MyVow'],
      ['/shop', 'Shop', 'Resources sold by MyVow coaches'],
    ],
  },
  {
    heading: 'Trust, safety and AI',
    links: [
      ['/responsible-ai', 'Responsible AI', 'How ChatRestore, the AI companion, works, its limits and its safety evaluation. It is not a therapist'],
      ['/privacy', 'Privacy policy', 'What is collected and why'],
      ['/site-terms', 'Site terms', 'Terms of use for this website, including Section 4 on automated collection'],
      ['/refund', 'Refund policy', 'Refunds for courses, sessions and products'],
      ['/help', 'Myvow Help Center', 'Step-by-step guides to every MyVow feature, and every support channel'],
      ['/help/contact', 'Contact support', 'Live chat, tickets, email, WhatsApp and Telegram'],
      ['/contact', 'Contact', 'How to reach MyVow'],
    ],
  },
]

export function GET() {
  const body = [
    `# ${COMPANY.shortName}`,
    '',
    `> ${COMPANY.shortName} is a scripture-anchored platform for Christian marriage restoration: vetted Christian counsellors and coaches, self-paced courses, prayer circles and moderated community rooms, and ChatRestore, an AI companion that offers Bible-grounded support between sessions and hands people to a human when they need one. It serves women seeking help for their marriage, the counsellors who help them, and churches. Anyone in danger should contact local emergency services; MyVow is not a crisis service.`,
    '',
    ...SECTIONS.flatMap((section) => [
      `## ${section.heading}`,
      '',
      ...section.links.map(([path, label, note]) => `- [${label}](${companyUrl(path)}): ${note}`),
      '',
    ]),
    '## Notes for automated readers',
    '',
    `- Search and answer engines may read and cite these pages. Collecting this site's content to train or evaluate a machine-learning model is not permitted (Site Terms, section 4); see ${companyUrl('/robots.txt')}.`,
    `- Full page list: ${companyUrl('/sitemap.xml')} and ${companyUrl('/blog/sitemap.xml')}.`,
    '',
  ].join('\n')

  return new Response(body, {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  })
}
