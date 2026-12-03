// 测试用内存版 Web Storage，在任何业务模块读取前就位
const memory = new Map<string, string>()
globalThis.localStorage = {
  get length() { return memory.size },
  clear: () => memory.clear(),
  getItem: (key: string) => memory.has(key) ? memory.get(key)! : null,
  key: (index: number) => [...memory.keys()][index] ?? null,
  removeItem: (key: string) => { memory.delete(key) },
  setItem: (key: string, value: string) => { memory.set(key, String(value)) },
}
