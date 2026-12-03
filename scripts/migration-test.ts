import './fake-storage'
import assert from 'node:assert/strict'
import { seedRecords } from '../src/domain/records'

// 模拟旧版 v1 工作区数据：无 draft 字段，演算结果也没有 feasible / solution
const legacyResult = {
  headline: '可用切点 3 处',
  summary: '旧版结论',
  metrics: [],
  findings: [],
  plot: { title: '发布章节跨度', unit: 's', variant: 'bars', marks: [] },
}
const legacy = { items: seedRecords, runs: [{ id: 'old-run', at: new Date().toISOString(), scenario: '常规发布', parameters: {}, inputs: [], result: legacyResult }], handoffs: [], role: 'operator' }
localStorage.setItem('xuzhe-02-podcast-cue-sheet:workspace:v1', JSON.stringify(legacy))

const { createWorkspace } = await import('../src/core/state')
const workspace = createWorkspace()
assert.equal(workspace.state().draft, null)
assert.equal(workspace.state().runs.length, 1)
assert.equal(workspace.state().runs[0].id, 'old-run')
assert.equal(workspace.state().runs[0].result.feasible, true)
assert.deepEqual(workspace.state().runs[0].result.solution.violations, [])
console.log('✓ 旧版 v1 存储迁移成功，演算与签发记录保留，旧结果已规范化')

// 首次写入后应落到 v2 键，且再次打开读取 v2
workspace.role('reviewer')
assert.ok(localStorage.getItem('xuzhe-02-podcast-cue-sheet:workspace:v2'))
const reopened = createWorkspace()
assert.equal(reopened.state().role, 'reviewer')
assert.equal(reopened.state().draft, null)
assert.equal(reopened.state().runs[0].result.feasible, true)
console.log('✓ 升级后写入 v2 键，重新打开状态一致')

// 损坏的存储应回退到初始状态而不是抛错
localStorage.setItem('xuzhe-02-podcast-cue-sheet:workspace:v2', '{not-json')
const { readState } = await import('../src/core/storage')
assert.equal(readState(), undefined)
console.log('✓ 损坏存储安全回退')
