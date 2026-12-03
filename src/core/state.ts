import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState, migrateLegacy } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import { evaluate, evaluateDraft } from '../domain/analysis'
import type { Cut, Draft, DraftMemento, Item, Parameters, Role, State } from './types'

const HISTORY_LIMIT = 50

function initialState(): State {
  return readState() ?? migrateLegacy() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator', draft: null }
}

function memento(cuts: Cut[]): DraftMemento {
  return { at: new Date().toISOString(), cuts: structuredClone(cuts) }
}

// 记录变更后，草稿里失效的标记切点要一并清理，避免引用已删除记录
function pruneDraft(draft: Draft, items: Item[]): Draft {
  const ids = new Set(items.map(item => item.id))
  if (draft.cuts.every(cut => ids.has(cut.itemId))) return draft
  return {
    ...draft,
    selected: draft.selected.filter(id => ids.has(id)),
    cuts: draft.cuts.filter(cut => ids.has(cut.itemId)),
    history: draft.history.map(entry => ({ ...entry, cuts: entry.cuts.filter(cut => ids.has(cut.itemId)) })),
    lastFeasible: draft.lastFeasible ? { ...draft.lastFeasible, cuts: draft.lastFeasible.cuts.filter(cut => ids.has(cut.itemId)) } : null,
    lastFailed: draft.lastFailed ? { ...draft.lastFailed, cuts: draft.lastFailed.cuts.filter(cut => ids.has(cut.itemId)) } : null,
  }
}

export function createWorkspace() {
  let current: State = initialState()
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  // 以试改切点重算草稿：可行时按原优选规则补齐其余切点，并更新对应备份
  function revise(draft: Draft, tentative: Cut[]): Draft {
    const items = current.items.filter(item => draft.selected.includes(item.id))
    const result = evaluateDraft(items, draft.parameters, tentative)
    const nextCuts = result.solution.cuts
    return {
      ...draft,
      cuts: nextCuts,
      feasible: result.feasible,
      violations: result.solution.violations,
      // 两份备份各自只在对应状态出现时更新，恢复可行后仍可取回未通过草稿
      lastFeasible: result.feasible ? memento(nextCuts) : draft.lastFeasible,
      lastFailed: result.feasible ? draft.lastFailed : memento(tentative),
      updatedAt: new Date().toISOString(),
    }
  }

  // 用备份的切点方案（含锁定状态）还原草稿：切点按原样恢复，只重算可行性与冲突
  function restore(draft: Draft, entry: DraftMemento): Draft {
    const items = current.items.filter(item => draft.selected.includes(item.id))
    const result = evaluateDraft(items, draft.parameters, entry.cuts)
    return {
      ...draft,
      cuts: result.feasible ? structuredClone(entry.cuts) : result.solution.cuts,
      feasible: result.feasible,
      violations: result.solution.violations,
      lastFeasible: result.feasible ? memento(entry.cuts) : draft.lastFeasible,
      lastFailed: result.feasible ? draft.lastFailed : entry,
      updatedAt: new Date().toISOString(),
    }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      const next: State = !item.id
        ? { ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] }
        : { ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) }
      return commit(next.draft ? { ...next, draft: pruneDraft(next.draft!, next.items) } : next)
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const next: State = { ...current, items: current.items.filter(item => item.id !== id) }
      return commit(next.draft ? { ...next, draft: pruneDraft(next.draft!, next.items) } : next)
    },

    // 建立章节编排草稿：先按原优选规则生成首版方案，作为首个可行备份
    startDraft(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      const result = evaluate(items, parameters)
      if (!result.feasible) return '当前参数下没有可行方案，请调整最短章节或节目总长后再建立草稿。'
      const first = memento(result.solution.cuts)
      const draft: Draft = {
        id: crypto.randomUUID(),
        scenario,
        parameters: { ...parameters },
        selected: [...selected],
        cuts: result.solution.cuts,
        feasible: true,
        violations: [],
        history: [first],
        lastFeasible: first,
        lastFailed: null,
        submittedRunId: null,
        updatedAt: new Date().toISOString(),
      }
      return commit({ ...current, draft })
    },
    discardDraft() {
      if (!current.draft) return '当前没有进行中的草稿。'
      return commit({ ...current, draft: null })
    },

    // 拖动切点并锁定：锁定点固定在指定时间，再按原优选规则补齐其余切点
    lockCut(itemId: string, at: number) {
      const draft = current.draft
      if (!draft) return '请先建立章节编排草稿。'
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const duration = Number(draft.parameters.duration)
      if (!Number.isFinite(at) || at < 0 || at > duration) return `锁定时间需在 0 到 ${duration} 秒之间。`
      const tentative: Cut[] = [
        ...draft.cuts.filter(cut => cut.itemId !== itemId),
        { itemId, at, anchor: false, locked: true },
      ]
      const nextDraft = revise(draft, tentative)
      return commit({
        ...current,
        draft: {
          ...nextDraft,
          history: [...draft.history, memento(draft.cuts)].slice(-HISTORY_LIMIT),
        },
      })
    },
    // 解除锁定：切点回到编辑建议与静音锚的候选集合，重新参与优选
    unlockCut(itemId: string) {
      const draft = current.draft
      if (!draft) return '请先建立章节编排草稿。'
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      if (!draft.cuts.some(cut => cut.itemId === itemId && cut.locked)) return '该切点当前未锁定。'
      const tentative = draft.cuts.filter(cut => cut.itemId !== itemId).map(cut => ({ ...cut }))
      const nextDraft = revise(draft, tentative)
      return commit({
        ...current,
        draft: { ...nextDraft, history: [...draft.history, memento(draft.cuts)].slice(-HISTORY_LIMIT) },
      })
    },

    // 撤销一次改动，回到当时的切点方案和锁定状态
    undo() {
      const draft = current.draft
      if (!draft) return '请先建立章节编排草稿。'
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      if (draft.history.length <= 1) return '没有可撤销的改动。'
      const history = draft.history.slice(0, -1)
      const entry = history[history.length - 1]
      const items = current.items.filter(item => draft.selected.includes(item.id))
      const result = evaluateDraft(items, draft.parameters, entry.cuts)
      const nextDraft: Draft = {
        ...draft,
        // 撤销要精确回到当时的切点方案和锁定状态，不用当前数据重新优选
        cuts: result.feasible ? structuredClone(entry.cuts) : result.solution.cuts,
        feasible: result.feasible,
        violations: result.solution.violations,
        history,
        lastFeasible: result.feasible ? memento(entry.cuts) : draft.lastFeasible,
        updatedAt: new Date().toISOString(),
      }
      return commit({ ...current, draft: nextDraft })
    },
    // 恢复上次可行方案（锁定点不挪动、不舍弃）
    restoreFeasible() {
      const draft = current.draft
      if (!draft) return '请先建立章节编排草稿。'
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      if (!draft.lastFeasible) return '还没有保存过可行方案。'
      const nextDraft = restore(draft, draft.lastFeasible)
      return commit({
        ...current,
        draft: { ...nextDraft, history: [...draft.history, memento(draft.cuts)].slice(-HISTORY_LIMIT) },
      })
    },
    // 恢复未通过的草稿，继续在失败的切点和锁定状态上修改
    restoreFailed() {
      const draft = current.draft
      if (!draft) return '请先建立章节编排草稿。'
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      if (!draft.lastFailed) return '还没有试改失败的草稿。'
      const nextDraft = restore(draft, draft.lastFailed)
      return commit({
        ...current,
        draft: { ...nextDraft, history: [...draft.history, memento(draft.cuts)].slice(-HISTORY_LIMIT) },
      })
    },

    // 只有当前草稿可行时才交发布单；重试确认不新增稿件
    submitDraft() {
      if (current.role !== 'reviewer') return '请切换到复核员后提交发布单。'
      const draft = current.draft
      if (!draft) return '当前没有进行中的草稿。'
      if (draft.submittedRunId) {
        const existing = current.runs.find(run => run.id === draft.submittedRunId)
        if (existing) return { runId: existing.id, duplicated: true }
      }
      if (!draft.feasible) return '当前草稿不可行，请先恢复可行方案或调整锁定点。'
      const items = current.items.filter(item => draft.selected.includes(item.id))
      const locks = new Map(draft.cuts.filter(cut => cut.locked).map(cut => [cut.itemId, cut.at]))
      const run = createSnapshot(items, draft.parameters, draft.scenario, locks)
      const next: State = {
        ...current,
        runs: [run, ...current.runs],
        draft: { ...draft, submittedRunId: run.id, updatedAt: new Date().toISOString() },
      }
      const error = commit(next)
      return error || { runId: run.id, duplicated: false }
    },

    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
