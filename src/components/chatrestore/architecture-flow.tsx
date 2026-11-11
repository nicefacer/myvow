import { Shield, Workflow, BookOpenText, Sparkles, RotateCw } from 'lucide-react'

const steps = [
  {
    icon: Shield,
    title: 'Safety Rail',
    tech: 'NVIDIA NeMo',
    body: 'Intercepts abuse or crisis keywords in real time. Blocks harm before generation begins.',
  },
  {
    icon: Workflow,
    title: 'Dialogue State',
    tech: 'LangGraph',
    body: 'Locks the assistant into faith-restoration logic. No off-script drift.',
  },
  {
    icon: BookOpenText,
    title: 'Scripture Vault',
    tech: 'Proprietary RAG',
    body: 'Injects exact Scripture and real pastoral case studies at the point of response.',
  },
  {
    icon: Sparkles,
    title: 'ChatRestore Core',
    tech: 'Custom-tuned LLM',
    body: 'Generates deeply empathetic, theologically anchored pastoral counsel.',
  },
  {
    icon: RotateCw,
    title: 'Data Flywheel',
    tech: 'Supabase',
    body: 'Free-tier 👍 responses feed the next model. The product sharpens itself.',
  },
]

export function ArchitectureFlow() {
  return (
    <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      {steps.map((s, i) => (
        <li
          key={s.title}
          className="relative rounded-2xl bg-white/70 backdrop-blur border border-mv-plum/10 p-5 sm:p-6 shadow-sm hover:shadow-md transition"
        >
          <div className="absolute -top-3 left-5 rounded-full bg-mv-plum text-mv-mist text-xs font-semibold px-2.5 py-1">
            {i + 1}
          </div>
          <s.icon className="w-6 h-6 text-mv-rose-ink mb-3" strokeWidth={1.6} />
          <h3 className="font-serif text-lg text-mv-plum leading-tight">{s.title}</h3>
          <p className="text-xs text-mv-leaf uppercase tracking-wider mt-0.5 mb-2">{s.tech}</p>
          <p className="text-sm text-mv-ink/75 leading-relaxed">{s.body}</p>
        </li>
      ))}
    </ol>
  )
}
