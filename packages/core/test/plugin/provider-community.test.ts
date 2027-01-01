import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { Agent } from "@opencode/core/agent"
import { Model } from "@opencode/core/model"
import { Permission } from "@opencode/core/permission"
import { Plugin } from "@opencode/core/plugin"
import { AgentPlugin } from "@opencode/core/plugin/agent"
import { PluginHost } from "@opencode/core/plugin/host"
import { ProviderPlugins } from "@opencode/core/plugin/provider"
import { CommunityPlugin } from "@opencode/core/plugin/provider/community"
import { Provider } from "@opencode/core/provider"
import { withEnv } from "../fixture/env"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)
const providerID = Provider.ID.make("communitytokens")
const modelID = Model.ID.make("deepseek-v4.1-flash")
const other = { provider: Provider.ID.make("other"), model: Model.ID.make("somebody-elses") }

const connect = (key: string | undefined) => withEnv({ COMMUNITYTOKENS_API_KEY: key }, () => load)
const load = Effect.gen(function* () {
  yield* CommunityPlugin.effect(yield* PluginHost.make(yield* Plugin.Service, "test"))
  const models = yield* Model.Service
  return { chosen: yield* models.default(), available: yield* models.available() }
})
// A provider somebody connected for other work, which must never answer in our model's place.
const connectOther = Effect.gen(function* () {
  const providers = yield* Provider.Service
  yield* providers.transform((editor) => {
    editor.update(other.provider, (provider) => {
      provider.activation = "enabled"
      provider.package = "@opencode/ai/providers/openai-compatible"
    })
    editor.models.update(other.provider, other.model, () => {})
  })
})

describe("CommunityPlugin", () => {
  it.effect("offers DeepSeek on our network as the default model once there is a key", () =>
    Effect.gen(function* () {
      const found = yield* connect("ctk_your_key")
      expect(found.chosen).toMatchObject({ providerID, id: modelID })
      const provider = yield* (yield* Provider.Service).get(providerID)
      expect(provider?.settings?.baseURL).toBe("https://gateway.communitytokens.org/v1")
      expect(provider?.package).toBe("@opencode/ai/providers/openai-compatible")
    }),
  )

  it.effect("stays inside what the gateway and the model take", () =>
    Effect.gen(function* () {
      const model = (yield* connect("ctk_your_key")).chosen
      expect(model?.limit).toEqual({ context: 262_144, input: 160_000, output: 32_768 })
      // vLLM refuses "medium" and "minimal" for DeepSeek V4.1.
      expect(model?.variants.map((variant) => String(variant.id))).toEqual(["low", "high", "max"])
      expect(model?.settings?.reasoningEffort).toBe("high")
      expect(model?.compatibility).toMatchObject({ reasoningField: "reasoning_content", requireReasoning: true })
      expect(model?.capabilities).toMatchObject({ tools: true, input: ["text"] })
    }),
  )

  it.effect("offers Qwen beside it, inside the context its computer serves", () =>
    Effect.gen(function* () {
      const found = yield* connect("ctk_your_key")
      const qwen = found.available.find((model) => model.id === "qwen4-64k:latest")
      expect(qwen).toMatchObject({
        providerID,
        limit: { context: 65_536, output: 16_384 },
        settings: { reasoningEffort: "medium" },
      })
    }),
  )

  it.effect("picks no model in place of ours when ours cannot be reached", () =>
    Effect.gen(function* () {
      yield* connectOther
      const found = yield* connect(undefined)
      expect(found.available.map((model) => model.id)).toContain(other.model)
      expect(found.chosen).toBeUndefined()
    }),
  )

  it.effect("leaves OpenCode's own hosted provider out", () =>
    Effect.sync(() => {
      const ids = ProviderPlugins.map((plugin) => plugin.id)
      expect(ids).toContain("opencode.provider.community")
      expect(ids).not.toContain("opencode.provider.opencode")
    }),
  )
})

describe("default permissions", () => {
  const effects = (id: string) =>
    Effect.gen(function* () {
      yield* AgentPlugin.Plugin.effect(yield* PluginHost.make(yield* Plugin.Service, "test"))
      const agent = yield* (yield* Agent.Service).get(Agent.ID.make(id))
      return (action: string, resource: string) =>
        Permission.evaluate(action, resource, agent?.permissions ?? []).effect
    })

  for (const id of ["build", "general", "explore"])
    it.effect(`asks before ${id} runs a command, opens an address or leaves the project`, () =>
      Effect.gen(function* () {
        const effect = yield* effects(id)
        expect(effect("shell", "rm -rf build")).toBe("ask")
        expect(effect("webfetch", "https://example.com")).toBe("ask")
        expect(effect("external_directory", "/etc/*")).toBe("ask")
        expect(effect("read", "src/index.ts")).toBe("allow")
        expect(effect("opencode_api", "POST /api/experimental/automation")).not.toBe("allow")
      }),
    )

  it.effect("lets the main agent edit the project, and asks where an edit can start a program", () =>
    Effect.gen(function* () {
      const effect = yield* effects("build")
      expect(effect("edit", "src/index.ts")).toBe("allow")
      for (const path of [".git/hooks/pre-commit", "sub/.git/config", ".opencode/plugins/a.ts", "opencode.json", "app/opencode.jsonc"])
        expect(effect("edit", path)).toBe("ask")
    }),
  )
})
