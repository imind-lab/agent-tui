// T32 直连传输：spawn Rust 直连后端，stdout NDJSON 同时承载事件与 REST 应答。
//
// 取代 opencode attach 的 HTTP+SSE 两条网络通道：
//   - 事件（Step1）→ `events` 注入，帧形状与 bridge 的 _to_legacy 一致
//     （{payload:{id,type,properties}}），不再订阅 /global/event SSE；
//   - REST（Step2）→ 内存 fetch：把每个 Request 翻译成 NDJSON `rest` 命令走
//     stdin，应答从 stdout 的 `rest_reply` 帧回来，包成标准 Response 交给 SDK。
//     后端不监听任何端口，全程同一对管道。
//
// 后端是 bun 进程直接 spawn 的子进程：launcher（agent-tui）只负责设好环境
// 变量并 exec bun，真正的后端生命周期归这里 —— 干净、Windows 下没有跨进程
// 传句柄的问题。

import { spawn } from "child_process"
import * as readline from "node:readline"
import { createWriteStream, mkdirSync } from "node:fs"
import { homedir } from "node:os"
import * as path from "node:path"
import type { EventSource } from "@opencode-ai/tui/context/sdk"
import type { GlobalEvent } from "@opencode-ai/sdk/v2"

export type DirectTransport = {
  url: string
  fetch: typeof fetch
  events: EventSource
  cleanup: () => Promise<void>
  /** 后端子进程句柄。只给测试用（制造后端死亡、喂桩命令）；生产代码不碰。 */
  child: import("node:child_process").ChildProcess
}

type RestReply = { status: number; body: unknown }

const HELLO_TIMEOUT_MS = 15000
const REST_TIMEOUT_MS = 30000
// TUI 侧唯一可见的虚拟 baseUrl：所有请求都被内存 fetch 拦截，不会真发网络。
const MARKER_URL = "http://t32.internal"

export async function createDirectTransport(): Promise<DirectTransport> {
  const cwd = process.env.T32_DIRECT_CWD ?? process.cwd()

  const child = spawn(process.env.T32_BACKEND_BIN ?? "trace32-agent", ["--direct"], {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  })

  // Stream 'error' events arrive asynchronously (EPIPE when the backend dies,
  // ERR_STREAM_WRITE_AFTER_END on a late write); with no listener they become
  // uncaught exceptions. The try/catch around child.stdin.write only catches
  // synchronous throws, so attach handlers here too.
  //
  // A stdin failure also means the backend is unreachable, so settle anything
  // still in flight instead of no-oping: those requests would otherwise wait
  // out REST_TIMEOUT_MS. This is belt-and-braces — under bun a write to a dead
  // child's stdin is silently discarded without emitting 'error' at all (which
  // is why sendRest also checks `child.stdin.writable` up front) — but on a
  // runtime that does emit it, settling here is the correct behaviour.
  child.stdin?.on("error", () => {
    settleAllPendingRest(new Error("direct 后端已退出"))
  })
  child.stdout?.on("error", () => {})
  child.stderr?.on("error", () => {})

  // stderr → 日志文件：TUI 全屏绘制，任何进终端的字节都会打乱渲染。
  // TRACE32_LOG_DIR 可覆盖（launcher 按工作目录注入，同机并发实例互不
  // 混写）；与后端 session_log 共用同一目录约定。
  const logPath = path.join(
    process.env.TRACE32_LOG_DIR
      || path.join(process.env.USERPROFILE ?? homedir(), ".agent-tui", "logs"),
    "direct.log",
  )
  let errStream: ReturnType<typeof createWriteStream> | undefined
  try {
    mkdirSync(path.dirname(logPath), { recursive: true })
    errStream = createWriteStream(logPath, { flags: "a" })
    // A write stream with no 'error' listener turns an async failure (EPIPE,
    // ERR_STREAM_WRITE_AFTER_END when the backend's final stderr flush lands
    // after we ended the stream) into an uncaught exception. Log, don't crash.
    errStream.on("error", (error) => {
      process.stderr.write(`[direct] log stream error: ${String(error)}\n`)
    })
    child.stderr.pipe(errStream)
  } catch {
    // 日志打不开不影响直连（静默吞掉）
  }

  // stdout → NDJSON 帧行：hello / event / rest_reply。hello 之前的 event 帧先
  // 缓冲，subscribe 到达时补发，避免连接就绪信号在订阅建立前丢失。
  const lines = readline.createInterface({ input: child.stdout })
  const pending: GlobalEvent[] = []
  // 订阅者集合，不是单槽：`handler = onEvent` 会让第二个订阅者顶掉第一个，
  // 且任一退订把共享槽置 null，另一个订阅者当场静默失聪。SDK 今天只有一个
  // 调用方，但 EventSource 承诺的是「订阅」语义。
  const handlers = new Set<(event: GlobalEvent) => void>()

  // REST 请求/应答关联表（id → settle）。
  let restSeq = 0
  const pendingRest = new Map<
    number,
    { resolve: (reply: RestReply) => void; reject: (err: Error) => void }
  >()

  /** 把在飞的 REST 请求全部 reject 并清空关联表；返回被落定的条数。 */
  function settleAllPendingRest(err: Error): number {
    if (pendingRest.size === 0) return 0
    const entries = [...pendingRest.values()]
    pendingRest.clear()
    for (const { reject } of entries) reject(err)
    return entries.length
  }

  function sendRest(method: string, pathname: string, query: Record<string, string>, body?: unknown) {
    const id = ++restSeq
    // The backend is gone, so this request can never be answered. Settle it
    // here rather than registering it: bun silently discards a write to a dead
    // child's stdin and returns true — no synchronous throw and no async
    // 'error' event — so neither the try/catch below nor the stdin error
    // listener can catch it. Without this check the request would hang for the
    // full REST_TIMEOUT_MS (30s), and the `exit` handler cannot help because it
    // already ran before this request existed.
    if (childExited || !child.stdin.writable) {
      return Promise.reject(new Error("direct 后端已退出"))
    }
    return new Promise<RestReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pendingRest.delete(id)) reject(new Error(`rest 超时: ${method} ${pathname}`))
      }, REST_TIMEOUT_MS)
      pendingRest.set(id, {
        resolve: (reply) => {
          clearTimeout(timer)
          resolve(reply)
        },
        reject: (err) => {
          clearTimeout(timer)
          reject(err)
        },
      })
      try {
        child.stdin.write(JSON.stringify({ kind: "rest", id, method, path: pathname, query, body }) + "\n")
      } catch (err) {
        pendingRest.delete(id)
        clearTimeout(timer)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  // 内存 fetch：拦截 SDK 的所有 HTTP 调用 → NDJSON rest 命令 → 标准 Response。
  // bun 的 typeof fetch 带 preconnect 等静态成员，这里只承诺调用签名。
  const directFetch = (async (input, init) => {
    const request = new Request(input, init as RequestInit)
    const url = new URL(request.url)
    const method = (request.method || "GET").toUpperCase()
    const query: Record<string, string> = {}
    url.searchParams.forEach((value, key) => {
      query[key] = value
    })
    let body: unknown
    if (method !== "GET" && method !== "HEAD") {
      try {
        const text = await request.text()
        if (text) body = JSON.parse(text)
      } catch {
        body = undefined // 非 JSON body（本后端端点都是 JSON）
      }
    }
    const reply = await sendRest(method, url.pathname, query, body)
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch

  // Track exit so cleanup does not wait 2000ms for an exit event that already
  // fired (a backend that crashed mid-session), and so it does not kill a dead
  // pid. Declared above `sendRest`, which reads it to settle requests made
  // after the backend is already gone.
  let childExited = false
  let helloDone = false
  let resolveHello!: () => void
  let rejectHello!: (err: Error) => void
  const helloPromise = new Promise<void>((resolve, reject) => {
    resolveHello = resolve
    rejectHello = reject
  })
  const helloTimer = setTimeout(
    () => rejectHello(new Error("direct 后端启动超时（含 MCP/TRACE32 连接）")),
    HELLO_TIMEOUT_MS,
  )
  child.once("error", (err) => rejectHello(err))
  child.once("exit", (code) => {
    childExited = true
    clearTimeout(helloTimer)
    if (!helloDone) {
      rejectHello(new Error(`direct 后端提前退出 (exit code=${code})`))
    } else {
      // hello 之后退出：把还在等的 REST 请求全部 reject，避免挂死
      settleAllPendingRest(new Error(`direct 后端已退出 (exit code=${code})`))
    }
  })

  lines.on("line", (line) => {
    let frame: Record<string, unknown> | null = null
    try {
      frame = JSON.parse(line)
    } catch {
      return // 坏行忽略，不打断帧流
    }
    if (!frame || typeof frame !== "object") return

    const kind = frame["kind"]
    if (kind === "hello" && !helloDone) {
      helloDone = true
      clearTimeout(helloTimer)
      resolveHello()
      return
    }
    if (kind === "rest_reply") {
      // Ignore malformed frames (CLAUDE.md: bad frames are ignored). `id` must
      // be a finite number: a missing/non-numeric id yields NaN, and
      // `pendingRest.get(NaN)` never matches (NaN !== NaN), so the reply would
      // hang until the 30s REST timeout instead of being dropped. Same for
      // `status` — `new Response(body, { status: NaN })` throws RangeError.
      const id = Number(frame["id"])
      const status = Number(frame["status"])
      if (!Number.isFinite(id) || !Number.isFinite(status)) return
      const settle = pendingRest.get(id)
      if (settle) {
        pendingRest.delete(id)
        settle.resolve({ status, body: frame["body"] })
      }
      return
    }
    if (kind === "event") {
      const event = frame["frame"] as GlobalEvent | undefined
      if (!event || typeof event !== "object") return
      if (handlers.size > 0) {
        for (const handler of [...handlers]) {
          // 单个订阅者抛错不得连累其余订阅者，也不得打断帧循环
          // （与实时路径的单帧隔离同一纪律）。
          try {
            handler(event)
          } catch {
            // 订阅者的错归订阅者
          }
        }
      } else {
        pending.push(event)
      }
    }
  })

  const events: EventSource = {
    subscribe: async (onEvent) => {
      handlers.add(onEvent)
      const buffered = pending.splice(0, pending.length)
      for (const event of buffered) {
        // 逐事件隔离，与实时路径一致：裸 for 循环里一个抛错会（a）丢掉剩余
        // 缓冲事件，(b) 从 subscribe 抛出去——调用方拿不到退订函数，handler
        // 永久泄漏在 handlers 里。缓冲已整批取出，出错也要把退订交回去。
        try {
          onEvent(event)
        } catch {
          // 该事件的错归订阅者，其余事件继续
        }
      }
      return () => {
        handlers.delete(onEvent)
      }
    },
  }

  const cleanup = async () => {
    // Already gone: nothing to quit, wait for, or kill. Waiting would block the
    // full 2s for an exit event that fired long ago.
    if (childExited) {
      lines.close()
      errStream?.end()
      return
    }
    if (child.stdin.writable) {
      try {
        child.stdin.write(JSON.stringify({ kind: "quit" }) + "\n")
      } catch {
        // 管道已关，交给 kill 兜底
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const exited = await Promise.race([
      new Promise<boolean>((resolve) => child.once("exit", () => resolve(true))),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 2000)
      }),
    ])
    // Clear whichever branch lost, so a late exit cannot keep the process alive.
    clearTimeout(timer)
    if (!exited && !childExited) child.kill()
    lines.close()
    errStream?.end()
  }

  await helloPromise.catch((err: unknown) => {
    // 握手失败：回收子进程，避免留下孤儿后端
    child.kill()
    lines.close()
    errStream?.end()
    throw err
  })
  return { url: MARKER_URL, fetch: directFetch, events, cleanup, child }
}