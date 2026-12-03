import type { Result } from '../core/types'
import { StatusPill } from '../library'
import MetricsStrip from './MetricsStrip'
import PlotPanel from './PlotPanel'

export default function ResultPanel({ result }: { result: Result }) {
  return <div className="result-stack" data-testid="result">
    <section className="panel">
      <div className="actions"><h2>{result.headline}</h2>
        <StatusPill tone={result.feasible ? 'good' : 'warn'}>{result.feasible ? '方案可行' : '存在冲突'}</StatusPill>
      </div>
      <p>{result.summary}</p>
      {!result.feasible && result.solution.violations.length > 0 && <ul className="violation-list">
        {result.solution.violations.map((violation, index) => <li key={index}><strong>{violation.label}</strong><span>{violation.detail}</span></li>)}
      </ul>}
      <MetricsStrip metrics={result.metrics} />
    </section>
    <section className="panel"><PlotPanel plot={result.plot} />
      <ul className="findings">{result.findings.map(finding => <li key={finding.id}>
        <div><h3>{finding.title}</h3><p>{finding.detail}</p></div><StatusPill tone={finding.tone}>{finding.value}</StatusPill>
      </li>)}</ul>
    </section>
  </div>
}
