import { LayerNode } from "./layer-node"

// Fork trim (agent-tui): upstream `build()` auto-assembles the full location
// service map (location-services.ts -> agent/aisdk/catalog/command/config/
// session/plugin/skill/tool/... layer tree) when a root has
// LocationServiceMap.node unbound. Every root the direct host compiles
// (Global.node, TuiConfig.node, FSUtil.node, Npm.node graphs) has no unbound
// LocationServiceMap.node, so the conditional branch and its import of
// location-services.ts are removed to keep provider/llm/session/agent code out
// of the bundle. If a layer tree with an unbound LocationServiceMap.node is
// ever compiled here, LayerNode.compile throws "Unbound layer node" — the
// accepted degradation for this fork.
export function build<A, E>(root: LayerNode.Node<A, E, any>, replacements: LayerNode.Replacements = []) {
  return LayerNode.compile(root, replacements)
}

export * as AppNodeBuilder from "./app-node-builder"
