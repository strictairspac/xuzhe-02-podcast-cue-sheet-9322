import { meta } from './workspace'
import type { Result, State } from './types'

const key = meta.slug + ':workspace:v2'
const legacyKey = meta.slug + ':workspace:v1'

// 旧版演算结果缺少可行性与切点方案字段，读取时按“可行”补齐，避免历史记录无法打开
function normalizeResult(result: Partial<Result> | undefined): Result | undefined {
  if (!result || !result.plot || !Array.isArray(result.metrics) || !Array.isArray(result.findings)) return undefined
  if (result.feasible !== undefined && result.solution) return result as Result
  const chapters = [{ label: '历史记录', at: 0, to: 0 }]
  return {
    headline: result.headline ?? '历史演算',
    summary: result.summary ?? '升级前保存的演算记录。',
    metrics: result.metrics,
    findings: result.findings,
    plot: result.plot,
    feasible: true,
    solution: { cuts: [], chapters, anchors: 0, shift: 0, feasible: true, violations: [] },
  }
}

function normalizeState(data: State): State | undefined {
  if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
  if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
  const runs = data.runs
    .map(run => ({ ...run, result: normalizeResult(run.result) }))
    .filter((run): run is State['runs'][number] => Boolean(run.result))
  return { ...data, runs, draft: data.draft ?? null }
}

export function readState(): State | undefined {
  try {
    return normalizeState(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return undefined
  }
}

// 首次升级到带草稿的版本时，保留旧版演算与签发记录
export function migrateLegacy(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(legacyKey) ?? 'null')
    const normalized = normalizeState(data)
    return normalized ? { ...normalized, draft: null } : undefined
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
