#!/usr/bin/env bun
// 最小 NDJSON 直连后端（测试桩）：T32 直连协议契约的最小面。
//
// 线协议（每行一条 JSON 帧；契约唯一事实来源 = 主仓 CLAUDE.md「直连协议契约」）：
//   stdout: {"kind":"hello","version":"2"}              首帧（TUI 等它判就绪）
//           {"kind":"event","frame":{payload:{id,type,properties}}}  事件
//           {"kind":"rest_reply","id","status","body"}  REST 应答（id 原样带回）
//   stdin:  {"kind":"rest","id","method","path","query","body"} → 逐行处理
//           {"kind":"quit"}                             优雅退出
//
// 硬性约束：
//   - stdout 只写协议帧（全走 fs.writeSync(1)，不经异步缓冲，exit 不掉帧）
//   - stderr 是审计通道：每帧 rest 一行 `[direct] rest {METHOD} {path} -> {status}`
//   - 坏帧忽略（JSON 解析失败静默跳过，不打断帧流）
//   - 单帧异常隔离：rest 处理抛错 → 仍回 status:500（带原 id），不杀死进程
//   - quit / EOF 优雅退出：stderr 打退出标记后 exit 0
//   - stdin 原始字节 + 强制 UTF-8（坏字节 → U+FFFD，不抛异常、不断帧流）
//
// REST 最小路由（红线：未实现路由宁可 404，不回 200 空对象）：
//   GET /session             → 200 []（Session[] 合法 v1 形状）
//   GET /config/providers    → 200 []（ProviderConfig[] 合法 v1 形状）
//   GET /explode             → 抛错（单帧异常隔离的测试靶子）
//   其余                     → 404 {error:"not found", path}
//
// stdin 额外命令（非契约路由，只服务测试靶子）：
//   {"kind":"replay"}        → 发一条 session.updated 事件帧（会话回放靶子）
//   {"kind":"die"}           → 不回应答直接退出 exit 9（后端死亡靶子）

import { writeSync } from "node:fs"

const out = (s: string) => writeSync(1, s + "\n")
const err = (s: string) => writeSync(2, s + "\n")

/** opencode v1 事件帧形状（payload.{id,type,properties}）。 */
function emitEvent(id: string, type: string, properties: unknown) {
  out(JSON.stringify({ kind: "event", frame: { payload: { id, type, properties } } }))
}

function routeRest(method: string, path: string): { status: number; body: unknown } {
  switch (path) {
    case "/session":
      void method
      return { status: 200, body: [] } // Session[]
    case "/config/providers":
      return { status: 200, body: [] } // ProviderConfig[]
    case "/explode":
      throw new Error("stub: deliberate single-frame exception")
    default:
      return { status: 404, body: { error: "not found", path } }
  }
}

// ---- 帧循环 ------------------------------------------------------------
// 坏字节以 U+FFFD 顶替：fatal:false 的 TextDecoder 逐 chunk 流式解码，
// 多字节序列跨 chunk 的状态由 {stream:true} 续接，解码永不抛异常。

const decoder = new TextDecoder("utf-8", { fatal: false })
let remainder = ""

function handleLine(line: string) {
  if (line.endsWith("\r")) line = line.slice(0, -1)
  if (line === "") return
  let frame: Record<string, unknown>
  try {
    frame = JSON.parse(line)
  } catch {
    return // 坏帧忽略，不打断帧流
  }
  if (typeof frame !== "object" || frame === null) return

  switch (frame["kind"]) {
    case "rest": {
      const id = Number(frame["id"])
      const method = String(frame["method"] ?? "GET").toUpperCase()
      const path = String(frame["path"] ?? "/")
      let status: number
      let body: unknown
      try {
        const reply = routeRest(method, path)
        status = reply.status
        body = reply.body
      } catch {
        status = 500 // 单帧异常隔离：带 id 的 rest 帧仍回 500
        body = { error: "internal error" }
      }
      err(`[direct] rest ${method} ${path} -> ${status}`)
      out(JSON.stringify({ kind: "rest_reply", id, status, body }))
      break
    }
    case "quit":
      err("[direct] bye (quit)")
      process.exit(0)
    case "replay":
      // 会话回放靶子（契约：hello 后对每个恢复的会话回放 session.updated）。
      // 真实后端在握手时一次性写完；stub 用这条命令模拟"稍后回放"，
      // 好让传输层测试能在 subscribe 建立之后才检查回放帧。
      emitEvent("evt-replay", "session.updated", { info: { id: "ses_replay" } })
      break
    case "die":
      // 后端死亡靶子：不回任何应答直接退出（exit 9），让在飞请求只能靠
      // 传输层的退出处理 reject，而不是等 stub 回 rest_reply。
      err("[direct] bye (die)")
      process.exit(9)
      break
    default:
      break // 未知帧忽略
  }
}

process.stdin.on("data", (chunk: Uint8Array) => {
  remainder += decoder.decode(chunk, { stream: true })
  let idx: number
  while ((idx = remainder.indexOf("\n")) >= 0) {
    const line = remainder.slice(0, idx)
    remainder = remainder.slice(idx + 1)
    handleLine(line)
  }
})
process.stdin.on("end", () => {
  remainder += decoder.decode() // flush 残留多字节序列
  if (remainder) handleLine(remainder.replace(/\n$/, ""))
  err("[direct] bye (eof)")
  process.exit(0)
})

// hello 后立即发 server.connected（TUI 缺它界面停在初始渲染）。
out(JSON.stringify({ kind: "hello", version: "2" }))
emitEvent("evt-stub-1", "server.connected", {})
