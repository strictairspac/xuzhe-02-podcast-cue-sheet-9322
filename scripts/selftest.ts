import './fake-storage'
import assert from 'node:assert/strict'
import { evaluateDraft } from '../src/domain/analysis'
import { seedRecords } from '../src/domain/records'
import { scenarios } from '../src/domain/controls'
import { createWorkspace } from '../src/core/state'
import type { Cut } from '../src/core/types'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log('  ✓ ' + name)
}

const params = scenarios[0].values // duration 420, minimum 45, tolerance 5
const ids = seedRecords.map(item => item.id)

console.log('算法层')
check('无锁定时每段都达到最短时长，片尾完整', () => {
  const result = evaluateDraft(seedRecords, params, [])
  assert.equal(result.feasible, true)
  for (const chapter of result.solution.chapters) {
    assert.ok(chapter.to - chapter.at >= 45, `${chapter.label} 仅 ${chapter.to - chapter.at}s`)
  }
  assert.equal(result.solution.chapters.at(-1)!.to, 420)
})

check('锁定点不挪动、不舍弃，其余切点按优选规则补齐', () => {
  const baseline = evaluateDraft(seedRecords, params, []).solution.cuts
  const target = baseline.find(cut => cut.itemId === 'CU02')!
  const tentative: Cut[] = [...baseline.filter(cut => cut.itemId !== 'CU02'), { itemId: 'CU02', at: 100, anchor: false, locked: true }]
  const result = evaluateDraft(seedRecords, params, tentative)
  assert.equal(result.feasible, true)
  const locked = result.solution.cuts.find(cut => cut.itemId === 'CU02')!
  assert.equal(locked.at, 100)
  assert.equal(locked.locked, true)
  for (const chapter of result.solution.chapters) assert.ok(chapter.to - chapter.at >= 45)
})

check('锁定点挤不出最短章节时判不可行且不舍弃锁定点', () => {
  const baseline = evaluateDraft(seedRecords, params, []).solution.cuts
  const tentative: Cut[] = [
    ...baseline.filter(cut => !['CU01', 'CU02'].includes(cut.itemId)),
    { itemId: 'CU01', at: 30, anchor: false, locked: true },
    { itemId: 'CU02', at: 40, anchor: false, locked: true },
  ]
  const result = evaluateDraft(seedRecords, params, tentative)
  assert.equal(result.feasible, false)
  assert.ok(result.solution.violations.length > 0)
  // 失败结果仍展示两个未通过的锁定点
  assert.deepEqual(result.solution.cuts.filter(c => c.locked).map(c => c.itemId).sort(), ['CU01', 'CU02'])
})

console.log('草稿状态机')
const workspace = createWorkspace()
check('建立草稿得到可行方案并写入浏览器存储', () => {
  const message = workspace.startDraft(params, scenarios[0].name, ids)
  assert.equal(message, '')
  const draft = workspace.state().draft!
  assert.equal(draft.feasible, true)
  assert.ok(draft.history.length === 1)
  assert.ok(workspace.state().draft!.lastFeasible)
})

check('锁定后自动重算，撤销可回到当时的切点与锁定状态', () => {
  const before = structuredClone(workspace.state().draft!.cuts)
  const message = workspace.lockCut('CU02', 100)
  assert.equal(message, '')
  const after = workspace.state().draft!
  assert.equal(after.feasible, true)
  assert.equal(after.cuts.find(c => c.itemId === 'CU02')!.at, 100)
  assert.equal(after.history.length, 2)
  assert.equal(workspace.undo(), '')
  assert.deepEqual(workspace.state().draft!.cuts, before)
})

check('试改失败保留未通过草稿，可恢复上次可行方案', () => {
  assert.equal(workspace.lockCut('CU01', 30), '')
  assert.equal(workspace.lockCut('CU02', 40), '')
  const failed = workspace.state().draft!
  assert.equal(failed.feasible, false)
  assert.ok(failed.lastFailed)
  const failedCuts = failed.cuts.filter(c => c.locked).map(c => c.itemId).sort()
  assert.deepEqual(failedCuts, ['CU01', 'CU02'])
  assert.equal(workspace.restoreFeasible(), '')
  const restored = workspace.state().draft!
  assert.equal(restored.feasible, true)
  // 恢复动作也进入撤销栈
  assert.ok(restored.history.length >= 1)
})

check('可恢复未通过草稿继续修改', () => {
  assert.equal(workspace.restoreFailed(), '')
  const draft = workspace.state().draft!
  assert.equal(draft.feasible, false)
  assert.deepEqual(draft.cuts.filter(c => c.locked).map(c => c.itemId).sort(), ['CU01', 'CU02'])
  // 两个锁定点相互挤压，拖到满足片头与相邻最短时长的位置
  assert.equal(workspace.lockCut('CU01', 60), '')
  assert.equal(workspace.lockCut('CU02', 110), '')
  assert.equal(workspace.state().draft!.feasible, true)
})

check('不可行时禁止交发布单', () => {
  workspace.lockCut('CU01', 30)
  workspace.lockCut('CU02', 40)
  assert.equal(workspace.state().draft!.feasible, false)
  const outcome = workspace.submitDraft()
  assert.equal(typeof outcome, 'string')
  assert.equal(workspace.state().runs.length, 0)
  workspace.restoreFeasible()
})

check('复核员才可提交，重复确认不新增稿件', () => {
  assert.equal(workspace.role('reviewer'), '')
  const runsBefore = workspace.state().runs.length
  const first = workspace.submitDraft()
  assert.equal(typeof first, 'object')
  assert.equal((first as { duplicated: boolean }).duplicated, false)
  assert.equal(workspace.state().runs.length, runsBefore + 1)
  const runId = (first as { runId: string }).runId
  assert.equal(workspace.state().draft!.submittedRunId, runId)
  const second = workspace.submitDraft()
  assert.equal((second as { duplicated: boolean }).duplicated, true)
  assert.equal(workspace.state().runs.length, runsBefore + 1)
  // 提交只生成演算记录，签发仍由复核员在发布单页显式完成
  assert.equal(workspace.state().handoffs.some(h => h.runId === runId), false)
  assert.equal(workspace.sign(runId, '复核通过，锁定点已确认'), '')
  assert.ok(workspace.state().handoffs.some(h => h.runId === runId))
})

check('关掉页面重开（新工作区实例）仍能接着改', () => {
  const reopened = createWorkspace()
  const draft = reopened.state().draft!
  assert.ok(draft)
  assert.equal(draft.submittedRunId, workspace.state().draft!.submittedRunId)
  assert.ok(draft.history.length > 0)
  assert.ok(draft.lastFeasible)
  // 旧版 v1 存储迁移不影响新数据
  assert.equal(reopened.state().runs.length, workspace.state().runs.length)
})

check('录入员不能提交发布单', () => {
  assert.equal(workspace.role('operator'), '')
  const outcome = workspace.submitDraft()
  assert.equal(typeof outcome, 'string')
})

check('删除记录会清理草稿中对应切点', () => {
  workspace.role('operator')
  const cu01 = seedRecords.find(item => item.id === 'CU01')!
  assert.equal(workspace.remove(cu01.id), '')
  const draft = workspace.state().draft!
  assert.ok(!draft.cuts.some(cut => cut.itemId === 'CU01'))
  assert.ok(!draft.selected.includes('CU01'))
})

check('草稿期间修改记录，撤销仍精确回到当时的切点与锁定状态', () => {
  const fresh = createWorkspace()
  fresh.role('operator')
  fresh.startDraft(params, scenarios[0].name, ids)
  const initialCuts = structuredClone(fresh.state().draft!.cuts)
  fresh.lockCut('CU02', 100)
  // 移动另一条标记的编辑建议，再撤销：历史备份不受当前数据影响
  const cu03 = fresh.state().items.find(item => item.id === 'CU03')!
  fresh.save({ ...cu03, values: { ...cu03.values, at: 170 } })
  assert.equal(fresh.undo(), '')
  assert.deepEqual(fresh.state().draft!.cuts, initialCuts)
})

console.log(`\n全部通过：${passed} 项检查`)
