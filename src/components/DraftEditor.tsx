import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { evaluateDraft } from '../domain/analysis'
import { meta, rowTime } from '../core/workspace'
import type { Draft } from '../core/types'
import { useWorkspace, workspace } from '../store'
import { Button, StatusPill } from '../library'
import ResultPanel from './ResultPanel'
import Timeline from './Timeline'

export default function DraftEditor({ draft }: { draft: Draft }) {
  const { items, role } = useWorkspace()
  const [error, setError] = useState('')
  const readOnly = role === 'reader'
  const draftItems = useMemo(
    () => draft.selected.map(id => items.find(item => item.id === id)).filter((item): item is NonNullable<typeof item> => Boolean(item)),
    [draft.selected, items],
  )
  const result = useMemo(
    () => evaluateDraft(draftItems, draft.parameters, draft.cuts),
    [draftItems, draft.parameters, draft.cuts],
  )
  const activeItems = draftItems.filter(item => item.values.include === '采用')
    .sort((left, right) => Number(left.values.at) - Number(right.values.at) || left.id.localeCompare(right.id))

  function guard(message: string) {
    if (message) setError(message)
    else setError('')
  }

  return <div className="draft-editor">
    <section className="panel">
      <div className="actions">
        <h2>草稿 · {draft.scenario}</h2>
        <StatusPill tone={draft.feasible ? 'good' : 'warn'}>{draft.feasible ? '可行' : '不可行'}</StatusPill>
        {draft.submittedRunId && <StatusPill tone="neutral">已交发布单</StatusPill>}
      </div>
      <p className="draft-meta">最近改动 {rowTime(draft.updatedAt)} · 可撤销步骤 {Math.max(0, draft.history.length - 1)} 次 · 锁定切点 {draft.cuts.filter(cut => cut.locked).length} 处</p>
      <Timeline items={activeItems} cuts={draft.cuts} parameters={draft.parameters} disabled={readOnly}
        onLock={(itemId, at) => guard(workspace.lockCut(itemId, at))}
        onUnlock={itemId => guard(workspace.unlockCut(itemId))} />
      {!draft.feasible && <ul className="violation-list" aria-label="可行性冲突">
        {result.solution.violations.map((violation, index) => <li key={index}><strong>{violation.label}</strong><span>{violation.detail}</span></li>)}
      </ul>}
      <div className="actions action-row">
        <Button disabled={readOnly || draft.history.length <= 1} onClick={() => guard(workspace.undo())}>撤销一步</Button>
        <Button disabled={readOnly || !draft.lastFeasible} onClick={() => guard(workspace.restoreFeasible())}>恢复上次可行方案</Button>
        <Button disabled={readOnly || !draft.lastFailed} onClick={() => guard(workspace.restoreFailed())}>恢复未通过草稿</Button>
        <Button disabled={readOnly} onClick={() => guard(workspace.discardDraft())}>放弃草稿</Button>
      </div>
      <p className="draft-backup">草稿、撤销记录与两份备份都保存在本站浏览器存储，关掉页面后重新打开仍可接着改。</p>
    </section>

    <ResultPanel result={result} />

    <section className="panel">
      <div className="actions"><h2>交发布单</h2><StatusPill tone={draft.feasible ? 'good' : 'warn'}>{draft.feasible ? '满足最短时长' : '草稿不可行，禁止提交'}</StatusPill></div>
      <p>只有当前草稿可行时才能提交；同一份草稿重复确认不会新增稿件。提交后在发布单页面由复核员填写交接说明并签发。</p>
      <div className="actions action-row">
        <Button primary disabled={role !== 'reviewer' || !draft.feasible} onClick={() => {
          const outcome = workspace.submitDraft()
          if (typeof outcome === 'string') setError(outcome)
          else setError('')
        }}>{draft.submittedRunId ? '重试确认（不新增稿件）' : meta.handoff}</Button>
        {draft.submittedRunId && <Link className="app-link" to="/handoff">查看发布单 →</Link>}
      </div>
      {error && <p className="feedback" role="alert">{error}</p>}
      {role !== 'reviewer' && <p>请切换到复核员后提交发布单。</p>}
    </section>
  </div>
}