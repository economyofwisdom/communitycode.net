import { define } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import { Integration } from "../../integration.js"
import { Model } from "../../model.js"
import { Provider } from "../../provider.js"

const providerID = Provider.ID.make("communitytokens")
const integrationID = Integration.ID.make("communitytokens")
const modelID = Model.ID.make("deepseek-v4.1-flash")
const qwenID = Model.ID.make("qwen4-64k:latest")

/** Community Tokens: computers that people share, behind one OpenAI-compatible address. */
export const CommunityPlugin = define({
  id: "opencode.provider.community",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.integration.transform((editor) => {
      editor.update(integrationID, (integration) => {
        integration.name = "Community Tokens"
      })
      editor.method.update({ integrationID, method: { type: "key", label: "Community Tokens key" } })
      editor.method.update({ integrationID, method: { type: "env", names: ["COMMUNITYTOKENS_API_KEY"] } })
    })
    yield* ctx.provider.transform((providers) => {
      providers.update(providerID, (provider) => {
        provider.name = "Community Tokens"
        provider.integrationID = integrationID
        provider.package = "@opencode/ai/providers/openai-compatible"
        provider.settings = { ...provider.settings, baseURL: "https://gateway.communitytokens.org/v1" }
      })
      providers.models.update(providerID, modelID, (model) => {
        model.name = "DeepSeek V4.1 Flash"
        model.family = Model.Family.make("deepseek-flash")
        model.capabilities = { tools: true, input: ["text"], output: ["text"] }
        // The gateway takes requests up to 1 MiB, which a full window of code and thinking would pass, and gives a
        // call that thinks up to 32,768 tokens to answer.
        model.limit = { context: 262_144, input: 160_000, output: 32_768 }
        // DeepSeek needs its earlier thinking back after a tool call.
        model.compatibility = { reasoningField: "reasoning_content", requireReasoning: true }
        // A call that asks for no thinking is cut at 4,096 tokens, too few to write a longer file.
        model.settings = { ...model.settings, reasoningEffort: "high" }
        // vLLM refuses "minimal" and "medium" for DeepSeek V4.1.
        model.variants = ["low", "high", "max"].map((effort) => ({
          id: Model.VariantID.make(effort),
          settings: { reasoningEffort: effort },
        }))
        model.experimental = { ...model.experimental, defaultVariant: Model.VariantID.make("high") }
      })
      providers.models.update(providerID, qwenID, (model) => {
        model.name = "Qwen 4 35B"
        model.family = Model.Family.make("qwen")
        model.capabilities = { tools: true, input: ["text"], output: ["text"] }
        model.limit = { context: 65_536, output: 16_384 }
        // Asked for nothing, Qwen writes about twice as much for the same result, and thinking off is cut at 4,096.
        model.settings = { ...model.settings, reasoningEffort: "medium" }
        model.variants = ["low", "medium", "high"].map((effort) => ({
          id: Model.VariantID.make(effort),
          settings: { reasoningEffort: effort },
        }))
        model.experimental = { ...model.experimental, defaultVariant: Model.VariantID.make("medium") }
      })
    })
    yield* ctx.model.transform((models) => {
      models.default.set(providerID, modelID)
    })
  }),
})
