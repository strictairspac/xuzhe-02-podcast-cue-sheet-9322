import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {"key": "at", "label": "编辑建议", "type": "number", "unit": "s", "min": 0, "max": 3600, "step": 1},
  {"key": "silence", "label": "静音锚点", "type": "number", "unit": "s", "min": 0, "max": 3600, "step": 1},
  {"key": "include", "label": "编排状态", "type": "select", "options": ["采用", "保留原稿"]},
]

export const seedRecords: Item[] = [
  {"id": "CU01", "name": "开场寒暄", "group": "主持人", "values": {"at": 28, "silence": 31, "include": "采用"}, "note": "开场问候后的留白是预留起点。"},
  {"id": "CU02", "name": "桥下回声", "group": "嘉宾", "values": {"at": 92, "silence": 94, "include": "采用"}, "note": "94 秒留白位于嘉宾长句之后。"},
  {"id": "CU03", "name": "老城区巷口", "group": "嘉宾", "values": {"at": 158, "silence": 154, "include": "采用"}, "note": "录音师建议绕开上一句的短尾音。"},
  {"id": "CU04", "name": "返场提示", "group": "主持人", "values": {"at": 180, "silence": 185, "include": "采用"}, "note": "紧凑版本有时保留这一过渡。"},
  {"id": "CU05", "name": "旁听者补充", "group": "嘉宾", "values": {"at": 268, "silence": 274, "include": "采用"}, "note": "静音位置偏后，适合短章节版。"},
  {"id": "CU06", "name": "片尾前引导", "group": "主持人", "values": {"at": 386, "silence": 390, "include": "保留原稿"}, "note": "保留片尾配乐和最后一段引导。"},
]
