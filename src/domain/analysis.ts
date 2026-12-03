import type { Finding, Item, Parameters, Result } from '../core/types'

type Cut = { item: Item; at: number; anchor: boolean }
type Plan = { cuts: Cut[]; anchors: number; shift: number }

function preferred(candidate: Plan, current: Plan): boolean {
  if (candidate.cuts.length !== current.cuts.length) return candidate.cuts.length > current.cuts.length
  if (candidate.anchors !== current.anchors) return candidate.anchors > current.anchors
  return candidate.shift < current.shift
}

function time(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function evaluate(items: Item[], p: Parameters): Result {
  const duration = Number(p.duration)
  const minimum = Number(p.minimum)
  const tolerance = Number(p.tolerance)
  const empty: Plan = { cuts: [], anchors: 0, shift: 0 }
  const active = items.filter(item => item.values.include === '采用')
    .sort((left, right) => Number(left.values.at) - Number(right.values.at) || left.id.localeCompare(right.id))
  let states = new Map([[0, empty]])
  if (duration < minimum || !Number.isFinite(duration)) {
    return {
      headline: '总时长不足以生成章节',
      summary: '请减少最短章节秒数或修正总时长。',
      metrics: [], findings: [], plot: { title: '发布章节跨度', unit: 's', variant: 'bars', marks: [] },
    }
  }

  // The last cut determines the feasibility of all future cuts.
  for (const item of active) {
    const raw = Number(item.values.at)
    const silence = Number(item.values.silence)
    const nearby = Math.abs(raw - silence) <= tolerance
    const options = [{ at: raw, anchor: nearby && silence === raw }]
    if (nearby && silence !== raw) options.push({ at: silence, anchor: true })
    const next = new Map(states)
    for (const [last, plan] of states) {
      for (const option of options) {
        if (!(option.at - last >= minimum && duration - option.at >= minimum)) continue
        const candidate: Plan = {
          cuts: [...plan.cuts, { ...option, item }],
          anchors: plan.anchors + Number(option.anchor),
          shift: plan.shift + Math.abs(option.at - raw),
        }
        const stored = next.get(option.at)
        if (!stored || preferred(candidate, stored)) next.set(option.at, candidate)
      }
    }
    states = next
  }

  const plan = [...states.values()].reduce((best, choice) => preferred(choice, best) ? choice : best, empty)
  const used = new Map(plan.cuts.map(cut => [cut.item.id, cut]))
  const findings: Finding[] = active.map(item => {
    const cut = used.get(item.id)
    if (!cut) return { id: item.id, title: item.name, detail: '保留这一切点会缩短相邻章节，或与更优方案冲突。', value: time(Number(item.values.at)), tone: 'warn' }
    return { id: item.id, title: item.name, detail: `从 ${time(Number(item.values.at))} 出发，${cut.anchor ? '贴合静音锚' : '沿用编辑建议'}。`, value: time(cut.at), tone: 'good' }
  })
  const chapters = [{ label: '开场', at: 0 }, ...plan.cuts.map(cut => ({ label: cut.item.name, at: cut.at }))]
  return {
    headline: `可用切点 ${plan.cuts.length} 处`,
    summary: `已编排 ${chapters.length} 段章节，保留片首与片尾，最短段不低于 ${minimum} 秒。`,
    metrics: [
      { label: '章节总数', value: String(chapters.length), detail: `节目长度 ${time(duration)}` },
      { label: '静音锚点', value: String(plan.anchors), detail: `吸附半径 ±${tolerance} s` },
      { label: '位移总量', value: `${plan.shift} s`, detail: '已选切点距编辑建议的偏移之和' },
    ],
    findings,
    plot: {
      title: '发布章节跨度', unit: 's', variant: 'bars',
      marks: chapters.map((chapter, index) => ({ label: chapter.label, value: (chapters[index + 1]?.at ?? duration) - chapter.at, limit: minimum })),
    },
  }
}
