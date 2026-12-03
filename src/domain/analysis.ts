import type { Chapter, Cut, Finding, Item, Parameters, Result, Solution, Violation } from '../core/types'

type CutOption = { item: Item; at: number; anchor: boolean; locked: boolean }
type Plan = { options: CutOption[]; anchors: number; shift: number }

const emptyPlan: Plan = { options: [], anchors: 0, shift: 0 }

// 优选规则：先最大化有效切点数，再优先利用静音锚，最后最小化总偏移
function preferred(candidate: Plan, current: Plan): boolean {
  if (candidate.options.length !== current.options.length) return candidate.options.length > current.options.length
  if (candidate.anchors !== current.anchors) return candidate.anchors > current.anchors
  return candidate.shift < current.shift
}

export function time(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export type SolveInput = {
  items: Item[]
  parameters: Parameters
  // 锁定标记：itemId -> 锁定时间；锁定点不挪动、不舍弃
  locks?: Map<string, number>
}

// 枚举一条启用标记自身的切点选项；锁定标记只有锁定时间一个选项
function optionsFor(item: Item, tolerance: number, locks: Map<string, number>): CutOption[] {
  const raw = Number(item.values.at)
  const silence = Number(item.values.silence)
  const lockedAt = locks.get(item.id)
  if (lockedAt !== undefined) {
    return [{ item, at: lockedAt, anchor: Math.abs(lockedAt - silence) <= tolerance, locked: true }]
  }
  const nearby = Math.abs(raw - silence) <= tolerance
  const options: CutOption[] = [{ item, at: raw, anchor: nearby && silence === raw, locked: false }]
  if (nearby && silence !== raw) options.push({ item, at: silence, anchor: true, locked: false })
  return options
}

function toCuts(plan: Plan): Cut[] {
  return plan.options.map(option => ({ itemId: option.item.id, at: option.at, anchor: option.anchor, locked: option.locked }))
}

function buildChapters(cuts: Cut[], active: Item[], duration: number): Chapter[] {
  const nameOf = new Map(active.map(item => [item.id, item.name]))
  return [{ label: '开场', at: 0, to: cuts[0]?.at ?? duration },
    ...cuts.map((cut, index) => ({
      label: nameOf.get(cut.itemId) ?? cut.itemId,
      at: cut.at,
      to: cuts[index + 1]?.at ?? duration,
      locked: cut.locked,
    }))]
}

function checkViolations(cuts: Cut[], chapters: Chapter[], minimum: number, active: Item[], locks: Map<string, number>): Violation[] {
  const violations: Violation[] = []
  const nameOf = new Map(active.map(item => [item.id, item.name]))
  const placed = new Set(cuts.map(cut => cut.itemId))
  // 锁定点不挪动、不舍弃：无法安放的锁定点必须显式报错
  for (const [itemId, at] of locks) {
    if (!placed.has(itemId)) {
      violations.push({ label: nameOf.get(itemId) ?? itemId, detail: `锁定在 ${time(at)} 的切点无法满足最短章节时长，锁定点不能舍弃，请调整锁定位置或恢复上次可行方案。` })
    }
  }
  // 从片头到片尾，每段都要达到最短时长（含片尾完整段）
  for (const chapter of chapters) {
    if (chapter.to - chapter.at < minimum - 1e-9) {
      violations.push({ label: chapter.label, detail: `章节仅 ${chapter.to - chapter.at} 秒，短于最短时长 ${minimum} 秒。` })
    }
  }
  return violations
}

// 动态规划：按编辑建议顺序逐条枚举，锁定标记强制入选且位置固定
export function planSolution({ items, parameters, locks = new Map<string, number>() }: SolveInput): Solution {
  const duration = Number(parameters.duration)
  const minimum = Number(parameters.minimum)
  const tolerance = Number(parameters.tolerance)
  const active = items.filter(item => item.values.include === '采用')
    .sort((left, right) => Number(left.values.at) - Number(right.values.at) || left.id.localeCompare(right.id))

  if (!Number.isFinite(duration) || duration < minimum) {
    return { cuts: [], chapters: [{ label: '开场', at: 0, to: Number.isFinite(duration) ? duration : 0 }], anchors: 0, shift: 0, feasible: false, violations: [{ label: '节目总长', detail: '总时长不足以生成章节，请减少最短章节秒数或修正总时长。' }] }
  }
  let states = new Map<number, Plan>([[0, emptyPlan]])
  const lockedIds = new Set(locks.keys())

  for (const item of active) {
    const options = optionsFor(item, tolerance, locks)
    const next = new Map(states)
    for (const [last, plan] of states) {
      for (const option of options) {
        // 首、尾和相邻切点均须满足最短章节时长
        if (!(option.at - last >= minimum - 1e-9 && duration - option.at >= minimum - 1e-9)) continue
        const candidate: Plan = {
          options: [...plan.options, option],
          anchors: plan.anchors + Number(option.anchor),
          shift: plan.shift + Math.abs(option.at - Number(item.values.at)),
        }
        const stored = next.get(option.at)
        if (!stored || preferred(candidate, stored)) next.set(option.at, candidate)
      }
    }
    states = next
  }

  // 含全部锁定点的方案才可参与优选；锁定点一个都不能舍弃
  const feasiblePlans = [...states.values()].filter(plan =>
    lockedIds.size === 0 || [...lockedIds].every(id => plan.options.some(option => option.item.id === id)))
  const plan = feasiblePlans.reduce((best, choice) => preferred(choice, best) ? choice : best, emptyPlan)
  const cuts = toCuts(plan)
  const chapters = buildChapters(cuts, active, duration)
  const violations = checkViolations(cuts, chapters, minimum, active, locks)
  return { cuts, chapters, anchors: plan.anchors, shift: plan.shift, feasible: violations.length === 0, violations }
}

function buildResult(
  active: Item[], cuts: Cut[], anchors: number, shift: number,
  feasible: boolean, violations: Violation[],
  p: Parameters, locks: Map<string, number>,
): Result {
  const duration = Number(p.duration)
  const minimum = Number(p.minimum)
  const tolerance = Number(p.tolerance)
  const used = new Map(cuts.map(cut => [cut.itemId, cut]))
  const chapters = buildChapters(cuts, active, duration)

  const findings: Finding[] = active.map(item => {
    const cut = used.get(item.id)
    const raw = Number(item.values.at)
    if (!cut) {
      if (locks.has(item.id)) return { id: item.id, title: item.name, detail: `锁定在 ${time(locks.get(item.id)!)} 的切点无法满足最短章节，需要调整锁定位置。`, value: time(locks.get(item.id)!), tone: 'warn' }
      return { id: item.id, title: item.name, detail: '保留这一切点会缩短相邻章节，或与更优方案冲突。', value: time(raw), tone: 'warn' }
    }
    const positionText = cut.locked
      ? (cut.anchor ? '已锁定并贴合静音锚' : '已固定在锁定时间')
      : (cut.anchor ? '贴合静音锚' : '沿用编辑建议')
    return { id: item.id, title: item.name, detail: `从 ${time(raw)} 出发，${positionText}。`, value: time(cut.at), tone: cut.locked ? 'neutral' : 'good' }
  })

  const headline = feasible
    ? `可用切点 ${cuts.length} 处`
    : `当前草稿不可行（${violations.length} 项冲突）`
  const summary = feasible
    ? `已编排 ${chapters.length} 段章节，保留片首与片尾，每段不低于 ${minimum} 秒。`
    : '锁定点与最短章节时长冲突，可恢复上次可行方案或撤销本次改动后继续调整。'
  return {
    headline,
    summary,
    metrics: [
      { label: '章节总数', value: String(chapters.length), detail: `节目长度 ${time(duration)}` },
      { label: '静音锚点', value: String(anchors), detail: `吸附半径 ±${tolerance} s` },
      { label: '位移总量', value: `${shift} s`, detail: '已选切点距编辑建议的偏移之和' },
    ],
    findings,
    feasible,
    solution: { cuts, chapters, anchors, shift, feasible, violations },
    plot: {
      title: '发布章节跨度', unit: 's', variant: 'bars',
      marks: chapters.map(chapter => ({ label: chapter.label, value: chapter.to - chapter.at, limit: minimum, group: chapter.locked ? '已锁定' : undefined })),
    },
  }
}

export function evaluate(items: Item[], p: Parameters, locks: Map<string, number> = new Map()): Result {
  const active = items.filter(item => item.values.include === '采用')
    .sort((left, right) => Number(left.values.at) - Number(right.values.at) || left.id.localeCompare(right.id))
  const solution = planSolution({ items, parameters: p, locks })
  return buildResult(active, solution.cuts, solution.anchors, solution.shift, solution.feasible, solution.violations, p, locks)
}

// 草稿试改：可行时按原优选规则重新补齐其余切点；失败时保留试改切点并给出冲突，锁定点不舍弃
export function evaluateDraft(items: Item[], p: Parameters, tentative: Cut[]): Result {
  const active = items.filter(item => item.values.include === '采用')
    .sort((left, right) => Number(left.values.at) - Number(right.values.at) || left.id.localeCompare(right.id))
  const locks = new Map(tentative.filter(cut => cut.locked).map(cut => [cut.itemId, cut.at]))
  const solution = planSolution({ items, parameters: p, locks })
  if (solution.feasible) {
    return buildResult(active, solution.cuts, solution.anchors, solution.shift, true, [], p, locks)
  }
  // 试改失败：展示当前草稿切点（含未通过的锁定点），并列出全部冲突
  const cuts = [...tentative].sort((left, right) => left.at - right.at || left.itemId.localeCompare(right.itemId))
  const duration = Number(p.duration)
  const minimum = Number(p.minimum)
  const chapters = buildChapters(cuts, active, duration)
  const violations = checkViolations(cuts, chapters, minimum, active, locks)
  const anchors = cuts.reduce((sum, cut) => sum + Number(cut.anchor), 0)
  const rawOf = new Map(active.map(item => [item.id, Number(item.values.at)]))
  const shift = cuts.reduce((sum, cut) => sum + Math.abs(cut.at - (rawOf.get(cut.itemId) ?? cut.at)), 0)
  return buildResult(active, cuts, anchors, shift, false, violations, p, locks)
}
