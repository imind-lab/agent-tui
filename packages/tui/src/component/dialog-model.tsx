import { createMemo, createSignal } from "solid-js"
import { useLocal } from "../context/local"
import { map, pipe, flatMap, entries, filter, sortBy, take } from "remeda"
import { DialogSelect } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"
import { createDialogProviderOptions, DialogProvider } from "./dialog-provider"
import { DialogVariant } from "./dialog-variant"
import * as fuzzysort from "fuzzysort"
import { useConnected } from "./use-connected"
import { useSync } from "../context/sync"
import { useSDK } from "../context/sdk"
import { useToast } from "../ui/toast"
import { DialogPrompt } from "../ui/dialog-prompt"

export function DialogModel(props: { providerID?: string }) {
  const local = useLocal()
  const sync = useSync()
  const dialog = useDialog()
  const sdk = useSDK()
  const toast = useToast()
  const [query, setQuery] = createSignal("")

  const connected = useConnected()
  const providers = createDialogProviderOptions()

  const showExtra = createMemo(() => connected() && !props.providerID)

  const options = createMemo(() => {
    const needle = query().trim()
    const showSections = showExtra() && needle.length === 0
    const favorites = connected() ? local.model.favorite() : []
    const recents = local.model.recent()

    function toOptions(items: typeof favorites, category: string) {
      if (!showSections) return []
      return items.flatMap((item) => {
        const provider = sync.data.provider.find((provider) => provider.id === item.providerID)
        if (!provider) return []
        const model = provider.models[item.modelID]
        if (!model) return []
        // 虚拟默认条目（t32/trace32）：显示名跟随 config 的 model 串，在
        // Recent/Favorites 里与真实模型同名混排、段名却显示 TRACE32，会被
        // 误读为「段名显示错了」。后端在虚拟模型上附 realModel（背后指向
        // 的真实模型）——有映射时按真实模型/段名显示；选中行为不变（选
        // 虚拟默认即用背后同一模型，与显示一致）。
        const real = (model as { realModel?: { providerID: string; modelID: string } }).realModel
        if (real) {
          const realProvider = sync.data.provider.find((provider) => provider.id === real.providerID)
          const realInfo = realProvider?.models[real.modelID]
          if (realProvider && realInfo) {
            return [
              {
                key: item,
                value: { providerID: provider.id, modelID: model.id },
                title: realInfo.name ?? real.modelID,
                description: realProvider.name,
                category,
                onSelect: () => {
                  onSelect(provider.id, model.id)
                },
              },
            ]
          }
        }
        return [
          {
            key: item,
            value: { providerID: provider.id, modelID: model.id },
            title: model.name ?? item.modelID,
            description: provider.name,
            category,
            disabled: provider.id === "opencode" && model.id.includes("-nano"),
            footer: model.cost?.input === 0 && provider.id === "opencode" ? "Free" : undefined,
            onSelect: () => {
              onSelect(provider.id, model.id)
            },
          },
        ]
      })
    }

    const favoriteOptions = toOptions(favorites, "Favorites")
    const recentOptions = toOptions(
      recents.filter(
        (item) => !favorites.some((fav) => fav.providerID === item.providerID && fav.modelID === item.modelID),
      ),
      "Recent",
    )

    const providerOptions = pipe(
      sync.data.provider,
      sortBy(
        (provider) => provider.id !== "opencode",
        (provider) => provider.name,
      ),
      flatMap((provider) =>
        pipe(
          provider.models,
          entries(),
          filter(([_, info]) => info.status !== "deprecated"),
          filter(([_, info]) => (props.providerID ? info.providerID === props.providerID : true)),
          map(([model, info]) => ({
            value: { providerID: provider.id, modelID: model },
            title: info.name ?? model,
            releaseDate: info.release_date,
            description: favorites.some((item) => item.providerID === provider.id && item.modelID === model)
              ? "(Favorite)"
              : undefined,
            category: connected() ? provider.name : undefined,
            disabled: provider.id === "opencode" && model.includes("-nano"),
            footer: info.cost?.input === 0 && provider.id === "opencode" ? "Free" : undefined,
            onSelect() {
              onSelect(provider.id, model)
            },
          })),
          filter((option) => {
            if (!showSections) return true
            if (
              favorites.some(
                (item) => item.providerID === option.value.providerID && item.modelID === option.value.modelID,
              )
            )
              return false
            if (
              recents.some(
                (item) => item.providerID === option.value.providerID && item.modelID === option.value.modelID,
              )
            )
              return false
            return true
          }),
          (options) => sortModelOptions(options, props.providerID !== undefined),
        ),
      ),
    )

    const popularProviders = !connected()
      ? pipe(
          providers(),
          map((option) => ({
            ...option,
            category: "Popular providers",
          })),
          take(6),
        )
      : []

    if (needle) {
      return [
        ...sortModelOptions(
          fuzzysort.go(needle, providerOptions, { keys: ["title", "category"] }).map((x) => x.obj),
          false,
        ),
        ...fuzzysort.go(needle, popularProviders, { keys: ["title"] }).map((x) => x.obj),
      ]
    }

    return [...favoriteOptions, ...recentOptions, ...providerOptions, ...popularProviders]
  })

  const provider = createMemo(() =>
    props.providerID ? sync.data.provider.find((item) => item.id === props.providerID) : null,
  )

  const title = createMemo(() => {
    const value = provider()
    if (!value) return "Select model"
    return value.name
  })

  function onSelect(providerID: string, modelID: string) {
    local.model.set({ providerID, modelID }, { recent: true })
    const list = local.model.variant.list()
    const cur = local.model.variant.selected()
    if (cur === "default" || (cur && list.includes(cur))) {
      dialog.clear()
      return
    }
    if (list.length > 0) {
      dialog.replace(() => <DialogVariant />)
      return
    }
    dialog.clear()
  }

  // ---- Add model：给已有 provider 段补模型（PUT /provider/{pid}/models/{mid}） ----
  // 直连后端的私有端点：sdk.fetch 走 stdio 桥直达，无需 SDK 生成方法。
  // 目标段可以还没有任何模型（custom 新建 + 自动发现失败的段）。

  function pickProviderForAdd(): Promise<string | undefined> {
    const all = sync.data.provider_next.all
    if (all.length === 0) {
      toast.show({
        variant: "info",
        message: 'No connectable providers yet - use "Connect provider" first',
      })
      return Promise.resolve(undefined)
    }
    return new Promise((resolve) => {
      dialog.replace(() => (
        <DialogSelect
          title="Add model to provider"
          options={pipe(
            all,
            sortBy((x) => x.name.toLowerCase()),
            map((x) => ({
              title: x.name,
              value: x.id,
              description: x.id,
              category: "Providers",
            })),
          )}
          onSelect={(option) => resolve(option.value)}
        />
      ))
    })
  }

  async function promptModelID(pid: string): Promise<string | undefined> {
    const value = await DialogPrompt.show(dialog, `Add model to ${pid}`, {
      placeholder: "Model id (e.g. DeepSeek-V4-Flash-0731)",
    })
    if (value === null) return
    const modelID = value.trim()
    if (modelID) return modelID
    return promptModelID(pid)
  }

  async function addModelFlow(presetProviderID?: string) {
    const providerID = presetProviderID ?? (await pickProviderForAdd())
    if (!providerID) return
    const modelID = await promptModelID(providerID)
    if (!modelID) return
    const name = await DialogPrompt.show(dialog, `Add model to ${providerID}`, {
      placeholder: `Display name (optional, default: ${modelID})`,
    })
    if (name === null) return
    const displayName = name.trim()
    let resp: Response
    try {
      resp = await sdk.fetch(
        `${sdk.url}/provider/${providerID}/models/${encodeURIComponent(modelID)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(displayName ? { name: displayName } : {}),
        },
      )
    } catch (err) {
      toast.show({ variant: "error", message: `Add model failed: ${String(err)}` })
      return
    }
    if (!resp.ok) {
      let detail = `HTTP ${resp.status}`
      try {
        const data = (await resp.json()) as { error?: string }
        if (typeof data?.error === "string") detail = data.error
      } catch {
        // keep the HTTP status as detail
      }
      toast.show({ variant: "error", message: `Add model failed: ${detail}` })
      return
    }
    await sdk.client.instance.dispose()
    await sync.bootstrap()
    toast.show({ variant: "info", message: `Added ${modelID} to ${providerID}` })
    dialog.replace(() => <DialogModel providerID={providerID} />)
  }

  // providerID 弹窗且该段尚无模型 → 空列表提示（Add model 就在本弹窗 actions 里）。
  // 注意不能用 disabled（DialogSelect 会直接把 disabled 项过滤掉不渲染）；
  // 该项无 onSelect，选中回车无副作用。
  const emptyProviderHint = createMemo(() => {
    if (!props.providerID) return []
    const p = provider()
    if (!p || Object.keys(p.models).length > 0) return []
    return [
      {
        value: { providerID: props.providerID, modelID: "" },
        title: 'No models yet - use "Add model" below (Tab to actions)',
        category: p.name,
      },
    ]
  })

  return (
    <DialogSelect<ReturnType<typeof options>[number]["value"]>
      options={[...options(), ...emptyProviderHint()]}
      actions={[
        {
          command: "model.dialog.provider",
          title: connected() ? "Connect provider" : "View all providers",
          onTrigger() {
            dialog.replace(() => <DialogProvider />)
          },
        },
        {
          command: "model.dialog.add_model",
          title: "Add model",
          hidden: !connected(),
          onTrigger() {
            addModelFlow(props.providerID)
          },
        },
        {
          command: "model.dialog.favorite",
          title: "Favorite",
          hidden: !connected(),
          onTrigger: (option) => {
            local.model.toggleFavorite(option.value as { providerID: string; modelID: string })
          },
        },
      ]}
      onFilter={setQuery}
      flat={true}
      skipFilter={true}
      title={title()}
      current={local.model.current()}
    />
  )
}

export function sortModelOptions<T extends { footer?: string; releaseDate: string | number; title: string }>(
  options: T[],
  newestFirst: boolean,
) {
  if (newestFirst) return sortBy(options, [(option) => option.releaseDate, "desc"], (option) => option.title)
  return sortBy(
    options,
    (option) => option.footer !== "Free",
    [(option) => option.releaseDate, "desc"],
    (option) => option.title,
  )
}
