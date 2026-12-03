import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {"key": "duration", "label": "节目总长", "type": "number", "unit": "s", "min": 1, "max": 3600, "step": 1},
  {"key": "minimum", "label": "最短章节", "type": "number", "unit": "s", "min": 1, "max": 900, "step": 1},
  {"key": "tolerance", "label": "静音匹配半径", "type": "number", "unit": "s", "min": 0, "max": 60, "step": 1},
]

export const scenarios: Scenario[] = [
  {"name": "常规发布", "description": "章节长度至少 45 秒，静音容差 5 秒。", "values": {"duration": 420, "minimum": 45, "tolerance": 5}},
  {"name": "紧凑发布", "description": "保留短过渡，允许 8 秒内的静音吸附。", "values": {"duration": 420, "minimum": 22, "tolerance": 8}},
  {"name": "片段预审", "description": "缩短片长，复核截短后不够长度的尾章。", "values": {"duration": 300, "minimum": 35, "tolerance": 4}},
]
