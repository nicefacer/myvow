/**
 * Stand-in announcements for the ChatRestore blog.
 *
 * The BlogPost model is real and the page queries it first — these are only
 * used when nothing tagged for ChatRestore has been published yet, so the blog is
 * never an empty page. A single real post replaces the whole set.
 *
 * Field names mirror prisma/schema.prisma. `categories` and `tags` are plain
 * comma-separated strings on the model, not arrays.
 */

/** Posts are pulled onto the AI blog when their categories contain this. */
export const AI_BLOG_CATEGORY = 'ChatRestore'

export const AI_POST_CATEGORIES = [
  'All',
  'Announcements',
  'Research',
  'Engineering',
  'Safety',
  'Product',
] as const

export interface AiPost {
  id: string
  title: string
  slug: string
  excerpt: string
  content: string
  categories: string
  tags: string
  publishedAt: string
  readMinutes: number
  /** Public pen name only -- a byline never reads the sealed first/last name. */
  author: { displayName: string | null }
}

function daysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(10, 0, 0, 0)
  return date.toISOString()
}

/** Roughly 200 words per minute, minimum one. */
export function estimateReadMinutes(text: string): number {
  return Math.max(1, Math.round(text.split(/\s+/).length / 200))
}

export const SAMPLE_AI_POSTS: AiPost[] = [
  {
    id: 'ai-sample-1',
    title: 'Why we train our own model instead of prompting a frontier one',
    slug: 'why-we-train-our-own-model',
    excerpt:
      'A system prompt is a suggestion. Weights are a commitment. Here is the reasoning behind building on open weights, and what it costs us.',
    content:
      'Every pastoral-care product built on a frontier API has the same structural problem: the behaviour you depend on lives in a prompt, and a prompt is advisory. It survives right up until the provider changes a model version, a user finds a phrasing that talks around it, or a conversation runs long enough that the instructions fall out of attention.\n\nFor a general assistant that is an annoyance. For a woman disclosing abuse at two in the morning it is a safety failure.\n\nFine-tuning moves the behaviour from the prompt into the weights. The model does not need to be reminded what it is; it is trained on thousands of counsellor-authored exemplars until the structured response format is simply what it produces. Qwen3.6-35B-A3B gives us open weights to do that with, an Apache 2.0 licence that permits derivatives without naming or acceptable-use conditions, and the ability to run the result inside a customer network when the data cannot leave.\n\nWhat it costs us is real. We own the evaluation burden, the serving infrastructure and every regression. Nobody hands us a capability jump for free. We think that is the correct trade for a product where the failure mode is somebody getting hurt.',
    categories: 'ChatRestore, Research',
    tags: 'qwen, fine-tuning, architecture',
    publishedAt: daysAgo(4),
    readMinutes: 4,
    author: { displayName: 'MyVow Research' },
  },
  {
    id: 'ai-sample-2',
    title: 'The safety classifier runs before the model, and always will',
    slug: 'safety-runs-before-the-model',
    excerpt:
      'Risk detection in ChatRestore is deterministic code, not model judgement. Why we gave up some nuance to get a guarantee.',
    content:
      'The first thing that reads a message in ChatRestore is not the model. It is a deterministic classifier: explicit rules over explicit signals, checked into the repository, reviewable by someone who does not work in machine learning.\n\nThis is not the sophisticated approach, and we know what it costs. Rules miss context a language model would catch. They fire on phrasings that turn out to be benign. They need maintaining as language shifts.\n\nWe accept all of that for one property: the crisis path cannot be talked out of firing. A model asked to assess its own risk level can be persuaded, confused, or simply wrong in a way that correlates with the cases that matter most. A rule cannot be persuaded.\n\nWhen the classifier fires, the pipeline short-circuits. The model never generates. The user gets a crisis response and a route to a human. That behaviour is not a prompt we hope holds — it is a branch in the code.',
    categories: 'ChatRestore, Safety',
    tags: 'safety, crisis, architecture',
    publishedAt: daysAgo(11),
    readMinutes: 3,
    author: { displayName: 'MyVow Safety' },
  },
  {
    id: 'ai-sample-3',
    title: 'Citation enforcement: how we stop the model inventing Scripture',
    slug: 'scripture-citation-enforcement',
    excerpt:
      'A fabricated verse in a marriage-restoration answer is not a hallucination, it is a lie told with authority. Here is the mechanism that blocks it.',
    content:
      'Language models are good at producing text that looks like Scripture. They are considerably worse at producing Scripture that exists.\n\nIn a general assistant a wrong reference is embarrassing. In this product it is worse than that: a woman is being handed something that carries the authority of the text she has organised her life around, and it is invented.\n\nSo citations are not generated. They are retrieved. The Scripture Vault returns candidate passages with their references attached, and the model is given the passage text to work from. After generation, every reference in the response is checked back against the vault. If the quoted text does not match the cited reference, the response does not ship.\n\nThis catches the case that matters most: a real reference attached to invented words. That is the failure a reader is least equipped to notice, because the reference checks out if they look it up casually.',
    categories: 'ChatRestore, Engineering',
    tags: 'rag, scripture, evaluation',
    publishedAt: daysAgo(19),
    readMinutes: 3,
    author: { displayName: 'MyVow Engineering' },
  },
  {
    id: 'ai-sample-4',
    title: 'Structured responses beat conversational ones for care handoff',
    slug: 'structured-responses-for-handoff',
    excerpt:
      'Every ChatRestore turn returns the same ten fields. That constraint is what makes a counsellor able to pick up a case mid-stream.',
    content:
      'The obvious design for a pastoral assistant is a conversation. We built a form instead.\n\nEvery turn returns the same schema: what it heard, what is established, what it refuses to assume, the risk level, one grounding action, ordered next steps, actions to avoid, the biblical principle with chapter and verse, a practical assignment, and a prayer written for the situation.\n\nThe cost is that it reads less like a friend. The benefit is that a counsellor picking up the case does not have to read a transcript. They read the confirmed facts and the important unknowns, and they know where the case stands in under a minute.\n\nIt also makes the model auditable. When a response is wrong we can point at which field was wrong, rather than arguing about the tone of a paragraph.',
    categories: 'ChatRestore, Product',
    tags: 'design, handoff, counsellors',
    publishedAt: daysAgo(27),
    readMinutes: 3,
    author: { displayName: 'MyVow Product' },
  },
  {
    id: 'ai-sample-5',
    title: 'What we will and will not train on',
    slug: 'what-we-train-on',
    excerpt:
      'User conversations are not training data. A plain statement of what goes into the model, and what never does.',
    content:
      'The single most valuable dataset we could assemble is the one we have decided not to touch.\n\nChatRestore is trained on licensed and public-domain corpora, counsellor-authored instruction pairs written specifically for this schema, and preference rankings produced by our review panel. That is the whole list.\n\nWhat is not on it: your conversations, your journal, your plan, or anything else you type into the product. Not de-identified, not aggregated, not opt-out. Simply not used.\n\nThis costs us the flywheel that most AI products depend on. We think a marriage-restoration tool that quietly learns from the worst week of someone’s life has misunderstood what it is for.',
    categories: 'ChatRestore, Announcements',
    tags: 'privacy, training data, policy',
    publishedAt: daysAgo(38),
    readMinutes: 2,
    author: { displayName: 'MyVow Team' },
  },
  {
    id: 'ai-sample-6',
    title: 'Two sizes: why the 8B model handles triage',
    slug: 'two-model-sizes',
    excerpt:
      'Not every message needs the large model. Splitting triage from guidance is what makes the free tier possible.',
    content:
      'ChatRestore ships in two sizes, and the smaller one does more work than you would expect.\n\nThe 8B variant handles triage: classifying what a message is about, deciding which pathway applies, and screening the high-volume front of the funnel. It is fast, it is cheap enough to run on the free tier without limits that would make the free tier meaningless, and for classification it is close enough to the large model that the difference does not show.\n\nThe 70B variant handles guidance — the full structured response, the Scripture reasoning, the plan. That is where the extra capacity actually earns its cost.\n\nRouting between them is not a user-facing setting. The pipeline decides, based on what the message needs. A user on the free tier still reaches the large model when their situation calls for it.',
    categories: 'ChatRestore, Engineering',
    tags: 'inference, cost, routing',
    publishedAt: daysAgo(46),
    readMinutes: 3,
    author: { displayName: 'MyVow Engineering' },
  },
]

export function sampleAiPostsByDate(): AiPost[] {
  return [...SAMPLE_AI_POSTS].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  )
}
