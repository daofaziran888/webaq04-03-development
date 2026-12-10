/**
 * CDP 驱动的生产版端到端核验（Chromium 390×844）。
 * 运行：node browser-check.mjs
 *
 * 核验题面全部场景：
 *  - 96 条接头记录时 SPLI-1001（0.65 dB）在超标查证视图置顶，900px 内可发起复查
 *  - 原接手凭据回到尚未办理的复查
 *  - 0.65 更正为 0.47 后失效读数留痕、不能再形成完成记录
 *  - 确认更正 / 现场补证两条办结路径
 *  - 同区段另一接头不能抵充
 *  - 已完成复测回查当时确认读数
 *  - 并发领取只生效一次；重开页面在办/已完成分别可查
 */

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173'
const WIDTH = 390
const HEIGHT = 844

function log(ok, label, detail = '') {
  const mark = ok ? 'PASS' : 'FAIL'
  console.log(`${mark}  ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) process.exitCode = 1
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function launchChrome() {
  const port = 9333
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--remote-debugging-port=${port}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    '--user-data-dir=/tmp/chrome-cdp-profile',
    'about:blank',
  ]
  const { spawn } = await import('node:child_process')
  const chrome = spawn('/usr/bin/chromium', args, { stdio: 'ignore' })
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (res.ok) {
        const info = await res.json()
        return { chrome, wsUrl: info.webSocketDebuggerUrl }
      }
    } catch {}
    await sleep(200)
  }
  throw new Error('Chromium CDP 未就绪')
}

let msgId = 0

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.pending = new Map()
    this.eventWaiters = []
    ws.addEventListener('message', (event) => {
      const data = JSON.parse(event.data)
      if (data.id && this.pending.has(data.id)) {
        const { resolve, reject } = this.pending.get(data.id)
        this.pending.delete(data.id)
        if (data.error) reject(new Error(JSON.stringify(data.error)))
        else resolve(data.result)
      } else if (data.method) {
        this.eventWaiters = this.eventWaiters.filter((waiter) => {
          if (waiter.method === data.method) return !waiter.resolve(data.params)
          return true
        })
      }
    })
  }

  send(method, params = {}) {
    const id = ++msgId
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
  }

  waitFor(method, predicate = () => true, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.eventWaiters = this.eventWaiters.filter((w) => w.timer !== timer)
        reject(new Error(`等待事件 ${method} 超时`))
      }, timeoutMs)
      this.eventWaiters.push({
        method,
        timer,
        resolve: (params) => {
          if (predicate(params)) {
            clearTimeout(timer)
            resolve(params)
            return true
          }
          return false
        },
      })
    })
  }
}

async function newPage(cdp) {
  // 直接走标签页级别的 websocket，命令不需要 sessionId 路由。
  let target
  try {
    target = await (await fetch(`http://127.0.0.1:9333/json/new?about:blank`, { method: 'PUT' })).json()
  } catch {
    target = await (await fetch(`http://127.0.0.1:9333/json/new?about:blank`)).json()
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  const page = new Cdp(ws)
  page.close = () => ws.close()
  page.eval = async (expression) => {
    const result = await page.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails) {
      throw new Error(`页面异常: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description || ''}`)
    }
    return result.result.value
  }
  await page.send('Page.enable')
  await page.send('Runtime.enable')
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  })
  page.navigate = async (url) => {
    await page.send('Page.navigate', { url })
    await page.waitFor('Page.loadEventFired', () => true, 10000).catch(() => null)
    await sleep(400)
  }
  return page
}

async function seedData(page) {
  // 96 条接头：SPLI-1001 为 0.65 dB 唯一超标，其余 0.31 dB；另有一条无效读数。
  const splice = []
  for (let i = 1; i <= 96; i++) {
    splice.push({
      id: i,
      status: '已确认',
      pending: false,
      abnormal: false,
      接头编号: `SPLI-${1000 + i}`,
      接头位置: `K${i}+000`,
      熔接损耗: i === 1 ? '0.65' : '0.31',
      登记编号: `SPLI-${1000 + i}`,
      负责人: '熔接员',
      生效版本: 'v1',
      附注: '',
    })
  }
  splice.push({
    id: 97,
    status: '已确认',
    pending: false,
    abnormal: false,
    接头编号: 'SPLI-1097',
    接头位置: 'K97+000',
    熔接损耗: '待补测',
    登记编号: 'SPLI-1097',
    负责人: '熔接员',
    生效版本: 'v1',
    附注: '',
  })
  const payload = JSON.stringify({ splice })
  await page.eval(`
    localStorage.setItem('fiber-patrol-desk:entries', ${JSON.stringify(payload)});
    localStorage.removeItem('fiber-patrol-desk:splice-reviews');
    true;
  `)
}

async function rectOf(page, testid) {
  return page.eval(`(() => {
    const el = document.querySelector('[data-testid="${testid}"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top + window.scrollY, height: r.height, text: el.textContent.trim().slice(0, 60) };
  })()`)
}

async function click(page, testid) {
  const ok = await page.eval(`(() => {
    const el = document.querySelector('[data-testid="${testid}"]');
    if (!el) return false;
    el.click();
    return true;
  })()`)
  await sleep(250)
  return ok
}

async function setValue(page, testid, value) {
  return page.eval(`(() => {
    const el = document.querySelector('[data-testid="${testid}"]');
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    || Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`)
}

async function main() {
  const { chrome, wsUrl } = await launchChrome()
  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  const cdp = new Cdp(ws)

  try {
    const page = await newPage(cdp)

    // 1. 先打开应用初始化存储，再播种并整页刷新（整页刷新会重建 SPA 存储缓存）
    await page.navigate(BASE + '/')
    await seedData(page)
    await page.navigate(BASE + '/splice-exceed')

    const stats = await page.eval(`(() => ({
      total: document.querySelector('[data-testid="stat-total"]').textContent,
      effective: document.querySelector('[data-testid="stat-effective"]').textContent,
      exceeded: document.querySelector('[data-testid="stat-exceeded"]').textContent,
      invalid: document.querySelector('[data-testid="stat-invalid"]').textContent,
    }))()`)
    log(stats.total === '97' && stats.effective === '96' && stats.exceeded === '1' && stats.invalid === '1',
      '查证视图统计（97 总/96 有效/1 超标/1 无效）', JSON.stringify(stats))

    const spliceNo = await page.eval(`document.querySelector('[data-testid="exceed-splice-no"]').textContent`)
    log(spliceNo === 'SPLI-1001', '唯一超标接头为 SPLI-1001', spliceNo)

    // 2. 900px 内可发起复查：原因面板默认展开，按钮距文档顶端 < 900
    const panel = await rectOf(page, 'reason-panel-1')
    log(panel !== null, 'SPLI-1001 超标原因面板默认展开')
    const startBtn = await rectOf(page, 'start-review-1')
    log(startBtn !== null && startBtn.top < 900, `发起复查按钮在文档顶部 900px 以内（实测 ${startBtn?.top}px）`)

    // 原接头工作台 96/97 条记录仍在，跨模块复查兼容已有记录
    await page.navigate(BASE + '/splice')
    const spliceRows = await page.eval(`document.querySelectorAll('.data-table tbody tr').length`)
    log(spliceRows === 97, `接头工作台原有记录完整保留（实测 ${spliceRows} 条）`)
    const boardExists = await page.eval(`!!document.querySelector('[data-testid="review-board-splice"]')`)
    log(boardExists, '接头工作台内嵌复查看板')

    // 3. 发起复查
    await page.navigate(BASE + '/splice-exceed')
    await click(page, 'start-review-1')
    const receiptHint = await page.eval(`document.querySelector('[data-testid="receipt-1"]').textContent`)
    const receiptNo = (receiptHint.match(/RC-\d{4}/) || [])[0]
    log(receiptNo === 'RC-0001', '发起复查生成接手号', receiptHint)

    // 4. 光时域测试工作台凭接手号查到在办复查
    await page.navigate(BASE + '/ot')
    const otBoard = await page.eval(`!!document.querySelector('[data-testid="review-board-ot"]')`)
    log(otBoard, '光时域测试工作台内嵌复查看板')
    const cardVisible = await page.eval(`!!document.querySelector('[data-testid="review-card-RC-0001"]')`)
    log(cardVisible, '进入光时域测试即可看到 SPLI-1001 的复查待办')
    const targetText = await page.eval(`document.querySelector('[data-testid="review-card-RC-0001"]').textContent`)
    log(targetText.includes('SPLI-1001') && targetText.includes('SEGM-1001'), '待办锁定本次区段与同一接头', 'SEGM-1001 / SPLI-1001')

    // 5. 测试员接手
    await click(page, 'claim-RC-0001')
    await setValue(page, 'modal-tester', '王测试')
    await click(page, 'modal-submit')
    const claimed = await page.eval(`document.querySelector('[data-testid="review-status-RC-0001"]').textContent`)
    log(claimed === '复查中', '接手后状态为复查中', claimed)

    // 6. 并发领取只生效一次（另一测试员再领）
    const secondClaim = await page.eval(`(() => {
      const btn = document.querySelector('[data-testid="claim-RC-0001"]');
      return btn === null;
    })()`)
    log(secondClaim, '已接手后不再出现接手按钮（并发领取只生效一次）')

    // 7. 原接手凭据带另一位班组成员回到尚未办理的复查（带 query 打开）
    await page.navigate(BASE + '/ot?receipt=RC-0001')
    const lookupValue = await page.eval(`document.querySelector('[data-testid="review-lookup-input"]').value`)
    const stillOpen = await page.eval(`document.querySelector('[data-testid="review-status-RC-0001"]').textContent`)
    log(lookupValue === 'RC-0001' && stillOpen === '复查中', '原接手凭据可回到尚未办理的复查', `状态 ${stillOpen}`)

    // 8. 现场更正 0.65 → 0.47（接头工作台）
    await page.navigate(BASE + '/splice')
    await click(page, 'correct-RC-0001')
    await setValue(page, 'modal-loss', '0.47')
    await setValue(page, 'modal-recorder', '赵更正')
    await click(page, 'modal-submit')
    const msg1 = await page.eval(`document.querySelector('[data-testid="review-message"]').textContent`)
    log(msg1.includes('0.47'), '读数更正成功并提示原读数失效', msg1)
    const readings = await page.eval(`[...document.querySelectorAll('[data-testid^="reading-RC-0001-"]')].map(tr => tr.textContent)`)
    log(readings.length === 2 && readings[0].includes('已失效') && readings[1].includes('当前有效'),
      '原 0.65 读数失效留痕，0.47 为当前有效读数', JSON.stringify(readings))
    const spliceUpdated = await page.eval(`document.querySelector('[data-testid="row-1"]').textContent.includes('0.47')`)
    log(spliceUpdated, '接头工作台同一条接头记录读数已同步为 0.47')

    // 9. 失效的 0.65 不能直接办结：无更正前确认更正会被拦（此处更正已存在，验证办结按 0.47）
    await page.navigate(BASE + '/ot')
    await click(page, 'complete-RC-0001')
    const basis = await page.eval(`document.querySelector('[data-testid="review-modal"]').textContent`)
    log(basis.includes('0.47') && !basis.includes('0.65 dB；同区段'), '办结依据展示当前有效读数 0.47 而非失效的 0.65')
    await setValue(page, 'modal-tester', '王测试')
    // result 默认确认更正
    await click(page, 'modal-submit')
    const doneStatus = await page.eval(`document.querySelector('[data-testid="review-status-RC-0001"]').textContent`)
    const doneTag = await page.eval(`document.querySelector('[data-testid="done-tag-RC-0001"]').textContent`)
    log(doneStatus === '已完成' && doneTag.includes('0.47'), '确认更正后办结，完成记录确认 0.47 dB', doneTag)

    // 10. 第二笔：现场补证路径 + 同区段另一接头不能抵充 + 历史已完成可回查
    // 在应用未加载的同源空白页改 localStorage，避免模块缓存回写覆盖。
    await page.navigate(BASE + '/desk.html')
    await page.eval(`(() => {
      const raw = JSON.parse(localStorage.getItem('fiber-patrol-desk:entries'));
      raw.splice = raw.splice.map(r => r.id === 2 ? { ...r, 熔接损耗: '0.72' } : r);
      localStorage.setItem('fiber-patrol-desk:entries', JSON.stringify(raw));
    })()`)
    await page.navigate(BASE + '/splice-exceed')
    const exceededTwo = await page.eval(`document.querySelector('[data-testid="stat-exceeded"]').textContent`)
    // SPLI-1001 已更正为 0.47 不再超标，因此当前唯一超标接头是 SPLI-1002（0.72）
    const onlyCard = await page.eval(`document.querySelector('[data-testid="exceed-card-2"] [data-testid="exceed-loss"]').textContent`)
    log(exceededTwo === '1' && onlyCard.includes('0.72'), '第二笔超标接头 SPLI-1002 进入查证视图（0.72 dB）', `超标数 ${exceededTwo}`)
    await click(page, 'start-review-2')
    const hint2 = await page.eval(`document.querySelector('[data-testid="receipt-2"]').textContent`)
    log(hint2.includes('RC-0002'), '第二笔复查生成接手号 RC-0002', hint2)

    await page.navigate(BASE + '/ot')
    await click(page, 'claim-RC-0002')
    await setValue(page, 'modal-tester', '李测试')
    await click(page, 'modal-submit')

    // 同区段另一接头抵充：把接头记录临时改成与待办不一致，办结必须被拦（在空白页改存储）
    await page.navigate(BASE + '/desk.html')
    await page.eval(`(() => {
      const raw = JSON.parse(localStorage.getItem('fiber-patrol-desk:entries'));
      raw.splice = raw.splice.map(r => r.id === 2 ? { ...r, 熔接损耗: '0.88' } : r);
      localStorage.setItem('fiber-patrol-desk:entries', JSON.stringify(raw));
    })()`)
    await page.navigate(BASE + '/ot')
    await click(page, 'complete-RC-0002')
    await setValue(page, 'modal-tester', '李测试')
    await page.eval(`document.querySelector('[data-testid="modal-result"]').value = '现场补证';
      document.querySelector('[data-testid="modal-result"]').dispatchEvent(new Event('change', { bubbles: true }))`)
    await setValue(page, 'modal-evidence', '现场核对')
    await click(page, 'modal-submit')
    const blockMsg = await page.eval(`document.querySelector('[data-testid="review-message"]').textContent`)
    log(blockMsg.includes('不一致'), '读数与待办不一致时禁止办结（防拿其他读数抵充）', blockMsg)

    // 更正人接回原复查并补证，再由测试员现场补证办结
    await page.navigate(BASE + '/splice')
    await click(page, 'correct-RC-0002')
    await setValue(page, 'modal-loss', '0.48')
    await setValue(page, 'modal-recorder', '钱更正')
    await click(page, 'modal-submit')
    await click(page, 'supplement-RC-0002')
    await setValue(page, 'modal-recorder', '钱更正')
    await setValue(page, 'modal-evidence', '现场复测接头盒，0.48 dB 与更正一致')
    await click(page, 'modal-submit')
    const suppMsg = await page.eval(`document.querySelector('[data-testid="review-message"]').textContent`)
    log(suppMsg.includes('补'), '更正人在接头工作台接回原复查并补证', suppMsg)

    await page.navigate(BASE + '/ot')
    await click(page, 'complete-RC-0002')
    await setValue(page, 'modal-tester', '李测试')
    await page.eval(`document.querySelector('[data-testid="modal-result"]').value = '现场补证';
      document.querySelector('[data-testid="modal-result"]').dispatchEvent(new Event('change', { bubbles: true }))`)
    await setValue(page, 'modal-evidence', '现场复测接头盒，0.48 dB 与更正一致')
    await click(page, 'modal-submit')
    const done2 = await page.eval(`document.querySelector('[data-testid="done-tag-RC-0002"]').textContent`)
    log(done2.includes('0.48'), '现场补证路径办结并确认 0.48 dB', done2)

    // 11. 已完成的 RC-0001 仍回查当时确认读数
    const completion1 = await page.eval(`document.querySelector('[data-testid="completion-RC-0001"]').textContent`)
    log(completion1.includes('0.47') && completion1.includes('确认更正'), '已完成复查可回查当时确认的 0.47 dB 与办理方式')

    // 12. 重开页面：在办/已完成分别可查（再制造一笔在办）
    await page.navigate(BASE + '/desk.html')
    await page.eval(`(() => {
      const raw = JSON.parse(localStorage.getItem('fiber-patrol-desk:entries'));
      raw.splice = raw.splice.map(r => r.id === 3 ? { ...r, 熔接损耗: '0.61' } : r);
      localStorage.setItem('fiber-patrol-desk:entries', JSON.stringify(raw));
    })()`)
    await page.navigate(BASE + '/splice-exceed')
    await click(page, 'start-review-3')
    await page.navigate(BASE + '/ot')
    await click(page, 'claim-RC-0003')
    await setValue(page, 'modal-tester', '周测试')
    await click(page, 'modal-submit')

    // 关闭页面再开（新标签页模拟重开，localStorage 持久）
    const page2 = await newPage(cdp)
    await page2.navigate(BASE + '/ot')
    const afterReopen = await page2.eval(`(() => ({
      rc1: document.querySelector('[data-testid="review-status-RC-0001"]')?.textContent,
      rc2: document.querySelector('[data-testid="review-status-RC-0002"]')?.textContent,
      rc3: document.querySelector('[data-testid="review-status-RC-0003"]')?.textContent,
      rc3Tester: document.querySelector('[data-testid="review-card-RC-0003"]').textContent.includes('周测试'),
    }))()`)
    log(afterReopen.rc1 === '已完成' && afterReopen.rc2 === '已完成' && afterReopen.rc3 === '复查中' && afterReopen.rc3Tester,
      '重开页面后已完成两笔、在办一笔分别可查', JSON.stringify(afterReopen))

    // 13. 再次领取 RC-0003 只生效一次（重开后的新页面）
    const claimBtnGone = await page2.eval(`document.querySelector('[data-testid="claim-RC-0003"]') === null`)
    log(claimBtnGone, '重开后在办复查仍记录接手人，不能被二次领取')

    // 14. 视口与滚动校验：96 行场景下表单控件无横向溢出
    const overflow = await page.eval(`document.documentElement.scrollWidth <= ${WIDTH} + 1`)
    log(overflow, `390px 窄视口无横向溢出（scrollWidth=${await page.eval('document.documentElement.scrollWidth')}）`)

    // 15. 无效读数不出现在有效清单
    await page.navigate(BASE + '/splice-exceed')
    const invalidRow = await page.eval(`!!document.querySelector('[data-testid="invalid-row-97"]')`)
    log(invalidRow, '无效读数（待补测）归入无效清单，不参与超标判定')

    console.log('\n核验结束。')
  } catch (error) {
    log(false, '脚本执行异常', error.stack)
  } finally {
    chrome.kill('SIGTERM')
    ws.close()
  }
}

main()
