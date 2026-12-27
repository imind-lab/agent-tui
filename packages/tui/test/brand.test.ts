import { expect, test } from "bun:test"
import { BRAND_LABEL, BRAND_NAME, BRAND_VERSION } from "../src/brand"
import { logo } from "../src/logo"

test("brand identity is ImindDebugger", () => {
  expect(BRAND_NAME).toBe("ImindDebugger")
  expect(BRAND_VERSION).toBe("0.1.0")
  expect(BRAND_LABEL).toBe("ImindDebugger 0.1.0")
})

test("home logo is the ImindDebugger wordmark", () => {
  expect(logo.left).toEqual([
    "▄▄▄▄       ▄         ▄",
    " ██  █▀█▀█ ▄ █▀▀▄ █▀▀█",
    " ██  █_█_█ █ █__█ █__█",
    "▀▀▀▀ ▀~▀~▀ ▀ ▀~~▀ ▀▀▀▀",
  ])
  expect(logo.right).toEqual([
    "▄▄▄▄      ▄                            ",
    "█__█ █▀▀█ █▀▀█ █__█ █▀▀█ █▀▀█ █▀▀█ █▀▀▄",
    "█__█ █^^^ █__█ █__█ █▄▄█ █▄▄█ █^^^ █___",
    "▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▄▄▄▀ ▄▄▄▀ ▀▀▀▀ ▀   ",
  ])
})
