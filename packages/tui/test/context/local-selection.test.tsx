import { expect, test } from "bun:test"
import { agent, model, renderLocal, session } from "../fixture/local"
import { json } from "../fixture/tui-client"

test("cycles all recent models in a stable order in both directions", async () => {
  await using setup = await renderLocal({
    models: [model("first"), model("second"), model("third")],
    preferences: { recent: ["first", "second", "third"].map((modelID) => ({ providerID: "communitytokens", modelID })) },
  })
  expect(setup.local.model.current()?.modelID).toBe("first")
  for (const id of ["second", "third", "first"]) {
    setup.local.model.cycle(1)
    expect(setup.local.model.current()?.modelID).toBe(id)
  }
  for (const id of ["third", "second", "first"]) {
    setup.local.model.cycle(-1)
    expect(setup.local.model.current()?.modelID).toBe(id)
  }
})

test("uses the last configured model and variant ahead of recents", async () => {
  await using setup = await renderLocal({
    models: [model("first"), model("second", ["low", "high"]), model("third")],
    preferences: { recent: [{ providerID: "communitytokens", modelID: "third" }] },
    fetch: (url) => {
      if (url.pathname === "/api/config")
        return json([
          { type: "document", info: { model: "communitytokens/first" } },
          { type: "document", info: { model: { providerID: "communitytokens", model: "second", variant: "high" } } },
          { type: "document", info: {} },
        ])
    },
  })
  expect(setup.local.model.selection()).toEqual({ providerID: "communitytokens", modelID: "second", variant: "high" })
})

test("switching agents restores their model and variant within the session", async () => {
  await using setup = await renderLocal({
    models: [model("first", ["low", "high"]), model("second", ["low", "high"]), model("third", ["low", "high"])],
    agents: [
      agent("build", { providerID: "communitytokens", id: "first", variant: "high" }),
      agent("plan", { providerID: "communitytokens", id: "second", variant: "low" }),
    ],
    sessions: [session("ses_first", { providerID: "communitytokens", id: "first", variant: "low" })],
  })
  await setup.data.session.sync("ses_first")
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  expect(setup.local.model.selection()).toEqual({ providerID: "communitytokens", modelID: "first", variant: "low" })
  setup.local.agent.move(1)
  expect(setup.local.agent.current()?.id).toBe("plan")
  expect(setup.local.model.selection()).toEqual({ providerID: "communitytokens", modelID: "second", variant: "low" })
  setup.local.model.set({ providerID: "communitytokens", modelID: "third" })
  setup.local.model.variant.set("high")
  setup.local.agent.move(-1)
  expect(setup.local.model.selection()).toEqual({ providerID: "communitytokens", modelID: "first", variant: "low" })
  setup.local.agent.set("plan")
  expect(setup.local.model.selection()).toEqual({ providerID: "communitytokens", modelID: "third", variant: "high" })
})

test("agent and model drafts are isolated across sessions and survive navigation", async () => {
  await using setup = await renderLocal({
    models: [model("first", ["low", "high"]), model("second", ["low", "high"])],
    agents: [agent("build"), agent("plan", { providerID: "communitytokens", id: "second" })],
    sessions: [
      session("ses_first", { providerID: "communitytokens", id: "first", variant: "low" }),
      session("ses_second", { providerID: "communitytokens", id: "second", variant: "high" }, "plan"),
    ],
  })
  await Promise.all([setup.data.session.sync("ses_first"), setup.data.session.sync("ses_second")])
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  setup.local.agent.set("plan")
  setup.local.model.variant.set("low")
  setup.route.navigate({ type: "session", sessionID: "ses_second" })
  expect(setup.local.agent.current()?.id).toBe("plan")
  expect(setup.local.model.variant.current()).toBe("high")
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  expect(setup.local.agent.current()?.id).toBe("plan")
  expect(setup.local.model.variant.current()).toBe("low")
  setup.local.agent.set("build")
  expect(setup.local.model.selection()).toEqual({ providerID: "communitytokens", modelID: "first", variant: "low" })
})

test("retains an unavailable saved session model instead of selecting a fallback", async () => {
  const selected = { providerID: "communitytokens", id: "missing", variant: "high" }
  await using setup = await renderLocal({
    models: [model("first", ["low", "high"]), model("second")],
    agents: [agent("build", { providerID: "communitytokens", id: "first", variant: "low" })],
    sessions: [session("ses_first", selected)],
  })
  await setup.data.session.sync("ses_first")
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  expect(setup.local.model.selection()).toEqual({ providerID: "communitytokens", modelID: "missing", variant: "high" })
  expect(setup.local.model.available()).toBe(false)
  expect(setup.data.session.get("ses_first")?.model).toEqual(selected)
})

test("a new session swaps no other model in for an unavailable CLI model", async () => {
  await using setup = await renderLocal({
    models: [model("first"), model("second")],
    args: { model: "communitytokens/missing-cli" },
    preferences: {
      recent: [
        { providerID: "communitytokens", modelID: "missing-recent" },
        { providerID: "communitytokens", modelID: "second" },
      ],
    },
  })
  // A model named on the command line is not swapped for another one when it cannot be reached.
  expect(setup.local.model.current()).toBeUndefined()
})

test("a manual agent switch supersedes the CLI agent after its commit", async () => {
  await using setup = await renderLocal({
    args: { agent: "build" },
    agents: [agent("build"), agent("plan")],
    sessions: [session("ses_first", { providerID: "communitytokens", id: "first" })],
    fetch: selectionMessage,
  })
  await setup.data.session.sync("ses_first")
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  setup.local.agent.set("plan")
  await publishSelection(setup, "plan", "first")
  expect(setup.local.agent.current()?.id).toBe("plan")
  setup.route.navigate({ type: "home" })
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  expect(setup.local.agent.current()?.id).toBe("plan")
})

test("a session switched to a hidden agent reports it as current without listing it", async () => {
  await using setup = await renderLocal({
    agents: [agent("build"), agent("plan"), { ...agent("helper"), hidden: true }],
    sessions: [session("ses_first", { providerID: "communitytokens", id: "first" }, "helper")],
  })
  await setup.data.session.sync("ses_first")
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  expect(setup.local.agent.current()?.id).toBe("helper")
  expect(setup.local.agent.list().map((item) => item.id)).toEqual(["build", "plan"])
  setup.local.agent.move(1)
  expect(setup.local.agent.current()?.id).toBe("build")
})

test("a late inactive-agent acknowledgment preserves its choice after the active agent commits", async () => {
  await using setup = await renderLocal({
    models: [model("first"), model("second"), model("third")],
    agents: [agent("build"), agent("plan", { providerID: "communitytokens", id: "second" })],
    sessions: [session("ses_first", { providerID: "communitytokens", id: "first" })],
    fetch: selectionMessage,
  })
  await setup.data.session.sync("ses_first")
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  setup.local.agent.set("plan")
  setup.local.model.set({ providerID: "communitytokens", modelID: "third" })
  setup.local.model.trackSessionCommit("ses_first", { providerID: "communitytokens", id: "third" }, "plan")
  setup.local.agent.set("build")
  await publishSelection(setup, "plan", "third")
  setup.local.model.trackSessionCommit("ses_first", { providerID: "communitytokens", id: "first" }, "build")
  await publishSelection(setup, "build", "first")
  setup.local.agent.set("plan")
  expect(setup.local.model.current()?.modelID).toBe("third")
})

test("same-model agent switches clear drafts without a model acknowledgment", async () => {
  await using setup = await renderLocal({
    models: [model("first"), model("second")],
    agents: [agent("build"), agent("plan")],
    sessions: [session("ses_first", { providerID: "communitytokens", id: "first" })],
    fetch: selectionMessage,
  })
  await setup.data.session.sync("ses_first")
  setup.route.navigate({ type: "session", sessionID: "ses_first" })
  setup.local.agent.set("plan")
  setup.local.model.trackSessionCommit("ses_first", { providerID: "communitytokens", id: "first" }, "plan")
  await publishSelection(setup, "plan", "first", false)
  await publishSelection(setup, "plan", "second")
  expect(setup.local.model.current()?.modelID).toBe("second")
})

test("focused side thread isolates model and variant changes and keeps its agent fixed", async () => {
  const main = session("ses_main", { providerID: "communitytokens", id: "first", variant: "low" }, "build")
  const side = session("ses_side", { providerID: "communitytokens", id: "first", variant: "low" }, "build")
  await using setup = await renderLocal({
    agents: [agent("build"), agent("plan")],
    models: [model("first", ["low", "high"]), model("second", ["low", "high"])],
    sessions: [main, side],
    preferences: { recent: [{ providerID: "communitytokens", modelID: "first" }], variant: {} },
  })
  await setup.data.session.sync("ses_main")
  setup.data.session.rememberSide("ses_main", side)
  setup.route.navigate({ type: "session", sessionID: "ses_main" })
  setup.local.session.focus("ses_side")

  setup.local.agent.set("plan")
  expect(setup.local.agent.current("ses_side")?.id).toBe("build")
  expect(setup.local.agent.current("ses_main")?.id).toBe("build")

  setup.local.model.set({ providerID: "communitytokens", modelID: "second" }, { recent: true })
  setup.local.model.variant.set("high")
  expect(setup.local.model.current("ses_side")?.modelID).toBe("second")
  expect(setup.local.model.variant.current("ses_side")).toBe("high")
  expect(setup.local.model.current("ses_main")?.modelID).toBe("first")
  expect(setup.local.model.variant.current("ses_main")).toBe("low")
  expect(setup.local.model.recent()).toEqual([{ providerID: "communitytokens", modelID: "first" }])

  // Unfocusing returns commands to the main session without losing the side thread's draft.
  setup.local.session.focus(undefined)
  expect(setup.local.model.current()?.modelID).toBe("first")
  expect(setup.local.model.variant.current()).toBe("low")
  expect(setup.local.model.parsed("ses_side").model).toBe("second")

  // Navigating to another route clears any focused embedded session.
  setup.local.session.focus("ses_side")
  setup.route.navigate({ type: "home" })
  await setup.renderOnce()
  expect(setup.local.session.focused()).toBeUndefined()
  // Global variant preference was not overwritten by the side thread.
  setup.local.model.set({ providerID: "communitytokens", modelID: "second" })
  expect(setup.local.model.variant.current()).toBeUndefined()
})

async function publishSelection(
  setup: Awaited<ReturnType<typeof renderLocal>>,
  agent: string,
  modelID: string,
  changed = true,
) {
  setup.events.emit({
    id: `evt_${crypto.randomUUID()}`,
    type: "session.agent.selected",
    created: 1,
    durable: { aggregateID: "ses_first", seq: 1, version: 1 },
    data: { sessionID: "ses_first", agent },
  })
  if (changed)
    setup.events.emit({
      id: `evt_${crypto.randomUUID()}_${modelID}`,
      type: "session.model.selected",
      created: 2,
      durable: { aggregateID: "ses_first", seq: 2, version: 1 },
      data: { sessionID: "ses_first", model: { providerID: "communitytokens", id: modelID } },
    })
  await setup.waitFor(async () => {
    await Bun.sleep(10)
    const session = setup.data.session.get("ses_first")
    return session?.agent === agent && session.model?.id === modelID
  })
}

function selectionMessage(url: URL) {
  if (!url.pathname.includes("/message/")) return
  const id = url.pathname.split("/").at(-1)!
  return json({
    data: {
      id,
      type: "model-switched",
      model: { providerID: "communitytokens", id: id.split("_").at(-1) },
      time: { created: 2 },
    },
  })
}
