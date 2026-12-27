/**
 * 首页 logo：ImindDebugger 字标的「图片化」像素矩阵（半块字符渲染）。
 *
 * 由 scripts/generate-logo-pixels.py 生成（PIL 字体栅格化 → 降采样到终端格）；
 * 每个字符对应一个终端格：
 *   " " 空格=留白  "#"=满前景(U+2588)  "="=上半格(U+2580)  "-"=下半格(U+2584)
 * left = "IMIND"（弱色系），right = "DEBUGER"（强色系），组件按主题着色。
 * 重新生成：cd packages/tui && python3 scripts/generate-logo-pixels.py
 */

export const logoWordmark = {
  left: [
    "=##= =#- =#--=##= ##  #-=#==#-",
    " =#  =##-##-  #-  ### #-=#  =#",
    " =#  =#=#=#-  #-  #=-##-=#  =#",
    "=##= =#   #--=##= #= -#-=#==#-",
  ],

  right: [
    "#=== ==== #===-#  #-==== #==--#===",
    "#  #=#=-- #==#-#  #== -= #=---#-=#",
    "#  #=#=-- #=-#=#  #== =#-#-- -#=#-",
    "#=== #=== #===-==== ==== #==--# -#",
  ],
}

// Background pulse art (dialog-retry-action BgPulse) keeps the legacy "go"
// wordmark; unrelated to the home logo.
export const go = {
  left: ["    ", "█▀▀▀", "█_^█", "▀▀▀▀"],
  right: ["    ", "█▀▀█", "█__█", "▀▀▀▀"],
}

export const marks = "_^~,"
