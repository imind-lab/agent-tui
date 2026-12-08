import { NodeFileSystem, NodePath } from "@effect/platform-node"
import { FileSystem, Path } from "effect"
import { FetchHttpClient } from "effect/unstable/http"
import { HttpClient } from "effect/unstable/http"
import { makeGlobalNode } from "./app-node"

// Fork trim (agent-tui): upstream also exports `requestExecutor`/`llmClient`
// global nodes backed by the `@opencode-ai/llm` package. That package is
// removed in this fork and nothing in the retained host uses them, so they are
// dropped to keep llm code out of the bundle.
export const filesystem = makeGlobalNode({ service: FileSystem.FileSystem, layer: NodeFileSystem.layer, deps: [] })
export const path = makeGlobalNode({ service: Path.Path, layer: NodePath.layer, deps: [] })
export const httpClient = makeGlobalNode({ service: HttpClient.HttpClient, layer: FetchHttpClient.layer, deps: [] })

export * as LayerNodePlatform from "./app-node-platform"
