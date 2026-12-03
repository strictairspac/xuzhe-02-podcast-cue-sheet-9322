// 端到端冒烟：通过 Chromium DevTools Protocol 驱动页面，验证完整编排流程
// 用法：node scripts/e2e-smoke.mjs <origin>
import { spawn } from 'node:child_process'

const base = process.argv[2] ?? process.env.E2E_ORIGIN ?? 'http://127.0.0.1:4173'
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function launch() {
  const port = 9333
  const chrome = spawn('chromium', [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    `--remote-debugging-port=${port}`, '--user-data-dir=/tmp/cdp-profile', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'ignore'] })
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) break
    } catch { /* 等待浏览器启动 */ }
    await sleep(150)
  }
  // 直接连接页面 target 的 WebSocket，页面域命令无需会话路由
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const page = targets.find(target => target.type === 'page')
  return { chrome, wsUrl: page.webSocketDebuggerUrl }
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let id = 0
  const pending = new Map()
  ws.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      message.error ? reject(new Error(message.error.message)) : resolve(message.result)
    }
  }
  function send(method, params = {}) {
    const callId = ++id
    ws.send(JSON.stringify({ id: callId, method, params }))
    return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }))
  }
  return { send, close: () => ws.close() }
}

const assertions = []
function check(name, condition) {
  assertions.push([name, Boolean(condition)])
  if (!condition) throw new Error('断言失败：' + name)
  console.log('  ✓ ' + name)
}

const { chrome, wsUrl } = await launch()
try {
  const client = await connect(wsUrl)
  const send = (method, params = {}) => client.send(method, params)
  await send('Page.enable')
  await send('Runtime.enable')
  // 固定大视口，保证时间轴在可命中范围内
  await send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 1400, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: base + '/workbench' })
  await sleep(1200)

  const evalJs = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }
  const click = async (expression) => evalJs(`(() => { const el = ${expression}; el.click(); return true })()`)

  console.log('端到端流程')
  check('浏览器环境支持 PointerEvent', await evalJs(`typeof PointerEvent === 'function'`))
  check('初始为建立草稿表单', (await evalJs(`document.querySelector('button.app-button.primary').textContent`)).includes('建立草稿'))

  await click(`document.querySelector('button.app-button.primary')`)
  await sleep(300)
  check('建立草稿后出现时间轴', await evalJs(`Boolean(document.querySelector('.timeline'))`))
  check('草稿状态为可行', await evalJs(`[...document.querySelectorAll('.pill')].some(el => el.textContent.includes('可行'))`))
  check('录入员无法提交', await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('保存发布清单'))?.disabled === true`))

  // 制造冲突：前两个标记锁到 30/40 秒（React onBlur 由 focusout 驱动）
  check('每条标记都有锁定操作', await evalJs(`Number(document.querySelectorAll('.timeline-actions .text-button').length)`) >= 3)
  await evalJs(`
    const setValue = (input, value) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(input, String(value))
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    }
    const rows = [...document.querySelectorAll('.timeline-row')]
    setValue(rows[0].querySelector('.timeline-time input'), 30)
    setValue(rows[1].querySelector('.timeline-time input'), 40)
  `)
  await sleep(300)
  check('冲突后显示不可行状态', await evalJs(`[...document.querySelectorAll('.pill')].some(el => el.textContent.includes('不可行'))`))
  check('列出可行性冲突', await evalJs(`Number(document.querySelectorAll('.violation-list li').length)`) >= 1)
  check('未通过的锁定点仍保留在时间轴', await evalJs(`Number(document.querySelectorAll('.cut-handle.locked').length)`) === 2)

  // 恢复上次可行方案
  await click(`[...document.querySelectorAll('button')].find(b => b.textContent === '恢复上次可行方案')`)
  await sleep(300)
  check('恢复后回到可行', await evalJs(`![...document.querySelectorAll('.pill')].some(el => el.textContent.includes('不可行'))`))
  check('可再次恢复未通过草稿', await evalJs(`![...document.querySelectorAll('button')].find(b => b.textContent === '恢复未通过草稿').disabled`))

  // 真实指针拖拽第三行：按下、移动、松开，应锁定且只占一步撤销
  const undoStepsBefore = await evalJs(`Number((document.querySelector('.draft-meta').textContent.match(/可撤销步骤\\s*(\\d+)/) || [0, 0])[1])`)
  const rect = await evalJs(`(() => {
    const line = document.querySelectorAll('.timeline-row')[2].querySelector('.timeline-line')
    line.scrollIntoView({ block: 'center' })
    const r = line.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })()`)
  const y = rect.y + rect.h / 2
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x + rect.w * 0.25, y, button: 'left', buttons: 1, clickCount: 1, pointerType: 'mouse' })
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + rect.w * 0.5, y, button: 'none', buttons: 1, pointerType: 'mouse' })
  await sleep(100)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + rect.w * 0.5, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'mouse' })
  await sleep(300)
  check('拖拽后出现锁定切点', await evalJs(`Number(document.querySelectorAll('.cut-handle.locked').length)`) >= 1)
  const undoStepsAfter = await evalJs(`Number((document.querySelector('.draft-meta').textContent.match(/可撤销步骤\\s*(\\d+)/) || [0, 0])[1])`)
  check('一次拖拽只产生一步撤销记录', undoStepsAfter === undoStepsBefore + 1)

  // 撤销一步
  await click(`[...document.querySelectorAll('button')].find(b => b.textContent === '撤销一步')`)
  await sleep(200)
  check('撤销后步骤计数减少', await evalJs(`Number((document.querySelector('.draft-meta').textContent.match(/可撤销步骤\\s*(\\d+)/) || [0, 0])[1])`) === undoStepsBefore)

  // 确保可行后切复核员提交
  await click(`[...document.querySelectorAll('button')].find(b => b.textContent === '恢复上次可行方案')`)
  await sleep(200)
  check('当前草稿可行才可提交', await evalJs(`![...document.querySelectorAll('.pill')].some(el => el.textContent.includes('不可行'))`))
  await evalJs(`
    const select = document.querySelector('.switch-role select')
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
    setter.call(select, 'reviewer')
    select.dispatchEvent(new Event('change', { bubbles: true }))
  `)
  await sleep(200)
  check('复核员的提交按钮可用', await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('保存发布清单'))?.disabled !== true`))
  await click(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('保存发布清单'))`)
  await sleep(300)
  check('提交后出现已交发布单标记', await evalJs(`[...document.querySelectorAll('.pill')].some(el => el.textContent.includes('已交发布单'))`))
  check('按钮变为重试确认', await evalJs(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('重试确认'))`))

  const runsAfterFirst = await evalJs(`JSON.parse(localStorage.getItem('xuzhe-02-podcast-cue-sheet:workspace:v2')).runs.length`)
  await click(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('重试确认'))`)
  await sleep(300)
  const runsAfterSecond = await evalJs(`JSON.parse(localStorage.getItem('xuzhe-02-podcast-cue-sheet:workspace:v2')).runs.length`)
  check('重试确认不新增稿件', runsAfterFirst === runsAfterSecond)

  await send('Page.navigate', { url: base + '/handoff' })
  await sleep(800)
  check('发布单页展示演算历史', await evalJs(`Number(document.querySelectorAll('.run-choice').length)`) >= runsAfterFirst)
  check('v2 本地存储包含草稿', await evalJs(`Boolean(JSON.parse(localStorage.getItem('xuzhe-02-podcast-cue-sheet:workspace:v2')).draft)`))

  client.close()
} finally {
  chrome.kill()
}
console.log(`\n端到端冒烟通过：${assertions.length} 项检查`)
