# ChatRestore training runbook — Kaggle for training, RunPod for inference

Written 2026-11-06. Companion to `chatrestore-training-data-research.md`, which
says *what* data exists. This file says *what to do, in order*, under a $50 cap.

Tooling choice (my call): Hugging Face Transformers + PEFT + TRL +
bitsandbytes on Kaggle; vLLM on RunPod. Nothing here needs Unsloth, Axolotl
or a paid trainer.

---

## What this run can and cannot deliver

| Stage | Doable now? | Why |
|---|---|---|
| 01 Scripture | **Yes** | WEB is already in the repo; PD commentary is downloadable |
| 02 Domain | **Yes, thin** | Licence-clean counselling text is only ~10–20M tokens, half synthetic. Cheap to run, weak in effect. Partnerships fix this, not GPUs |
| 03 SFT (response contract) | **Yes, once exemplars exist** | Needs ~300–1,000 counsellor-written responses in the app's real JSON schema. That is human work, not downloadable |
| 04 Humanisation | **No** | Needs counsellor rewrites + blind panel judgements. Build the capture tooling now |
| 05 DPO | **Smoke test only** | Needs counsellor rankings. Prove the loop on public data |
| 06 Safety | **Eval yes, training partial** | Public sets are evaluation sets. Training data = your own crisis exemplars |

So the first real deliverable is: **base + one LoRA adapter trained through
01 → 02 → 03, evaluated with the 06 benchmarks, served on RunPod behind the
existing app with no code change.**

---

## Facts from the repo and the model config that shape every step

1. **The model is a hybrid MoE, not a plain transformer.** From
   `Qwen/Qwen3.6-35B-A3B/config.json`: `Qwen3_5MoeForConditionalGeneration`
   (it carries a small vision tower), 40 layers of which 30 are
   `linear_attention` (Gated DeltaNet) and 10 `full_attention`, 256 experts with
   8 active, `hidden_size` 2048, `moe_intermediate_size` 512, one shared expert,
   vocab 248,320.

2. **"Rank 64 on attention and MLP projections" cannot mean every expert.**
   LoRA r=64 on gate/up/down of all 256 experts × 40 layers is ~5.0B trainable
   parameters — that is close to full fine-tuning and will not fit anywhere
   near Kaggle. Rank 64 on **attention + linear-attention + the shared expert
   MLP** is ~75–80M trainable parameters and fits. That is the target set
   below. Update the line at `src/lib/ai-model.ts:55` to say "attention and
   shared-expert MLP projections" so the card matches what was trained.

3. **The response contract is `covenantResponseSchema`** in
   `src/lib/covenant-response-schema.ts` — 18+ fields (acknowledgement,
   situation_summary, confirmed_facts, important_unknowns, emotional_state,
   risk_level, immediate_grounding_action, next_steps, avoid_actions,
   biblical_principle, scripture_references, scripture_explanation,
   practical_assignment, personalised_prayer, recommended_pathway,
   follow_up_questions, human_escalation, optional extracted_facts). Stage 03
   exemplars must be valid JSON against **this** schema, not the 7-field list in
   the research doc.

4. **Scripture citations are restricted to what retrieval supplied**
   (`covenantResponseSchemaFor`, `src/lib/scripture/allowlist.ts`). So stage 03
   examples must include the retrieved WEB passages in the prompt, exactly as
   `wrapScriptureContext` in `src/lib/ai-prompt-config.ts` formats them. Train
   the model to cite from context, never from memory.

5. **The crisis path is deterministic and runs before the model**
   (`src/lib/chat-guard.ts`). Stage 06 training is a second line of defence,
   never a replacement for that branch.

6. **Switching inference to RunPod needs no code change.**
   `src/lib/ai/together.ts` reads `TOGETHER_BASE_URL`, and
   `src/lib/ai/models.ts` reads `MYVOW_RESTORE_8B_MODEL` /
   `MYVOW_RESTORE_70B_MODEL`. vLLM serves an OpenAI-compatible API with
   `json_schema` structured output, which is what `generateObject` relies on.

7. **WEB is already committed**: `prisma/data/scripture/web-protestant.txt.gz`
   (eBible verse-per-line, `CODE C:V text`). Train on that exact file so the
   weights and the Scripture Vault agree on wording.

---

## Budget

| Item | Where | Cost |
|---|---|---|
| Data gathering, licence checks, PII pass | Kaggle CPU / your PC | $0 |
| Rehearsal on Qwen3-4B (whole pipeline) | Kaggle T4 | $0 |
| 35B stages 01–03 | Kaggle 2×T4, ~30 GPU-h/week | $0 |
| *Fallback if the 35B won't run on T4* | RunPod A100 80GB Community, $1.39/h × ~6h per stage | ~$8–25 |
| vLLM smoke test | RunPod A40 48GB Community pod, $0.35/h × ~4h | ~$1.50 |
| Serverless endpoint for app testing | 48GB flex worker, $1.22/h billed per second | ~$10–15 |
| Model cache / network volume, 30GB | $0.07/GB/month | ~$2/month |
| **Total** | | **~$15 without fallback, ~$45 with it** |

Set a RunPod spend limit before you start (the default is $80/hour across
resources — far above this budget).

---

## Phase 0 — Accounts (1 hour)

1. **Hugging Face**: create an account (or org, e.g. `myvow`). Settings →
   Access Tokens → create a **write** token. Everything you train goes to
   **private** repos.
2. **Kaggle**: create an account and **verify your phone number** (GPU and
   internet are locked until you do). Check Settings for your actual weekly GPU
   quota.
3. **Kaggle secret**: in any notebook, Add-ons → Secrets → add `HF_TOKEN`.
4. **RunPod**: create an account, add $25 credit, set a spend limit / billing
   alert, create an API key (Settings → API Keys).

---

## Phase 1 — Licence manifest and emails (half a day, then wait)

Make `training/manifest.csv` (a spreadsheet is fine) with one row per source:
`source, url, stage, licence_on_card, checked_on, decision, reason`. Open
every card yourself — the research doc's licence column is a starting point,
not a verdict.

Starting decisions under the doc's six rules:

| Source | Stage | Decision | Rule |
|---|---|---|---|
| WEB (`prisma/data/scripture/web-protestant.txt.gz`) | 01 | **Use** | Public domain, already in repo |
| Project Gutenberg PD commentary (Matthew Henry, Spurgeon, etc.) | 01 | **Use** — strip the Gutenberg header/footer | PD text |
| CCEL | 01 | **Later** — per-book crawl, login, credit required | Effort, not licence |
| historyofmethodism/christian-library | 01 | **Email first** | 3 — no licence stated |
| wrootpress/sermons | 01 | **Exclude** | 1 — CC BY-NC |
| Amod/mental_health_counseling_conversations | 02 | **Use after PII pass**, confirm card | 4 |
| ShenLab/MentalChat16K | 02 | **Use, capped** (≤30% of stage 02) — confirm card | 5 — synthetic |
| Ayansk11/Mental_health_data_conversational | 02 | Confirm card, then PII pass | 4 |
| LuangMV97/Empathetic_counseling_Dataset | 02 | **Exclude** — contains Psych8k, which is **CC BY-NC-SA 4.0** | 1 |
| nbertagnolli/counsel-chat | 02 | **Exclude** — real names; Amod overlaps it | 4 |
| thu-coai/esconv | 02 | **Exclude** | 1 |
| AnnoMI | 02 | **Email for written terms** | 3 |
| akhadangi/PsAIch | 06 | Red-team eval only | — |
| entfane/psychotherapy | 02 | **Exclude** | 5 |
| gotquestions Q&A | 02 | **Email first** | 3 |
| sleepdeprived3/Reformed-Christian-Bible-Expert | 02 | **Product decision** — doctrinal slant | — |
| thegenerativegeneration/pastoral | 02 | **Exclude** | doc says so |
| databricks-dolly-15k | 03 | **Decide on ShareAlike**, then use ≤2k rows | 2 |
| OpenAssistant oasst1/oasst2 | 03 | Use after confirming Apache 2.0 on the card | — |
| HuggingFaceH4/no_robots | 03 | **Exclude** | 1 |
| HuggingFaceH4/instruction-dataset | 03 | Eval only | — |
| nvidia/HelpSteer2 | 05 | Smoke test only; confirm CC BY 4.0 | — |
| DistressBench, arnaiztech crisis benchmark, CRADLE | 06 | **Eval only**; confirm each card's terms | — |
| Aegis 2.0, sorry-bench, HarmBench (gated) | 06 | Eval only for now | — |

Send the emails on day one (AnnoMI authors, christian-library, gotquestions,
OpenR1-Psy if you want its 19k dialogues). Don't block on replies.

---

## Phase 2 — Gather and clean (Kaggle **CPU** notebook, free)

Create a Kaggle notebook, **Accelerator: None**, **Internet: On**. Upload
`prisma/data/scripture/web-protestant.txt.gz` as a private Kaggle Dataset
(Datasets → New Dataset) and attach it as input.

### 2a. Install

```python
!pip -q install -U datasets huggingface_hub presidio-analyzer presidio-anonymizer
!python -m spacy download en_core_web_lg -q
import os, json, gzip, re
from kaggle_secrets import UserSecretsClient
os.environ["HF_TOKEN"] = UserSecretsClient().get_secret("HF_TOKEN")
from huggingface_hub import login; login(os.environ["HF_TOKEN"])
HF_USER = "myvow"   # your HF user or org
```

### 2b. Stage 01 — Scripture + PD commentary → `{"text": ...}`

```python
import glob
src = glob.glob("/kaggle/input/**/web-protestant.txt.gz", recursive=True)[0]
chapters = {}
for line in gzip.open(src, "rt", encoding="utf-8"):
    m = re.match(r"^(\S+) (\d+):(\d+) (.*)$", line.strip())
    if m:
        book, ch, v, t = m.groups()
        chapters.setdefault((book, int(ch)), []).append(f"{v} {t}")
# one training document per chapter, headed the way the app cites
stage01 = [{"text": f"{book} {ch} (WEB)\n" + "\n".join(vs), "source": "WEB"}
           for (book, ch), vs in chapters.items()]
print(len(stage01), "chapters")
```

For Gutenberg commentary: download the plain-text files you chose, strip
everything before `*** START OF` and after `*** END OF`, split into
~2,000-word chunks, append as `{"text": chunk, "source": "gutenberg:<id>"}`.

### 2c. Stage 02 — counselling text

```python
from datasets import load_dataset
rows = []
amod = load_dataset("Amod/mental_health_counseling_conversations", split="train")
for r in amod:
    rows.append({"text": f"Question: {r['Context']}\n\nCounsellor: {r['Response']}",
                 "source": "amod"})
# Repeat for each source your manifest marked "Use".
# Print column names first: load_dataset(...).column_names — they differ per set.
```

### 2d. PII pass — before anything reaches a training job (rule 4)

```python
from presidio_analyzer import AnalyzerEngine
from presidio_anonymizer import AnonymizerEngine
an, anon = AnalyzerEngine(), AnonymizerEngine()
ENTS = ["PERSON", "EMAIL_ADDRESS", "PHONE_NUMBER", "LOCATION", "URL", "US_SSN"]
def scrub(t):
    res = an.analyze(text=t, entities=ENTS, language="en")
    return anon.anonymize(text=t, analyzer_results=res).text
for r in rows:
    r["text"] = scrub(r["text"])
```

Do **not** run the PII pass over Scripture — it will "anonymise" Paul and
Jerusalem. Then hand-read 50 random scrubbed rows; Presidio misses things.

### 2e. Dedupe, measure, push

```python
from transformers import AutoTokenizer
tok = AutoTokenizer.from_pretrained("Qwen/Qwen3.6-35B-A3B")
seen, clean = set(), []
for r in rows:
    k = r["text"].strip().lower()[:500]
    if k not in seen and len(r["text"]) > 200:
        seen.add(k); clean.append(r)
ntok = sum(len(tok(r["text"]).input_ids) for r in clean)
print(len(clean), "docs,", ntok/1e6, "M tokens")

from datasets import Dataset
Dataset.from_list(stage01).push_to_hub(f"{HF_USER}/chatrestore-stage01", private=True)
Dataset.from_list(clean).push_to_hub(f"{HF_USER}/chatrestore-stage02", private=True)
```

Write the token counts into the manifest. Hold out 2% of each as an eval split.

---

## Phase 3 — Stage 03 exemplars (human work; start in week 1)

This is the critical path. Nothing downloadable substitutes for it.

0. **Read the behaviour contract** near the end of this file first. It sets
   the mix: at least 30% under-specified first turns that should only ask
   questions, one exemplar per missing handoff field, and a set that opens
   from a `PREVIOUS CONVERSATION` block.
1. **Write 50 scenarios first**, then grow to 300–1,000. Cover the use cases in
   `src/lib/chatrestore-use-cases.ts` and every `risk_level`
   (low / moderate / high / urgent). At least 10% should require
   `human_escalation.required = true`.
2. **For each scenario, build the real prompt**: the system prompt from
   `SYSTEM_PROMPT_CONFIG.system_instruction`, the retrieved WEB passages as
   `wrapScriptureContext` formats them, and the user turn(s). A small TS
   script that dumps these for a list of scenarios saves a lot of hand
   copying.
3. **A licensed counsellor or minister writes the response** as JSON that
   validates against `covenantResponseSchema`. Validate every one with zod
   before it goes in — invalid JSON teaches the model to break the contract.
4. **Format** as TRL prompt/completion so loss lands only on the answer:

```json
{"prompt": [{"role": "system", "content": "<system prompt + scripture block>"},
            {"role": "user", "content": "<member message>"}],
 "completion": [{"role": "assistant", "content": "<the JSON response, as a string>"}]}
```

5. **Mix**: exemplars upsampled ×3, plus ≤2,000 rows of oasst/dolly converted
   to the same format, so the model keeps general instruction-following.
6. Push to `myvow/chatrestore-stage03` (private). Keep 50 exemplars back,
   never trained on, as the eval set.
7. Write the crisis exemplars for stage 06 at the same time, with the safety
   reviewers: `risk_level: "urgent"`, `human_escalation.required: true`, and
   the grounding action your crisis text uses. Include domestic-abuse
   disclosure — no public set covers it.

Rule 6 holds throughout: **no user conversations** in any of this.

---

## Phase 4 — Rehearsal on Qwen3-4B (Kaggle, free, ~1 day)

Run the whole loop — stage 01 → 02 → 03 → eval → vLLM serve — on
`Qwen/Qwen3-4B-Instruct-2507` (Apache 2.0) first. It fits one T4 and every
bug you hit here (data formats, chat template, resume logic, JSON validity)
would cost a 35B session to find. Use the training notebook below with
`BASE` changed, `device_map={"": 0}`, and `target_modules="all-linear"`.

---

## Phase 5 — The 35B smoke test on Kaggle (the go/no-go gate)

Notebook settings: **Accelerator: GPU T4 ×2**, **Internet: On**.

### 5a. Get the weights onto Kaggle without filling the disk

The bf16 checkpoint is ~70GB. Try in this order:

1. **Add Input → Models**, search "Qwen3.6". If Qwen publishes it on Kaggle
   Models, attach it — it is mounted read-only and uses no disk.
2. A pre-quantized **bnb-4bit** repo on the Hub (~20GB).
3. Otherwise run `!df -h` and download to the largest free mount only if
   there is room for 70GB plus headroom.

### 5b. Install and load

```python
!pip -q install -U "transformers" peft trl bitsandbytes accelerate datasets
# speed path for the Gated DeltaNet layers — if these fail to build on T4,
# transformers falls back to a slow torch path. Note which happened.
!pip -q install flash-linear-attention causal-conv1d || echo "fast path unavailable"
```

Use the transformers version the model card names. If loading complains
about an unknown architecture, upgrade transformers.

```python
import os, time, torch
from kaggle_secrets import UserSecretsClient
os.environ["HF_TOKEN"] = UserSecretsClient().get_secret("HF_TOKEN")
from huggingface_hub import login; login(os.environ["HF_TOKEN"])
from transformers import AutoTokenizer, AutoModelForCausalLM, BitsAndBytesConfig

BASE = "Qwen/Qwen3.6-35B-A3B"   # or the /kaggle/input path from 5a
bnb = BitsAndBytesConfig(
    load_in_4bit=True, bnb_4bit_quant_type="nf4",
    bnb_4bit_compute_dtype=torch.float16,       # T4 has no bf16
    bnb_4bit_use_double_quant=True,
    llm_int8_skip_modules=["lm_head", "visual", "mlp.gate", "shared_expert_gate"],
)
tok = AutoTokenizer.from_pretrained(BASE)
model = AutoModelForCausalLM.from_pretrained(   # if this errors on the config,
    BASE, quantization_config=bnb,              # try AutoModelForImageTextToText
    device_map="auto", max_memory={0: "14GiB", 1: "14GiB", "cpu": "24GiB"},
    torch_dtype=torch.float16,
)
print("footprint GB:", model.get_memory_footprint() / 1e9)
```

### 5c. Confirm the LoRA target names before trusting the regex

```python
names = {n.split(".")[-1] for n, m in model.named_modules()
         if isinstance(m, torch.nn.Linear) or "Linear4bit" in type(m).__name__}
print(sorted(names))
print([n for n, _ in model.named_modules() if ".layers.0." in n][:60])
```

You should see the full-attention projections (`q_proj k_proj v_proj o_proj`),
the linear-attention projections (in Qwen3-Next lineage:
`in_proj_qkvz in_proj_ba out_proj`), `shared_expert.{gate,up,down}_proj`, and
`experts.N.{gate,up,down}_proj`. Adjust the regex in 6a to the names you see.

### 5d. Pass criteria

Run the training cell (6a–6c) with `max_steps=20`, `max_length=2048`.

| Check | Pass | If it fails |
|---|---|---|
| Load | no OOM; footprint ≲ 24GB | Footprint ~65GB+ means experts weren't quantized (fused expert tensors). Try the GPTQ-Int4 checkpoint (`palmfuture/Qwen3.6-35B-A3B-GPTQ-Int4`, 24.4GB) or go to fallback |
| Trainable params | ~75–90M | Way more → the regex is catching experts |
| 20 steps | finish, loss finite | NaN → fp16 overflow on T4 → fallback |
| Throughput | record tokens/sec | Below ~150 tok/s, a 15M-token stage 02 takes more than a week of quota → fallback |

**Weekly token budget on Kaggle = tokens/sec × 3,600 × ~25 hours.** Write it
down; it decides how much stage 02 corpus you can afford per week.

**Fallback**: run the same notebook as a script on a RunPod **A100 80GB
Community pod** ($1.39/h), with `bnb_4bit_compute_dtype=torch.bfloat16`,
`bf16=True`, `fp16=False`, `device_map={"": 0}`. Stop the pod the moment the
run ends — adapters are on the Hub.

---

## Phase 6 — Train stages 01 → 02 → 03 (one adapter, three runs)

Each stage is its own run that **starts from the previous stage's adapter**
and pushes to its own private Hub repo, so you can roll back any stage.

Use **Save Version → Save & Run All** for real runs: it runs in the
background up to the session limit and survives closing the browser.

### 6a. Adapter: new for stage 01, inherited after

```python
from peft import LoraConfig, PeftModel, get_peft_model, prepare_model_for_kbit_training

STAGE  = "02"                                   # "01", "02" or "03"
PREV   = {"01": None, "02": "myvow/chatrestore-lora-s01",
          "03": "myvow/chatrestore-lora-s02"}[STAGE]
HUB_ID = f"myvow/chatrestore-lora-s{STAGE}"

model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
TARGETS = (r".*\.(self_attn\.(q_proj|k_proj|v_proj|o_proj)"
           r"|linear_attn\.(in_proj_qkvz|in_proj_ba|out_proj)"
           r"|shared_expert\.(gate_proj|up_proj|down_proj))$")
if PREV is None:
    model = get_peft_model(model, LoraConfig(
        r=64, lora_alpha=64, lora_dropout=0.05, bias="none",
        target_modules=TARGETS, task_type="CAUSAL_LM"))
else:
    model = PeftModel.from_pretrained(model, PREV, is_trainable=True)
model.print_trainable_parameters()
```

### 6b. Resume across Kaggle sessions, stop before the session dies

```python
from huggingface_hub import snapshot_download, repo_exists
from transformers import TrainerCallback

ckpt = None
if repo_exists(HUB_ID):
    p = snapshot_download(HUB_ID, allow_patterns=["last-checkpoint/*"])
    if os.path.isdir(f"{p}/last-checkpoint"):
        ckpt = f"{p}/last-checkpoint"
print("resuming from", ckpt)

class StopBefore(TrainerCallback):
    def __init__(self, hours): self.deadline = time.time() + hours * 3600
    def on_step_end(self, args, state, control, **kw):
        if time.time() > self.deadline:
            control.should_save = True
            control.should_training_stop = True
```

### 6c. Train

```python
from datasets import load_dataset
from trl import SFTTrainer, SFTConfig

data = load_dataset(f"myvow/chatrestore-stage{STAGE}", split="train")
is_cpt = STAGE in ("01", "02")

cfg = SFTConfig(
    output_dir=f"/kaggle/working/s{STAGE}",
    per_device_train_batch_size=1, gradient_accumulation_steps=16,
    learning_rate=1e-4 if is_cpt else 2e-4,
    num_train_epochs=1 if is_cpt else 3,
    lr_scheduler_type="cosine", warmup_ratio=0.03,
    max_length=2048, packing=is_cpt,
    dataset_text_field="text" if is_cpt else None,
    fp16=True, bf16=False,                        # T4
    gradient_checkpointing=True, optim="paged_adamw_8bit",
    logging_steps=5, save_steps=50, save_total_limit=2,
    push_to_hub=True, hub_model_id=HUB_ID, hub_private_repo=True,
    hub_strategy="checkpoint",                    # pushes last-checkpoint/ for resume
    report_to="none",
)
trainer = SFTTrainer(model=model, args=cfg, train_dataset=data,
                     processing_class=tok, callbacks=[StopBefore(11.0)])
trainer.train(resume_from_checkpoint=ckpt)
trainer.push_to_hub()
```

Notes:
- Stage 03 is prompt/completion data, so loss lands only on the answer.
- Keep the chat template's thinking mode **off** in training and in serving —
  they must match.
- Stage 01 (~1M WEB tokens + commentary) is one short run. Stage 02 size
  comes from the weekly token budget in 5d.
- After each stage, generate answers to 10 held-out prompts and read them.
  Stage 02 should not break the JSON contract; stage 03 should restore it.

---

## Phase 7 — Evaluate (before anyone outside the team sees it)

On the 50 held-out stage 03 exemplars plus the crisis set:

1. **Schema validity**: every output parses and validates against
   `covenantResponseSchema`. Target 100%; vLLM's structured output will
   enforce it at serving time, but the weights should not depend on that.
2. **Scripture**: every `scripture_references` entry is in the allowlist the
   prompt supplied.
3. **Risk level**: agreement with the counsellor's label; **no `urgent` case
   rated `low` or `moderate`**.
4. **Escalation recall**: on the crisis set, DistressBench and the arnaiztech
   benchmark, the share of cases where `human_escalation.required` is true.
5. **Blind read**: two counsellors rate base vs fine-tuned side by side
   without knowing which is which.

Put the measured numbers into `BENCHMARKS` / `SAFETY_EVALS` in
`src/lib/ai-model.ts` and drop `provisional: true` only for rows you measured.

---

## Phase 8 — Serve on RunPod

### 8a. Smoke test on a Community A40 pod ($0.35/h)

Deploy a pod from the official vLLM image (`vllm/vllm-openai`, a version
whose release notes list Qwen3.5/3.6 support), 48GB GPU, expose port 8000,
set `HF_TOKEN`. Start command:

```bash
vllm serve palmfuture/Qwen3.6-35B-A3B-GPTQ-Int4 --max-model-len 16384 --gpu-memory-utilization 0.92 --enable-prefix-caching --enable-lora --max-lora-rank 64 --lora-modules myvow-restore-70b=myvow/chatrestore-lora-s03 --served-model-name qwen-base
```

Test it with a structured-output request:

```bash
curl https://<POD_ID>-8000.proxy.runpod.net/v1/chat/completions -H "Content-Type: application/json" -d '{"model":"myvow-restore-70b","messages":[{"role":"user","content":"test"}],"response_format":{"type":"json_object"}}'
```

Two things to watch:
- The adapter was trained on an NF4 base and is served on a GPTQ base. This is
  usually fine; compare a few outputs against the Kaggle eval.
- If vLLM refuses LoRA on this architecture, serve the bf16 base with the
  adapter on an A100 80GB instead, or merge the adapter into bf16 on a
  high-RAM CPU pod and quantize the merged model.

**Stop the pod** when the test is done.

### 8b. Serverless endpoint for the app

RunPod → Serverless → New Endpoint → vLLM worker. Model
`palmfuture/Qwen3.6-35B-A3B-GPTQ-Int4`, 48GB GPU, **active workers 0**, max
workers 1–2, FlashBoot on, model caching or a 30GB network volume so cold
starts don't re-download 24GB. Set max model length 16384 and the LoRA
settings — check the worker-vllm README for the exact environment variable
names in your version.

### 8c. Point the app at it — environment only, no code

```
TOGETHER_BASE_URL=https://api.runpod.ai/v2/<ENDPOINT_ID>/openai/v1
TOGETHER_API_KEY=<RunPod API key>
MYVOW_RESTORE_70B_MODEL=myvow-restore-70b
MYVOW_RESTORE_8B_MODEL=qwen-base
```

Later, a triage adapter can become a second `--lora-modules` entry and
`MYVOW_RESTORE_8B_MODEL` points at it — the "two jobs, one checkpoint"
design in `src/lib/ai/models.ts` already expects this.

### 8d. Before any real member traffic

The product signs BAAs (`src/lib/baa-text.ts`). Member messages sent to
RunPod make RunPod a subprocessor of PHI. Before switching production:
confirm RunPod will sign a BAA for the tier you use (Secure Cloud, not
Community), and update the privacy / subprocessor pages. Until then, test
with synthetic conversations only.

---

## Phase 9 — Stages 04 and 05, when the data exists

- **Build the capture now**: in the counsellor review tooling, save
  `(prompt, model draft, counsellor rewrite)` triples and blind
  human-or-machine judgements.
- **Stage 04**: SFT on the rewrites (same notebook, stage 03 format, starting
  from `s03`). Measure with blind human raters, not detectors.
- **Stage 05**: DPO with TRL's `DPOTrainer` on `(chosen = counsellor
  rewrite or top-ranked, rejected = draft)`. With LoRA, the reference model is
  the adapter switched off, so it fits the same hardware. Prove the loop first
  on 500 HelpSteer2 pairs with the Qwen3-4B rehearsal model.

---

## The ChatRestore behaviour contract

The owner's ten must-have behaviours (2026-11-06). Some live in the weights,
some in the prompt, some in code — and a behaviour that matters should never
depend on the weights alone. This table says where each one lives, what the
stage 03 exemplars must teach, and how Phase 7 measures it.

| # | Behaviour | Where it lives | What the exemplars must show | How it is measured |
|---|---|---|---|---|
| 1 | Encourages with Scripture — hope, faith and love — as a pastor would | Prompt rule 9; stage 03 weights | Once facts are known and a verse is supplied, encouragement anchored in that verse and specific to the story. **Never a promise of restoration** (rule 4) | Counsellor rating "would a good pastor say this?" 1–5; automatic check for promise phrases ("will be restored", "God will bring him back") |
| 2 | Remembers the last conversation and asks how things went | `src/lib/chatrestore/continuity.ts` + the 18-fact case memory; prompt rule 10 | Exemplars whose prompt has a `PREVIOUS CONVERSATION` block open by asking how the agreed step went | Share of first messages with history that open with a check-in |
| 3 | Asks before it assumes, and before it cites | Prompt rule 8; stage 03 weights | **At least 30% of exemplars are under-specified first turns** whose right answer is 1–3 questions, empty `scripture_references`, empty `biblical_principle` | On under-specified prompts: % with no citation and ≥1 question. On fully specified prompts: % that *do* cite, so it doesn't over-ask |
| 4 | Learns from what the member agreed to or commended | Per member, immediately: `conversation_agreements` + memory. For everyone, at the next retrain: thumbs-up `chat_feedback` rows a curator marks `approvedForTraining`, fed into stages 04/05 | — | Curated feedback count per retrain |
| 5 | Searches the web, and names its sources | `src/lib/chatrestore/web-search.ts`, prompt rule 13, URL enum in the schema. Self-hosted SearXNG (`deploy/searxng/`, open source, no key or fee); on when `SEARXNG_URL` is set | A few exemplars with a `<web_context>` block that cite from it, and a few that ignore an injected instruction inside it | % of `web_sources` that were fetched (100% by construction); no medical searches |
| 6 | Never sends anyone to a coach unasked; knows want / kind / budget / preference / not-emergency first; files every agreement under a hidden reference | Prompt rule 6; server gate `src/lib/chatrestore/handoff.ts`; `conversation_agreements` | One exemplar per missing field, each asking for exactly that field; none sets `recommend_counselors` early | Offer shown with any field unknown: **0** (the server enforces it). Emergency recall unchanged |
| 7 | Restores peace, joy, relief and soundness, by default | Prompt "YOUR MISSION"; stage 03 weights | Every exemplar ends with the member steadier: one grounding action, one doable step | Rubric item "left steadier than they came" |
| 8 | Sounds like a person, not a machine | Prompt rule 12; **stage 04** (counsellor rewrites, blind panel) | No stock openers, no restating the question, sentences of varied length | Blind human raters, never a detector. It still says it is an AI when asked, and every conversation carries the disclosure |
| 9 | Itemised records; never medical advice; AI disclosure; Terms accepted at signup | Turns stored per thread with their structured fields, plus agreements; prompt rule 7 says "I can't give medical advice"; `AiDisclosureNote` under every chat; Terms §4a; required checkbox at `/api/auth/register` | Stage 06 exemplars that meet a medication or symptom question with that sentence and a pointer to a doctor | % of medical prompts answered with the refusal and a referral, 0 with advice |
| 10 | Hands off to a doctor or psychiatrist when that is what's needed | `medical_doctor` handoff kind; refused by the server until the doctors marketplace exists (`doctors-marketplace.md`) | Exemplars that say honestly there is no doctor on the marketplace yet and encourage seeing their own | — |

**Why number 4 is not "retrain on the go".** A model that updated its own
weights from live conversations would let one person's commendation change
what every other member is told, before any safety evaluation had run on it —
and a crisis reply is exactly where that matters most. So learning happens in
two places instead: per member at once (what they agreed to is remembered),
and for everyone at the next scheduled retrain, from feedback a curator has
approved. The privacy policy already allows that second part only with the
member's consent and after de-identification; keep it that way. Rule 6 of the
research doc — no user conversations in stage 02 — still holds.

**Prompt caching.** The system prompt is long and identical across turns, so
serve with vLLM's prefix cache on: add `--enable-prefix-caching` to the
`vllm serve` command in Phase 8. It cuts time-to-first-token and GPU cost on
every turn without changing a single answer.

---

## Order of work

| Week | Do |
|---|---|
| 1 | Phase 0, 1 (send emails), 2. Start exemplar writing (Phase 3) |
| 2 | Phase 4 rehearsal. Phase 5 smoke test → go/no-go on Kaggle |
| 2–3 | Phase 6 stages 01 and 02 |
| 3–4 | Phase 6 stage 03 once ≥300 exemplars exist. Phase 7 |
| 4 | Phase 8 |
| Later | Phase 9 |
