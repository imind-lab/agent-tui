// 直连协议集成测试：驱动真实 createDirectTransport()（packages/opencode/src/cli/tui/direct.ts，
// 一行未改），后端换成 examples/stub-backend.ts（T32 直连协议契约的最小面）。
//
// 契约来源：主仓 CLAUDE.md「直连协议契约」——
//   后端→TUI: {"kind":"hello","version":"2"} 首帧
//             {"kind":"event","frame":{payload:{id,type,properties}}}（hello 后立即 server.connected）
//             {"kind":"rest_reply","id","status","body"}（id 原样带回）
//   TUI→后端: {"kind":"rest","id","method","path","query","body"}
//             {"kind":"quit"}
//   硬性约束：坏帧忽略、单帧异常回 500（带 id）、quit/EOF 优雅退出、
//             stdout 只写协议帧、stderr 审计 [direct] rest {METHOD} {path} -> {status}、
//             未实现路由 404（宁可 404 不回 200 空对象）。
//
// 两级测试：
//   - 传输层（transport level）：只经 createDirectTransport 暴露的 fetch/events/cleanup
//     驱动，与 SDK 层的调用方式一致；
//   - 线级（wire level）：直接 spawn stub，裸写 NDJSON 帧，覆盖坏帧/EOF 这类
//     传输层封不住的行为。

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as readline from "node:readline"
import { createDirectTransport, type DirectTransport } from "../packages/opencode/src/cli/tui/direct"

const repoRoot = path.resolve(import.meta.dir, "..")
const stubBin = path.join(repoRoot, "examples", "stub-backend.ts")
const MARKER_URL = "http://t32.internal" // direct.ts 的虚拟 baseUrl，被内存 fetch 拦截

let logDir = ""
const logPath = () => path.join(logDir, "direct.log")

beforeAll(() => {
  // direct.ts 把子进程 stderr 写进 $TRACE32_LOG_DIR/direct.log —— 退出标记与
  // 审计行都从这里读（与 launcher 注入约定一致）。
  logDir = mkdtempSync(path.join(os.tmpdir(), "agent-tui-direct-"))
  process.env.T32_DIRECT_BACKEND = "1" // attach 直连模式开关（消费方在 cli/cmd/attach.ts）
  process.env.T32_BACKEND_BIN = stubBin // 唯一适配点：spawn 的后端路径
  process.env.T32_DIRECT_CWD = repoRoot
  process.env.TRACE32_LOG_DIR = logDir
})

afterAll(() => {
  rmSync(logDir, { recursive: true, force: true })
})

// ---------- 小工具 ------------------------------------------------------------

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

/** 轮询直到 pred() 为真，超时抛错。 */
async function waitFor(pred: () => boolean, ms = 3000, what = "条件") {
  const deadline = Date.now() + ms
  for (;;) {
    if (pred()) return
    if (Date.now() > deadline) throw new Error(`等待 ${what} 超时（${ms}ms）`)
    await sleep(10)
  }
}

/** 轮询文件直到包含 needle（createWriteStream 是异步落盘的）。 */
async function waitForFileContains(file: string, needle: string, ms = 3000) {
  const deadline = Date.now() + ms
  for (;;) {
    if (existsSync(file) && readFileSync(file, "utf8").includes(needle)) return
    if (Date.now() > deadline) throw new Error(`等待 ${file} 出现 "${needle}" 超时（${ms}ms）`)
    await sleep(25)
  }
}

// ---------- 线级：裸 spawn stub，直接写 NDJSON 帧 ------------------------------

type WireStub = {
  child: ChildProcess
  frames: Array<Record<string, unknown>>
  write: (line: string) => void
  waitFor: (pred: (f: any) => boolean, ms?: number) => Promise<any>
  stderr: () => string
  exit: Promise<number | null> // spawn 时即挂 once("exit")，先退出也不会漏
}

function spawnStub(): WireStub {
  const child = spawn(stubBin, ["--direct"], { stdio: ["pipe", "pipe", "pipe"] })
  const frames: Array<Record<string, unknown>> = []
  const errChunks: Buffer[] = []
  child.stderr.on("data", (c: Buffer) => errChunks.push(c))
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      frames.push(JSON.parse(line))
    } catch {
      // 不是 JSON 的 stdout 行 = 协议污染，测试失败时靠 bad 行定位
      frames.push({ __bad_line: line } as Record<string, unknown>)
    }
  })
  const waitFor = (pred: (f: any) => boolean, ms = 5000) =>
    new Promise<any>((resolve, reject) => {
      const deadline = Date.now() + ms
      const tick = () => {
        const hit = frames.find(pred)
        if (hit) return resolve(hit)
        if (Date.now() > deadline) return reject(new Error("waitFor 未见匹配帧，超时"))
        setTimeout(tick, 10)
      }
      tick()
    })
  const exit = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)))
  return {
    child,
    frames,
    write: (line: string) => child.stdin.write(line + "\n"),
    waitFor,
    stderr: () => Buffer.concat(errChunks).toString("utf8"),
    exit,
  }
}

/** 发 quit 并等退出码（进程已死则直接取 exit 结果）。 */
async function quitStub(stub: WireStub) {
  try {
    stub.write(JSON.stringify({ kind: "quit" }))
  } catch {
    // 管道已关，进程可能已退出
  }
  const code = await Promise.race([
    stub.exit,
    new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 3000)),
  ])
  expect(code, "quit 后进程应优雅退出（exit 0）").toBe(0)
}

describe("wire level: 裸 NDJSON 帧对 stub", () => {
  test("首帧 hello，随后 server.connected 事件；stdout 全程只有协议帧", async () => {
    const stub = spawnStub()
    const hello = await stub.waitFor((f) => f.kind === "hello")
    expect(hello).toEqual({ kind: "hello", version: "2" })
    const conn = await stub.waitFor((f) => f.kind === "event")
    expect(conn.frame.payload.type).toBe("server.connected")
    expect(conn.frame.payload.properties).toEqual({})
    // hello 必须是最先写出的帧（事件帧不许抢跑）；stdout 无杂物
    expect(stub.frames[0]).toEqual({ kind: "hello", version: "2" })
    expect(stub.frames.some((f) => "__bad_line" in f)).toBe(false)
    await quitStub(stub)
  })

  test("坏帧忽略：烂行之后下一帧 rest 仍正常应答，循环不断", async () => {
    const stub = spawnStub()
    await stub.waitFor((f) => f.kind === "hello")
    stub.write("{this is not json")
    stub.write(JSON.stringify({ kind: "rest", id: 7, method: "GET", path: "/session", query: {}, body: null }))
    const reply = await stub.waitFor((f) => f.kind === "rest_reply" && f.id === 7)
    expect(reply.status).toBe(200)
    expect(reply.body).toEqual([])
    // 再来一帧：坏帧没杀死后端
    stub.write(JSON.stringify({ kind: "rest", id: 8, method: "GET", path: "/config/providers", query: {}, body: null }))
    const reply2 = await stub.waitFor((f) => f.kind === "rest_reply" && f.id === 8)
    expect(reply2.status).toBe(200)
    expect(reply2.body).toEqual([])
    await quitStub(stub)
  })

  test("单帧异常隔离：特定位抛错 → rest_reply status 500 且 id 原样带回，后端仍活着", async () => {
    const stub = spawnStub()
    await stub.waitFor((f) => f.kind === "hello")
    stub.write(JSON.stringify({ kind: "rest", id: 99, method: "GET", path: "/explode", query: {}, body: null }))
    const boom = await stub.waitFor((f) => f.kind === "rest_reply" && f.id === 99)
    expect(boom.status).toBe(500)
    expect(boom.id).toBe(99)
    // 审计行（stderr 通道）
    expect(stub.stderr()).toContain("[direct] rest GET /explode -> 500")
    // 异常后循环未断
    stub.write(JSON.stringify({ kind: "rest", id: 100, method: "GET", path: "/session", query: {}, body: null }))
    const next = await stub.waitFor((f) => f.kind === "rest_reply" && f.id === 100)
    expect(next.status).toBe(200)
    await quitStub(stub)
  })

  test("EOF 优雅退出：stdin 关闭 → exit 0，stderr 有退出标记", async () => {
    const stub = spawnStub()
    await stub.waitFor((f) => f.kind === "hello")
    stub.child.stdin.end() // EOF
    const code = await Promise.race([
      stub.exit,
      new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 3000)),
    ])
    expect(code).toBe(0)
    expect(stub.stderr()).toContain("[direct] bye (eof)")
  })
})

// ---------- 传输层：经 createDirectTransport 的 fetch/events/cleanup ------------

let active: DirectTransport | undefined
async function makeTransport() {
  active = await createDirectTransport()
  return active
}
afterEach(async () => {
  if (active) {
    await active.cleanup().catch(() => {})
    active = undefined
  }
})

describe("transport level: createDirectTransport + stub", () => {
  test("hello 后就绪：createDirectTransport 返回，events 收到 server.connected", async () => {
    const transport = await makeTransport() // 15s hello 超时内不 reject = 就绪
    const seen: any[] = []
    await transport.events.subscribe((ev: any) => seen.push(ev))
    await waitFor(() => seen.some((e) => e.payload?.type === "server.connected"), 3000, "server.connected 事件")
    expect(seen[0].payload.type).toBe("server.connected")
  })

  test("rest→rest_reply：/session 与 /config/providers 回 200 合法 v1 形状，未知路由 404", async () => {
    const transport = await makeTransport()
    for (const p of ["/session", "/config/providers"]) {
      const res = await transport.fetch(`${MARKER_URL}${p}`)
      expect(res.status, `GET ${p}`).toBe(200)
      expect(Array.isArray(await res.json()), `GET ${p} body 是数组`).toBe(true)
    }
    const nf = await transport.fetch(`${MARKER_URL}/unknown/route`)
    expect(nf.status).toBe(404) // 未实现路由宁可 404，不回 200 空对象
    await nf.json().catch(() => {}) // 404 体安全可读
  })

  test("并发 rest 请求 id 不串线：应答与请求一一对应", async () => {
    const transport = await makeTransport()
    // 404 应答体回显各自 path：两路并发下若 id 关联错乱，body 会拿错
    const [a, b] = await Promise.all([
      transport.fetch(`${MARKER_URL}/unknown/a`),
      transport.fetch(`${MARKER_URL}/unknown/b`),
    ])
    expect(a.status).toBe(404)
    expect((await a.json()).path).toBe("/unknown/a")
    expect(b.status).toBe(404)
    expect((await b.json()).path).toBe("/unknown/b")
  })

  test("单帧异常经传输层回 500，且不连累后续请求", async () => {
    const transport = await makeTransport()
    const boom = await transport.fetch(`${MARKER_URL}/explode`)
    expect(boom.status).toBe(500)
    const ok = await transport.fetch(`${MARKER_URL}/session`)
    expect(ok.status).toBe(200)
  })

  test("cleanup() 发 quit：stderr 退出标记落盘 TRACE32_LOG_DIR/direct.log", async () => {
    rmSync(logPath(), { force: true }) // 清掉历史标记，本轮的标记必须来自本轮后端
    const transport = await makeTransport()
    const res = await transport.fetch(`${MARKER_URL}/session`)
    expect(res.status).toBe(200)
    await transport.cleanup()
    // cleanup 内部等待子进程退出（最长 2s），标记应已随 stderr 落盘
    await waitForFileContains(logPath(), "[direct] bye (quit)")
    const log = readFileSync(logPath(), "utf8")
    expect(log).toContain("[direct] rest GET /session -> 200") // 审计行也走 stderr 通道
  })

  test("会话回放：hello 后到达的 session.updated 事件帧经 events 送达", async () => {
    // 契约：后端必须在握手后对每个恢复的会话回放 session.updated（真实后端在
    // hello 之后立刻写完；stub 靠 {"kind":"replay"} 把它推迟到 subscribe 之后，
    // 这样这条断言才真的在检查"事件帧走通传输层"而不是只检查启动帧）。
    const transport = await makeTransport()
    const seen: any[] = []
    await transport.events.subscribe((ev: any) => seen.push(ev))
    const child = (transport as any).child as { stdin: { write(s: string): boolean } } | undefined
    expect(child, "传输层应能把 replay 命令喂给 stub（T32_BACKEND_BIN 指向 stub）").toBeDefined()
    child!.stdin.write(JSON.stringify({ kind: "replay" }) + "\n")
    await waitFor(() => seen.some((e) => e.payload?.type === "session.updated"), 3000, "session.updated 回放帧")
    const hit = seen.find((e) => e.payload?.type === "session.updated")
    expect(hit.payload.properties.info.id).toBe("ses_replay")
    // 回放帧不抢在 server.connected 之前（hello → connected → 回放 的顺序契约）
    expect(seen.findIndex((e) => e.payload?.type === "server.connected")).toBeLessThan(
      seen.findIndex((e) => e.payload?.type === "session.updated"),
    )
  })

  test("后端退出：在飞的 rest 请求立即 reject，不挂到 30s 超时", async () => {
    // {"kind":"die"} 让 stub 不回任何应答直接退出（exit 9）：在飞请求只能靠
    // 传输层的退出处理 reject。若退出处理漏了 reject，fetch 会挂满
    // REST_TIMEOUT_MS（30s）才失败。
    const transport = await makeTransport()
    transport.child.stdin.write(JSON.stringify({ kind: "die" }) + "\n")
    const inflight = transport.fetch(`${MARKER_URL}/session`).catch((e: unknown) => e)
    const settled = await Promise.race([inflight, sleep(3000).then(() => "HUNG" as const)])
    expect(settled, "后端退出后在飞请求应在 3s 内落定（而非挂满 30s 超时）").not.toBe("HUNG")
    expect(settled).toBeInstanceOf(Error)
    expect(String((settled as Error).message)).toContain("direct 后端已退出")
  })

  test("后端退出后新建的 rest 请求立即失败：不挂到 30s 超时", async () => {
    // 与上一条互补：上一条覆盖「退出时在飞」的请求（exit 处理器兜底），这条
    // 覆盖「退出之后才创建」的请求——exit 处理器已经跑完，没有任何东西再会
    // 落定它。bun 对已死子进程的 stdin.write() 静默丢弃并返回 true（不抛、
    // 不发 'error'），所以 sendRest 只靠 try/catch + error 监听器兜不住。
    const transport = await makeTransport()
    transport.child.stdin.write(JSON.stringify({ kind: "die" }) + "\n")
    await waitFor(() => transport.child.exitCode !== null, 3000, "stub 退出")
    // 后端已死之后再发：这条请求从未进过 pendingRest，exit 处理器管不到它。
    const started = Date.now()
    const settled = await Promise.race([
      transport.fetch(`${MARKER_URL}/session`).catch((e: unknown) => e),
      sleep(3000).then(() => "HUNG" as const),
    ])
    expect(settled, "后端已死时新建请求应立即落定（而非挂满 30s 超时）").not.toBe("HUNG")
    expect(settled).toBeInstanceOf(Error)
    expect(String((settled as Error).message)).toContain("direct 后端已退出")
    expect(Date.now() - started, "落定应当是即时的，不是等超时").toBeLessThan(2000)
  })

  test("stdin 非法 UTF-8（GBK 字节）不打断帧流：坏行被忽略，后续请求仍应答", async () => {
    // 契约（CLAUDE.md「直连协议契约」）：stdin 逐行 UTF-8 解码，坏字节以 U+FFFD
    // 顶替，不抛异常、不断帧流。这里把 GBK 字节（"内程" 的 GBK 编码）直接写进
    // 传输层子进程的 stdin —— 真实后端用 LossyLineReader 顶替坏字节，stub 用
    // TextDecoder(fatal:false) 同样顶替；两边都不许崩，且后续 rest 必须照常应答。
    const transport = await makeTransport()
    const gbk = Buffer.from([0xc4, 0xda, 0xb3, 0xcc]) // GBK "内程"，非合法 UTF-8
    transport.child.stdin.write(gbk)
    transport.child.stdin.write("\n")
    await sleep(100) // 让坏字节先进后端的解码器
    const res = await transport.fetch(`${MARKER_URL}/session`)
    expect(res.status, "坏字节之后的请求仍应正常应答").toBe(200)
  })

  test("events.subscribe 支持多个订阅者：后订阅者不覆盖前订阅者，各自退订互不影响", async () => {
    // 单槽 handler（`handler = onEvent`）会让第二个订阅者顶掉第一个，且任一
    // 退订都把共享槽置 null，另一个订阅者当场静默失聪。SDK 侧今天只有一个
    // 调用方，所以这是潜伏缺陷——但 EventSource 的形状承诺的是「订阅」，
    // 不是「注册唯一监听器」。
    const transport = await makeTransport()
    const first: any[] = []
    const second: any[] = []
    const unsubFirst = await transport.events.subscribe((ev: any) => first.push(ev))
    const unsubSecond = await transport.events.subscribe((ev: any) => second.push(ev))

    const child = (transport as any).child as { stdin: { write(s: string): boolean } }
    child.stdin.write(JSON.stringify({ kind: "replay" }) + "\n")
    await waitFor(
      () => first.some((e) => e.payload?.type === "session.updated"),
      3000,
      "第一个订阅者收到回放帧",
    )
    await waitFor(
      () => second.some((e) => e.payload?.type === "session.updated"),
      3000,
      "第二个订阅者收到回放帧",
    )

    // 第一个退订后，第二个必须照常收到后续事件（单槽实现下 unsubFirst 会把
    // 共享 handler 置 null，第二个订阅者从此收不到任何东西）。
    unsubFirst()
    child.stdin.write(JSON.stringify({ kind: "replay" }) + "\n")
    const before = second.length
    await waitFor(() => second.length > before, 3000, "第一个退订后第二个订阅者仍收到事件")
    unsubSecond()
  })

  test("回放缓冲逐事件隔离：某个事件抛错不丢后续事件，subscribe 仍返回可用退订", async () => {
    // hello 之前到达的事件进缓冲，subscribe 到达时补发。裸 for 循环里一个
    // 抛错会（a）丢掉剩余缓冲事件，(b) 从 subscribe 抛出去——调用方拿不到
    // 退订函数，handler 永久泄漏。实时路径已有单帧隔离，回放路径必须对齐。
    const transport = await makeTransport()
    const child = (transport as any).child as { stdin: { write(s: string): boolean } }
    // 先把两条回放帧塞进缓冲：subscribe 之前 handler 为空，事件只能进 pending。
    child.stdin.write(JSON.stringify({ kind: "replay" }) + "\n")
    child.stdin.write(JSON.stringify({ kind: "replay" }) + "\n")
    await sleep(200) // 让两帧先进 pending（此时无订阅者）

    const seen: string[] = []
    let unsub: (() => void) | undefined
    await expect(async () => {
      unsub = await transport.events.subscribe((ev: any) => {
        seen.push(String(ev.payload?.type))
        if (seen.length === 1) throw new Error("handler boom")
      })
    }).not.toThrow()
    // subscribe 必须仍然交出退订函数（抛错路径下旧实现直接没返回值）
    expect(typeof unsub).toBe("function")
    // 抛错的那条之后，缓冲里的其余事件一条都不能丢
    expect(seen).toContain("session.updated")
    expect(seen.filter((t) => t === "session.updated").length).toBeGreaterThanOrEqual(2)
    unsub!()
  })
})
