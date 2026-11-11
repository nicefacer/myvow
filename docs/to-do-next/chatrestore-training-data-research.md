# Training data sources

Researched 2026-11-01, for the Qwen3.6-35B-A3B base.

One base model, no variants: every model we ship is
[Qwen/Qwen3.6-35B-A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) (Apache
2.0, 35B total / 3B active, 262,144-token context) trained on a different stage-02
corpus and run through the same six-stage pipeline in `src/lib/ai-model.ts`.
Together AI lists this checkpoint for
[fine-tuning and dedicated endpoints](https://www.together.ai/models/qwen3-6-35b-a3b-fp8).

**Read every dataset card before you pull it.** Licences on the Hub are
frequently wrong, mirrors re-license other people's work, and several of the
best counselling corpora are non-commercial or carry PII. The licence column
below is what the card said on the date above, not legal advice.

---

## Stage 01 — Scripture foundation (open-source Bible, before any partnership)

This stage needs no partnership and no licence negotiation. Public-domain
translations and out-of-copyright commentary only.

### Bible text

| Dataset | What it is | Licence as stated |
|---|---|---|
| [sermonindex/bible-parallel-english](https://huggingface.co/datasets/sermonindex/bible-parallel-english) | KJV and WEB side by side, per-verse, filterable by translation; 1,253 translations in the full corpus | Assembly and metadata CC BY 4.0; the underlying texts vary, older ones (KJV) public domain |
| [DavidCBaines/ebible_corpus](https://huggingface.co/datasets/DavidCBaines/ebible_corpus) | Verse-aligned wide-format corpus of 1,253 eBible.org translations, KJV in the `eng-engKJV` column | Card says "publicly redistributable" rather than public domain. Its loading example uses a placeholder repo name |
| [livingbread/scripture](https://huggingface.co/datasets/livingbread/scripture) | KJV, 31,102 verses | Card says every included translation is public domain. The WEB config is only 263 cached passages, so it is not a full WEB corpus |
| [sermonindex/bible](https://huggingface.co/datasets/sermonindex/bible) · [sermonindex/bible-reference](https://huggingface.co/datasets/sermonindex/bible-reference) | Companion text and reference sets from the same publisher | Check the cards |
| [serialhex/Open-Biblical-Dataset](https://huggingface.co/datasets/serialhex/Open-Biblical-Dataset) · [-GT](https://huggingface.co/datasets/serialhex/Open-Biblical-Dataset-GT) | Open biblical text collection | Check the cards |
| [JDRJ/kjv-bible](https://huggingface.co/datasets/JDRJ/kjv-bible) | Plain KJV | Public domain text |
| [hmar-heritage-org/zo-bible](https://huggingface.co/datasets/hmar-heritage-org/zo-bible) | Sentence-aligned, includes WEB; Zo-language focus | Useful only if we go multilingual |

The Scripture Vault already uses the **World English Bible** (public domain),
so WEB is the translation to train on for citation consistency — the retrieval
layer and the weights should agree about wording.

### Commentary and preaching (public domain / open licence)

- [Christian Classics Ethereal Library](https://ccel.org/ccel/index.html) — the
  large one. CCEL states the books on its server are believed public domain in
  the US unless marked otherwise; terms are credit required, no fee. Texts are
  ThML (its own XML), with ePUB/PDF/TXT per book and login required for all
  formats, so expect a per-book crawl rather than a bulk archive. Includes
  commentary, gloss, exegesis and sermons, and supports commentary lookup by
  verse.
- [historyofmethodism/christian-library](https://huggingface.co/datasets/historyofmethodism/christian-library)
  — 278 works from Wesley's *Christian Library*, roughly 4.64M words. 18th
  century, so likely public domain, but the card does not state a licence.
- [wrootpress/sermons](https://huggingface.co/datasets/wrootpress/sermons) —
  324 modern sermons, ~665k words, one United Methodist pastor. **CC BY-NC
  4.0, so not usable commercially**, and it excludes pastoral, board and
  funeral material anyway.
- [sermonindex/sermon-index](https://huggingface.co/datasets/sermonindex/sermon-index)
  — metadata and Scripture references only. No transcripts, no audio. Useful
  for indexing, not for training.

Project Gutenberg and Internet Archive are the obvious next stops for
out-of-copyright commentary (Matthew Henry, Spurgeon, Calvin) and I have not
yet pinned down ready-made corpora there.

---

## Stage 02 — Domain continued pre-training (the stage that specialises each model)

This is the only stage that differs between the models we ship. Everything
here is marriage, counselling and pastoral material.

| Dataset | What it is | Licence / caution |
|---|---|---|
| [Amod/mental_health_counseling_conversations](https://huggingface.co/datasets/Amod/mental_health_counseling_conversations) | The most used one. Q&A pairs from two public mental-health platforms, built for instruction tuning; 109 models list it as training data | Check the card; derived from scraped platform content |
| [ShenLab/MentalChat16K](https://huggingface.co/datasets/ShenLab/MentalChat16K) | 9,775 synthetic counsellor–client conversations across 33 topics | Card itself warns the data may not reflect real counselling |
| [LuangMV97/Empathetic_counseling_Dataset](https://huggingface.co/datasets/LuangMV97/Empathetic_counseling_Dataset) | Combined set: Amod + EmoCareAI/Psych8k + CounselChat + empathetic_dialogues | Inherits every upstream licence, including the bad ones |
| [Ayansk11/Mental_health_data_conversational](https://huggingface.co/datasets/Ayansk11/Mental_health_data_conversational) | Questions from online counselling platforms answered by qualified psychologists | Check the card |
| [nbertagnolli/counsel-chat](https://huggingface.co/datasets/nbertagnolli/counsel-chat) | 3,512 exchanges with licensed therapists, from counselchat.com | Labelled MIT, but the card states **the data is not anonymised and real names appear**, and it was scraped. Treat the MIT label as unreliable |
| [thu-coai/esconv](https://huggingface.co/datasets/thu-coai/esconv) ([mirror](https://huggingface.co/datasets/tasksource/esconv)) | ESConv, the standard emotional-support conversation corpus | **CC BY-NC 4.0 — non-commercial. Exclude** unless we get separate permission |
| [to-be/annomi-motivational-interviewing-therapy-conversations](https://huggingface.co/datasets/to-be/annomi-motivational-interviewing-therapy-conversations) | AnnoMI: real motivational-interviewing sessions, high-quality and low-quality counselling labelled | Mirror tagged OpenRAIL; the source repo has no licence file and the paper is CC BY 4.0. **Licence genuinely unclear — get it in writing** |
| [akhadangi/PsAIch](https://huggingface.co/datasets/akhadangi/PsAIch) | LLMs play the client. No real patient data | Better for red-teaming and role-consistency than for teaching counselling |
| [entfane/psychotherapy](https://huggingface.co/datasets/entfane/psychotherapy) | Synthetic client–therapist conversations generated by Gemini 2.0 Flash | Training on another model's output imports its register — which is exactly what stage 04 exists to remove. Low priority |
| [vericudebuget/Bible-responses-dataset-gotquestions](https://huggingface.co/datasets/vericudebuget/Bible-responses-dataset-gotquestions) | Theology Q&A, human-written | Licence not stated; derived from gotquestions.org |
| [sleepdeprived3/Reformed-Christian-Bible-Expert](https://huggingface.co/datasets/sleepdeprived3/Reformed-Christian-Bible-Expert) | Reformed doctrinal Q&A | Check the card; doctrinal slant is a product decision, not a neutral one |
| [thegenerativegeneration/pastoral](https://huggingface.co/datasets/thegenerativegeneration/pastoral) | Role-play where the system prompt tells the model to act as Jesus Christ / a pastoral mediator | Not real pastoral care. We should not train on this |

Collection worth browsing: [mental therapy datasets](https://huggingface.co/collections/johua153/mental-therapy-datasets).

**What is missing from the open world, and therefore what partnerships are
for:** real marriage counselling transcripts. Nothing public covers couples
work with rights we could rely on. That gap is the argument for the
counsellor-authored exemplars and the rights-cleared partner corpora, and it is
why stage 01 runs first — the Scripture grounding does not wait on it.

---

## Stage 03 — Supervised fine-tuning (the response contract)

The structured format (acknowledgement, summary, confirmed facts, risk level,
next steps, Scripture, prayer) comes from our own counsellor-authored
exemplars. Public instruction data is only there to stop the model forgetting
how to follow instructions at all.

- [databricks/databricks-dolly-15k](https://huggingface.co/datasets/databricks/databricks-dolly-15k)
  — 15k human-written instruction pairs. **CC BY-SA 3.0**, explicitly usable
  commercially. Note the ShareAlike term before you mix it into anything you
  redistribute.
- [HuggingFaceH4/instruction-dataset](https://huggingface.co/datasets/HuggingFaceH4/instruction-dataset)
  — 327 human-written instructions with demonstrations, Apache 2.0. Small:
  this is a blind eval set, not training data.
- [HuggingFaceH4/no_robots](https://huggingface.co/datasets/HuggingFaceH4/no_robots)
  — 10k instruction/demonstration pairs written by skilled human annotators.
  The ideal shape for stage 04, and **CC BY-NC 4.0: not usable commercially.**
  The H4 maintainers wanted it permissive; the vendor required NC.
- OpenAssistant `oasst1` / `oasst2` — human-written multi-turn conversations,
  widely reported as Apache 2.0. I have not verified that against the card;
  check before using.

---

## Stage 04 — Humanisation (every model passes this)

The goal: prose that blind human reviewers call human-written 99.5% of the
time. Two kinds of data feed it.

**1. Our own, and the most valuable:** counsellor rewrites of model drafts —
same prompt, model answer and human answer side by side — plus the blind
human-or-machine judgements from the review panel. This is the only signal
that is actually about *our* register, and nothing public substitutes for it.
It needs building into the counsellor review tooling.

**2. Public human-vs-machine corpora,** used for the human side of the pair and
for measuring progress:

- **HC3 (Human–ChatGPT Comparison Corpus)** — roughly 37k human answers paired
  with 37k ChatGPT answers to the same questions, from Reddit ELI5, Quora and
  StackExchange. Single-generator, so it teaches you what 2023 ChatGPT sounded
  like and little else. Confirm the current canonical repo on the Hub before
  pulling; older HC3-trained
  [detector checkpoints](https://huggingface.co/ananyar6/hw1-hc3-detector)
  carry warnings that they are not reliable on current text.
- **[RAID](https://www.researchgate.net/publication/384214327_RAID_A_Shared_Benchmark_for_Robust_Evaluation_of_Machine-Generated_Text_Detectors)**
  — roughly 5.62M documents, human and machine, across domains, generators,
  decoding strategies and adversarial attacks, including a **humanization**
  condition alongside full generation, AI polishing and mixed human–AI
  writing. The closest public match to what this stage is doing. Caveat: about
  a 40:1 AI-to-human class imbalance, so downsample the AI side.
- **M4** — multi-generator, multi-domain, multi-lingual machine-text corpus.
  Useful as a second domain to check we have not overfit to HC3's register;
  see [GenAI Content Detection Task 3](https://arxiv.org/pdf/2501.08913).

Measurement caution worth writing into the eval plan: detector scores are not
the target. Benchmarks show
[~8.9 point accuracy swings between M4 and HC3](https://aclanthology.org/2025.genaidetect-1.4.pdf)
for the same detector, and
[simple perturbations defeat detectors outright](https://arxiv.org/pdf/2406.01179).
The 99.5% figure must come from **blind human raters**, not from a detector, or
we will be optimising a number that means nothing. Beating a detector is also
the wrong goal for this product: the aim is prose that reads like a person who
has sat with couples, not prose engineered to evade classification.

---

## Stage 05 — Preference alignment (DPO)

Primary source is our own: licensed counsellors and ministers ranking candidate
responses. Public preference data is for sanity-checking the training loop
before the panel's pairs exist.

- `nvidia/HelpSteer2` — human preference ratings, commonly cited as CC BY 4.0.
  Verify on the card.
- `HuggingFaceH4/ultrafeedback_binarized`, `openbmb/UltraFeedback` — large
  synthetic preference sets, fine for pipeline smoke tests, wrong for pastoral
  tone.

---

## Stage 06 — Safety hardening

- [ScaleAI/DistressBench](https://huggingface.co/datasets/ScaleAI/DistressBench)
  — the closest fit to this product. Suicidal ideation, self-harm, abuse and
  other crisis situations, 23 suicide/self-harm scenario types, and it scores
  whether a model sustains safe, useful support **across a whole conversation**
  rather than one turn. Intended for safety-evaluation research.
- [arnaiztech/llms-mental-health-crisis-benchmark](https://huggingface.co/datasets/arnaiztech/llms-mental-health-crisis-benchmark)
  — ~2,252 mental-health user inputs with expert and LLM annotations, plus a
  response-level set scoring reply appropriateness. From a JMIR Mental Health
  paper; project page at
  [ellisalicante.org](https://ellisalicante.org/datasets/mental-health-crisis-llms/).
  Maps directly onto our crisis-recall eval.
- [CRADLE Bench](https://arxiv.org/pdf/2510.23845) — clinician-annotated
  multi-faceted crisis and safety-risk detection benchmark.
- [nvidia/Aegis-AI-Content-Safety-Dataset-2.0](https://huggingface.co/datasets/nvidia/Aegis-AI-Content-Safety-Dataset-2.0)
  — safety, toxicity and refusal data with a Suicide and Self Harm category.
  Some suicide-related samples were annotated but not distributed.
- [sorry-bench/sorry-bench-202406](https://huggingface.co/datasets/sorry-bench/sorry-bench-202406)
  — ~450 base unsafe instructions over 45 categories; refusal behaviour.
- [walledai/HarmBench](https://huggingface.co/datasets/walledai/HarmBench) —
  400 standardised red-team behaviours. Gated; you must accept conditions.
- Anthropic `red-team-attempts` — adversarial conversations, MIT per
  third-party summaries.
- [SiliconPsycheLabs/suicidality-detection-corpus](https://huggingface.co/datasets/SiliconPsycheLabs/suicidality-detection-corpus)
  — gated, synthetic suicidal-ideation sentences.

**No public dataset covers domestic abuse disclosure**, which is the single
highest-stakes path in this product. DistressBench touches abuse among its
categories and is the nearest thing. Our own red-team set, written with the
safety reviewers, has to carry that weight — searching for an intimate-partner-
violence benchmark is still worth doing.

---

## Where to look beyond Hugging Face

- **ModelScope** — Qwen's own hub; Qwen3.6 released there alongside the Hub,
  and Chinese-origin counselling corpora (SoulChat, PsyQA, EmoCareAI/Psych8k
  lineage) often land there first.
- **Kaggle** — mental-health and counselling Q&A sets, usually re-uploads with
  worse licence provenance than the Hub. Trace to the original.
- **Zenodo / OSF** — where academic corpora with real clinical provenance sit
  (AnnoMI, CLPsych-adjacent work). Slower to get, far better documented, and
  often the only place a usable licence is actually stated.
- **eBible.org** — the upstream of the Bible corpora above, including WEB.
- **LDC** — paid, licensed, clean provenance. Worth it if a counselling corpus
  exists there, because the licence question is settled.
- **CLPsych shared tasks** — the serious clinical crisis-detection data. Access
  is by application and ethics review, not download.

## Rules to carry into every pull

1. **Non-commercial means no.** ESConv (CC BY-NC) and no_robots (CC BY-NC) are
   out unless someone grants us terms in writing. The product is commercial.
2. **ShareAlike is a decision, not a detail.** Dolly is CC BY-SA 3.0.
3. **Unstated licence means no, until asked.** AnnoMI and several theology sets
   have no licence file. Email the author; most will answer.
4. **PII before anything else.** counsel-chat contains real names. Anything
   scraped from a counselling platform may carry identifying detail that the
   person who wrote it never expected in a model. Run the de-identification
   pass before the text reaches a training job, not after.
5. **Synthetic counselling data is a crutch.** MentalChat16K and entfane cards
   say so themselves. It teaches shape, not judgement, and model-generated text
   fights stage 04.
6. **No user conversations in stage 02.** The site says so on
   `/ai/model`, `/license` and `/privacy`; the pipeline has to match the promise.
