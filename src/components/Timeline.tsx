import { useRef, useState } from 'react'
import type { Cut, Item, Parameters } from '../core/types'
import { time } from '../domain/analysis'

type Props = {
  items: Item[]
  cuts: Cut[]
  parameters: Parameters
  disabled: boolean
  onLock: (itemId: string, at: number) => void
  onUnlock: (itemId: string) => void
}

// 数字输入在回车或失焦时才提交，避免逐字输入刷爆撤销栈
function TimeInput({ value, max, disabled, onCommit }: { value: number; max: number; disabled: boolean; onCommit: (at: number) => void }) {
  const [text, setText] = useState(String(value))
  const [synced, setSynced] = useState(value)
  // 外部值变化（拖动、撤销、恢复）时同步输入框，编辑中不打断
  if (synced !== value) {
    setSynced(value)
    setText(String(value))
  }
  function commit() {
    const next = Number(text)
    if (Number.isFinite(next)) onCommit(Math.min(max, Math.max(0, Math.round(next))))
    else setText(String(value))
  }
  return <label className="timeline-time">
    <input type="number" min={0} max={max} step={1} value={text} disabled={disabled}
      aria-label="锁定时间（秒）"
      onChange={event => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit() } }} />
    <small>{time(value)}</small>
  </label>
}

export default function Timeline({ items, cuts, parameters, disabled, onLock, onUnlock }: Props) {
  const duration = Number(parameters.duration)
  const minimum = Number(parameters.minimum)
  const trackRef = useRef<HTMLOListElement>(null)
  const [drag, setDrag] = useState<{ itemId: string; at: number } | null>(null)
  const byId = new Map(cuts.map(cut => [cut.itemId, cut]))

  function ratioToSeconds(event: React.PointerEvent) {
    const track = trackRef.current
    if (!track) return 0
    const rect = track.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    return Math.round(ratio * duration)
  }

  return <figure className="timeline" aria-label="章节时间轴，可拖动锁定切点">
    <figcaption>拖动标记到目标时间并锁定；锁定点不挪动、不舍弃，其余切点按原优选规则补齐。
      <span className="chart-unit">节目总长 {time(duration)} · 最短章节 {minimum} s</span>
    </figcaption>
    <ol className="timeline-track" ref={trackRef} data-dragging={Boolean(drag)}>
      {items.map(item => {
        const raw = Number(item.values.at)
        const silence = Number(item.values.silence)
        const cut = byId.get(item.id)
        const at = drag?.itemId === item.id ? drag.at : (cut?.at ?? raw)
        const position = Math.min(100, Math.max(0, (at / duration) * 100))
        const anchorPosition = Math.min(100, Math.max(0, (silence / duration) * 100))
        return <li className="timeline-row" key={item.id}>
          <span className="timeline-name" title={item.name}>{item.name}{cut?.locked && <em className="lock-badge">已锁定</em>}</span>
          <span className="timeline-line"
            onPointerDown={event => {
              if (disabled) return
              event.preventDefault()
              event.currentTarget.setPointerCapture(event.pointerId)
              setDrag({ itemId: item.id, at: ratioToSeconds(event) })
            }}
            onPointerMove={event => {
              if (disabled || drag?.itemId !== item.id) return
              setDrag({ itemId: item.id, at: ratioToSeconds(event) })
            }}
            onPointerUp={event => {
              if (disabled || drag?.itemId !== item.id) return
              const finalAt = ratioToSeconds(event)
              setDrag(null)
              onLock(item.id, finalAt)
            }}
            onPointerCancel={() => { if (drag?.itemId === item.id) setDrag(null) }}
            role={disabled ? undefined : 'slider'}
            aria-label={`${item.name} 锁定时间`}
            aria-valuemin={0} aria-valuemax={duration} aria-valuenow={at}
            aria-disabled={disabled || undefined}
            tabIndex={disabled ? -1 : 0}
            onKeyDown={event => {
              if (disabled) return
              if (event.key === 'ArrowLeft') { event.preventDefault(); onLock(item.id, Math.max(0, at - 1)) }
              if (event.key === 'ArrowRight') { event.preventDefault(); onLock(item.id, Math.min(duration, at + 1)) }
            }}>
            <span className="silence-tick" style={{ left: anchorPosition + '%' }} title={`静音锚 ${time(silence)}`} />
            <span className={'cut-handle' + (cut?.locked || drag?.itemId === item.id ? ' locked' : '')} style={{ left: position + '%' }} />
          </span>
          <TimeInput key={item.id} value={at} max={duration} disabled={disabled} onCommit={next => onLock(item.id, next)} />
          <span className="timeline-actions">
            {cut?.locked
              ? <button type="button" className="text-button" disabled={disabled} onClick={() => onUnlock(item.id)}>解除锁定</button>
              : <button type="button" className="text-button" disabled={disabled} onClick={() => onLock(item.id, at)}>锁定在此</button>}
          </span>
        </li>
      })}
    </ol>
  </figure>
}
