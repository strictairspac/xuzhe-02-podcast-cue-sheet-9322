import { useState } from 'react'
import { Link } from 'react-router-dom'
import { meta } from '../core/workspace'
import { controls, scenarios } from '../domain/controls'
import { useWorkspace, workspace } from '../store'
import { Button } from '../library'
import FieldInput from '../components/FieldInput'
import DraftEditor from '../components/DraftEditor'
import ScenarioPicker from '../components/ScenarioPicker'
import SectionHead from '../components/SectionHead'

export default function Workbench() {
  const { items, role, runs, draft } = useWorkspace()
  const [scenarioIndex, setScenario] = useState(0)
  const [values, setValues] = useState({ ...scenarios[0].values })
  const [excluded, setExcluded] = useState<string[]>([])
  const [error, setError] = useState('')
  function choose(index: number) {
    setScenario(index)
    setValues({ ...scenarios[index].values })
    setError('')
  }
  function toggle(id: string) {
    setExcluded(excluded.includes(id) ? excluded.filter(value => value !== id) : [...excluded, id])
  }
  return <main>
    <SectionHead title={meta.modules[2]} hint="建立草稿后拖动切点并锁定时间，其余切点按原优选规则自动补齐；草稿在本地持续保存。" />
    {draft ? <DraftEditor draft={draft} /> : <div className="work-grid">
      <form className="panel" noValidate onSubmit={event => {
        event.preventDefault()
        const message = workspace.startDraft(
          values,
          scenarios[scenarioIndex].name,
          items.filter(item => !excluded.includes(item.id)).map(item => item.id),
        )
        setError(typeof message === 'string' ? message : '')
      }}>
        <h2>建立编排草稿</h2><ScenarioPicker active={scenarioIndex} onChoose={choose} />
        <div className="form-grid compact">
          {controls.map(field => <FieldInput key={field.key} field={field} value={values[field.key] ?? ''}
            onValue={value => setValues({ ...values, [field.key]: value })} />)}
        </div>
        <fieldset className="checklist"><legend>输入记录</legend>
          {items.map(item => <label key={item.id}><input type="checkbox" checked={!excluded.includes(item.id)} onChange={() => toggle(item.id)} />{item.name}</label>)}
        </fieldset>
        <div className="actions">
          <Button primary type="submit" disabled={role === 'reader'}>生成切点方案并建立草稿</Button>
          {runs.length > 0 && <Link className="app-link" to="/handoff">转到{meta.modules[3]}</Link>}
        </div>
        {error && <p className="feedback" role="alert">{error}</p>}
      </form>
      <section className="panel">
        <h2>编排规则</h2>
        <p>{meta.method}</p>
        <ul className="inline-list">
          <li>按编辑建议顺序枚举自身与容差内静音锚，动态规划优选切点。</li>
          <li>锁定点不挪动、不舍弃；从片头到片尾每段都达到最短时长。</li>
          <li>试改失败可恢复未通过草稿或上次可行方案，撤销可回到当时的切点与锁定状态。</li>
          <li>只有当前草稿可行时才能交发布单，重试确认不会新增稿件。</li>
        </ul>
      </section>
    </div>}
  </main>
}
