import { ArrowRight, ArrowUp, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ask, factSheet, SUGGESTED, type Answer, type Ctx } from '../lib/assistant'
import { periodLabel } from '../lib/recommend'
import { useStore } from '../store'
import { Button, cx, PageHead, SimpleTable } from '../ui/kit'

type Msg = { id: number; q: string; answer: Answer | null; model?: { text: string; state: 'busy' | 'done' | 'failed' } }
let thread: Msg[] = [] // kept while the app is open, so moving between pages doesn't lose the conversation
const FOLLOW: Record<string, string[]> = {
  risk: ['Which machines need immediate maintenance?', 'What are the major causes of downtime?'], urgent: ['Which machine has the highest failure risk?', 'How many work orders are open?'], oee: ['What are the major causes of downtime?', 'Where is the bottleneck?', 'Which shift performs best?'],
  energy: ['How much could we save through energy optimization?', 'When was our peak load?'], savings: ['What is our carbon footprint?', 'What should management prioritize?'], downtime: ['What should management prioritize?', 'What did downtime cost us?'], priorities: ['Which machine has the highest failure risk?', 'How much could we save through energy optimization?'], machine: ['Which machines need immediate maintenance?'],
}

export function Assistant() {
  const { ix, scope, a, alerts, orders, startOrder, can, go } = useStore()
  const [msgs, setMsgs] = useState<Msg[]>(thread), [text, setText] = useState(''), [sample, setSample] = useState<SampleFn | null>(null)
  const end = useRef<HTMLDivElement>(null), stop = useRef<AbortController | null>(null), first = useRef(true)
  const ctx: Ctx = { ix, scope, a, alerts, orders }
  useEffect(() => { void window.claude?.use?.('sample').then((s) => setSample(() => s as SampleFn | null), () => undefined) }, [])
  useEffect(() => { thread = msgs; if (first.current) { first.current = false; return } end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }) }, [msgs.length])
  const patch = (id: number, model: Msg['model']) => setMsgs((l) => l.map((m) => (m.id === id ? { ...m, model } : m)))
  const submit = (q: string) => { if (!q.trim()) return; setMsgs((l) => [...l, { id: Date.now(), q: q.trim(), answer: ask(q, ctx) }]); setText('') }
  const askModel = async (m: Msg) => {
    if (!sample) return
    stop.current?.abort()
    const c = (stop.current = new AbortController())
    patch(m.id, { text: '', state: 'busy' })
    try {
      const r = await sample(`You help factory managers understand plant data. Answer the question using only the facts below. If the facts don't cover it, say what is missing. Never invent a figure. Use plain text without Markdown, at most 130 words, and name the figures you rely on.\n\nFACTS\n${factSheet(ctx)}\n\nQUESTION\n${m.q}`, { signal: c.signal, cache: false, onText: ({ text }) => patch(m.id, { text, state: 'busy' }) })
      patch(m.id, { text: r.text, state: 'done' })
    } catch (e) {
      patch(m.id, c.signal.aborted ? { text: 'Stopped.', state: 'done' } : { text: (e as { code?: string }).code === 'rate_limited' ? 'Claude is busy or your usage limit is reached. Try again later.' : 'Claude could not answer this time.', state: 'failed' })
    }
  }
  const chips = (list: string[]) => <ul className="flex flex-wrap gap-2">{list.map((s) => <li key={s}><button type="button" onClick={() => submit(s)} className="rounded-md border border-line-strong bg-panel px-3 py-2 text-left hover:bg-raise">{s}</button></li>)}</ul>
  const lastIntent = msgs.at(-1)?.answer?.intent

  return (
    <div className="mx-auto flex min-h-full max-w-4xl flex-col gap-4">
      <PageHead title="Operations assistant" lead={`Answers come from calculations on the plant data for ${periodLabel(ix, scope)}, or the period you name. Each one shows what it is based on.`} actions={msgs.length > 0 && <Button small onClick={() => { stop.current?.abort(); setMsgs([]) }}>Clear</Button>} />
      <div className="flex flex-1 flex-col gap-6" aria-live="polite">
        {!msgs.length && <div className="flex flex-col gap-3"><h2 className="font-semibold">Try one of these</h2>{chips(SUGGESTED)}</div>}
        {msgs.map((m) => (
          <article key={m.id} className="flex flex-col gap-3">
            <p className="max-w-[85%] self-end rounded-lg bg-solid px-3.5 py-2 text-on-solid">{m.q}</p>
            <div className="rounded-lg border border-line bg-panel px-4 py-3.5">
              {m.answer ? <AnswerView answer={m.answer} onOrder={can('workorders:manage') ? (machine, title) => startOrder({ machine, title, source: 'manual' }) : undefined} go={go} /> : <div className="flex flex-col gap-2"><p className="font-semibold">I don't have an analysis for that question.</p><p className="text-mute">I can cover failure risk, maintenance, OEE, output, bottlenecks, shifts, downtime, defects, energy, peaks, carbon, costs, alerts and work orders. You can name a line, a machine or a period such as "last 14 days".</p></div>}
              {sample && !m.model && <div className="mt-3 border-t border-line pt-2.5"><Button small kind={m.answer ? 'plain' : 'line'} className={m.answer ? '-ml-2.5' : ''} onClick={() => void askModel(m)}>{m.answer ? 'Ask Claude for a second reading' : 'Ask Claude instead'}</Button><span className="ml-2 text-xs text-mute">Uses your Claude plan</span></div>}
              {m.model && <div className="mt-3 border-t border-line pt-3"><p className="mb-1 text-xs text-mute">Written by Claude from the same figures. Check it against the pages before acting.</p><p className={cx('whitespace-pre-wrap', m.model.state === 'failed' && 'text-crit-ink')}>{m.model.text || 'Reading the figures…'}</p>{m.model.state === 'busy' && <Button small className="mt-2" onClick={() => stop.current?.abort()}><Square size={12} />Stop</Button>}</div>}
            </div>
          </article>))}
        {msgs.length > 0 && chips(FOLLOW[lastIntent ?? ''] ?? SUGGESTED.slice(0, 3))}
        <div ref={end} />
      </div>
      <form className="sticky bottom-0 -mx-1 flex gap-2 bg-bg px-1 pt-2 pb-1" onSubmit={(e) => { e.preventDefault(); submit(text) }}>
        <input id="ask" aria-label="Ask a question about the plant" placeholder="Ask about the plant, for example: why did OEE change on line 2 this week?" className="h-11 flex-1 rounded-md border border-line-strong bg-panel px-3.5" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        <Button kind="solid" type="submit" className="size-11 px-0" aria-label="Ask" disabled={!text.trim()}><ArrowUp size={18} /></Button>
      </form>
    </div>
  )
}

function AnswerView({ answer: x, onOrder, go }: { answer: Answer; onOrder?: (machine: string, title: string) => void; go: (h: string) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-base leading-6 font-semibold">{x.headline}</p>
      {x.explanation.length > 0 && <div className="flex max-w-prose flex-col gap-1.5">{x.explanation.map((t) => <p key={t}>{t}</p>)}</div>}
      {x.table && <SimpleTable {...x.table} />}
      {x.actions.length > 0 && <div><h3 className="font-semibold">Recommended</h3><ul className="mt-1 flex flex-col gap-1.5">{x.actions.map((t) => <li key={t.text} className="flex flex-wrap items-center gap-2"><span className="flex-1 basis-64">{t.text}</span>{t.machine && onOrder && <Button small onClick={() => onOrder(t.machine!, t.text.replace(/^M-\d+: /, '').slice(0, 150))}>Work order for {t.machine}</Button>}</li>)}</ul></div>}
      {x.impact && <p><strong>Financial effect:</strong> {x.impact}</p>}
      <div className="border-t border-line pt-2.5 text-xs text-mute">{x.evidence.length > 0 && <p className="num">{x.evidence.map((e) => `${e.label}: ${e.value}`).join('. ')}.</p>}{x.basis && <p>Based on: {x.basis}</p>}<Button small kind="plain" className="mt-1 -ml-2.5" onClick={() => go(x.link.hash)}>{x.link.label} <ArrowRight size={13} /></Button></div>
    </div>
  )
}
