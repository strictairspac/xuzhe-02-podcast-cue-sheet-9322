export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack' }

// 一条切点：关联启用标记 itemId，落在 at 秒；anchor 表示贴合静音锚，locked 表示已锁定
export type Cut = { itemId: string; at: number; anchor: boolean; locked: boolean }
// 可复核的章节段落：label 为章节名，at 为起始秒，to 为下一切点或片长
export type Chapter = { label: string; at: number; to: number; locked?: boolean }
export type Violation = { label: string; detail: string }
export type Solution = {
  cuts: Cut[]
  chapters: Chapter[]
  anchors: number
  shift: number
  feasible: boolean
  violations: Violation[]
}
export type Result = {
  headline: string
  summary: string
  metrics: Metric[]
  findings: Finding[]
  plot: Plot
  feasible: boolean
  solution: Solution
}
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }

// 草稿的可撤销快照：切点方案 + 锁定状态
export type DraftMemento = { at: string; cuts: Cut[] }
export type Draft = {
  id: string
  scenario: string
  parameters: Parameters
  selected: string[]
  cuts: Cut[]
  feasible: boolean
  violations: Violation[]
  history: DraftMemento[]
  lastFeasible: DraftMemento | null
  lastFailed: DraftMemento | null
  submittedRunId: string | null
  updatedAt: string
}
export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role; draft: Draft | null }
