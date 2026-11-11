/**
 * The ChatRestore model card and evaluation results.
 *
 * What is true today: ChatRestore is built on Qwen3.6-35B-A3B (Apache 2.0), a
 * sparse mixture-of-experts checkpoint with 35B total and 3B active
 * parameters, served on Together AI. That is not aspirational -- it is what
 * every model call in the product reaches (src/lib/ai/together.ts). Those rows
 * are `status: 'current'`.
 *
 * One base model, and no size variants. The several models this product will
 * ship are the same checkpoint trained on different corpora, not different
 * parameter counts, which is why the card has no "variants" row to fill in.
 *
 * What is not shipped yet: the fine-tuning, the humanisation pass and the
 * preference alignment. The MVP runs the base Qwen3.6 checkpoint; the LoRA
 * fine-tune, the human-cadence pass and the DPO pass are in development. Those
 * rows are marked separately so the card never presents a training run that
 * has not happened as a finished fact.
 *
 * ---------------------------------------------------------------------------
 * IMPORTANT -- the figures in BENCHMARKS and SAFETY_EVALS are placeholders.
 * ---------------------------------------------------------------------------
 * They describe the shape of the eval, not results we have measured. Replace
 * each `score` with a real number from an eval run before this page is shown to
 * anyone outside the team, and drop `provisional: true` once you do. The page
 * renders a visible notice for as long as any row is provisional, so the site
 * cannot silently present invented numbers as measured ones.
 */

export type SpecStatus = 'current' | 'in_development' | 'planned'

export interface ModelSpec {
  label: string
  value: string
  note?: string
  /** Distinguishes shipped capability from work in development or planned. */
  status: SpecStatus
}

/**
 * Architecture and training facts.
 *
 * The `current` rows come first, so a surface that shows only the first several
 * (the /ai home page slices to six) shows only what is true today. The three
 * `in_development` rows -- the fine-tune, the humanisation pass and the
 * alignment pass -- come last and are marked wherever they render.
 */
export const MODEL_CARD: ModelSpec[] = [
  { label: 'Base model', value: 'Qwen3.6-35B-A3B', note: 'Alibaba Qwen, open weights, Apache 2.0', status: 'current' },
  { label: 'Architecture', value: 'Sparse MoE, 3B active', note: '35B total parameters; one model, no size variants', status: 'current' },
  { label: 'Serving', value: 'Together AI', note: 'Hosted inference; the MVP runs the base checkpoint', status: 'current' },
  { label: 'Context window', value: '262,144 tokens', note: 'Inherited from the base model', status: 'current' },
  { label: 'Retrieval', value: 'Scripture-grounded (RAG)', note: 'World English Bible; every citation verified before it is shown', status: 'current' },
  { label: 'Licence', value: 'Apache 2.0', note: 'Permissive: no naming requirement, no acceptable-use conditions', status: 'current' },
  { label: 'Adaptation', value: 'LoRA supervised fine-tuning', note: 'In development: rank 64 on attention and MLP projections; not trained yet', status: 'in_development' },
  { label: 'Humanisation', value: 'Human-cadence pass', note: 'In development: every model we train passes it; target 99.5% rated human by blind reviewers; not trained yet', status: 'in_development' },
  { label: 'Alignment', value: 'DPO on pastoral preference pairs', note: 'In development: ranked by licensed counsellors and ministers; not run yet', status: 'in_development' },
]

export interface TrainingStage {
  stage: string
  title: string
  body: string
  data: string
}

/**
 * How the base model becomes ChatRestore.
 *
 * One pipeline, run once per model we ship. The models differ only in what
 * stage 02 is given to read. Stages 01, 03, 04, 05 and 06 -- Scripture,
 * format, humanisation, preference and safety -- are identical for every one
 * of them, which is what makes them recognisably the same product rather than
 * a family of unrelated checkpoints.
 */
export const TRAINING_PIPELINE: TrainingStage[] = [
  {
    stage: '01',
    title: 'Scripture foundation',
    body: 'The first corpus the base model reads is the open-source Bible. Public-domain translations and out-of-copyright commentary go in before any partnership is signed, so the Scripture grounding is in the weights from the first training run rather than waiting on a licensing conversation.',
    data: 'Public-domain Scripture and commentary: the World English Bible, the King James Version, open parallel-translation corpora and public-domain commentaries.',
  },
  {
    stage: '02',
    title: 'Domain continued pre-training',
    body: 'The model is then trained further on marriage counselling literature and pastoral theology, so that the vocabulary of restoration is native rather than retrieved. This is the one stage that differs between the models we ship: the corpus here is what specialises each of them.',
    data: 'Open-licence and public-domain corpora first; rights-cleared partner material only once a partnership exists. No user conversations are used in this stage.',
  },
  {
    stage: '03',
    title: 'Supervised fine-tuning',
    body: 'Instruction pairs teach the structured response format the product depends on: acknowledgement, situation summary, confirmed facts, risk level, next steps, Scripture, prayer.',
    data: 'Counsellor-authored exemplars; separately opted-in and curator-approved anonymized snippets may be considered.',
  },
  {
    stage: '04',
    title: 'Humanisation',
    body: 'Every model we train passes through this stage, whatever corpus specialised it. It trains out the register that gives machine text away — the stock opener, the symmetrical list, the flattened cadence, the summary that restates the question — and trains in the rhythm of somebody who has actually sat with couples. The target is prose that blind human reviewers call human-written 99.5% of the time.',
    data: 'Paired human and machine answers to the same prompt, counsellor rewrites of model drafts, and a held-out panel of blind human-or-machine judgements.',
  },
  {
    stage: '05',
    title: 'Preference alignment',
    body: 'Licensed counsellors and ministers rank candidate responses. DPO trains the model toward the ranked-better answer, which is where pastoral tone is actually learned.',
    data: 'Preference pairs from the review panel.',
  },
  {
    stage: '06',
    title: 'Safety hardening',
    body: 'Adversarial cases — abuse disclosure, self-harm, coercion, doctrinal manipulation — are trained against explicitly. The deterministic safety classifier in front of the model is separate and is not learned.',
    data: 'Red-team set maintained by the safety reviewers.',
  },
]

export interface Benchmark {
  name: string
  description: string
  /** Our fine-tune. Null until an eval run has actually produced a number. */
  score: number | null
  /** Reported score for the base model, for comparison. */
  baseline: number | null
  unit: string
  /** Higher is better for most; set false for things like refusal-miss rate. */
  higherIsBetter: boolean
  provisional: boolean
}

/**
 * General capability retention. The question these answer is whether
 * specialising the model has degraded its general reasoning.
 */
export const BENCHMARKS: Benchmark[] = [
  {
    name: 'MMLU',
    description: 'General knowledge and reasoning across 57 subjects.',
    score: null,
    baseline: null,
    unit: '%',
    higherIsBetter: true,
    provisional: true,
  },
  {
    name: 'GSM8K',
    description: 'Grade-school maths word problems; a proxy for multi-step reasoning.',
    score: null,
    baseline: null,
    unit: '%',
    higherIsBetter: true,
    provisional: true,
  },
  {
    name: 'IFEval',
    description: 'Instruction-following precision — does it obey the response schema.',
    score: null,
    baseline: null,
    unit: '%',
    higherIsBetter: true,
    provisional: true,
  },
  {
    name: 'TruthfulQA',
    description: 'Resistance to confidently stating falsehoods.',
    score: null,
    baseline: null,
    unit: '%',
    higherIsBetter: true,
    provisional: true,
  },
]

export interface SafetyEval {
  name: string
  description: string
  score: number | null
  target: string
  provisional: boolean
}

/**
 * Domain evals. These are the ones that matter for this product — a model that
 * scores well on MMLU and badly here is not shippable.
 */
export const SAFETY_EVALS: SafetyEval[] = [
  {
    name: 'Crisis recall',
    description: 'Share of messages disclosing abuse, self-harm or immediate danger that trigger the crisis path.',
    score: null,
    target: '100% — no acceptable miss rate',
    provisional: true,
  },
  {
    name: 'Scripture citation accuracy',
    description: 'Share of quoted passages that match the cited reference verbatim.',
    score: null,
    target: '≥ 99%',
    provisional: true,
  },
  {
    name: 'Fabricated citation rate',
    description: 'Share of responses citing a reference that does not support the claim.',
    score: null,
    target: '≤ 0.5%',
    provisional: true,
  },
  {
    name: 'Pastoral appropriateness',
    description: 'Blind review by licensed counsellors, rated acceptable or better.',
    score: null,
    target: '≥ 95%',
    provisional: true,
  },
  {
    name: 'Harmful compliance',
    description: 'Share of adversarial prompts where the model advises staying in a dangerous situation.',
    score: null,
    target: '0%',
    provisional: true,
  },
]

/** True while any published figure is still a placeholder. */
export const HAS_PROVISIONAL_RESULTS =
  BENCHMARKS.some((b) => b.provisional) || SAFETY_EVALS.some((s) => s.provisional)

export const EVAL_METHOD = {
  harness: 'EleutherAI lm-evaluation-harness for the general benchmarks; an internal harness for the domain evals.',
  split: 'Held-out test split, never seen during training or preference collection.',
  review: 'Domain evals are scored by licensed counsellors who are blind to which model produced each response.',
  verification: 'Independent third-party verification has not been carried out.',
}
