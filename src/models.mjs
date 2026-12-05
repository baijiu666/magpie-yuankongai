export const PROVIDER_SDK = "@ai-sdk/openai-compatible"

export function singleModelTable({ id, context, output, image = false, reasoning = true, tools = false }) {
  return {
    [id]: {
      name: id,
      limit: { context, output },
      modalities: { input: image ? ["text", "image"] : ["text"], output: ["text"] },
      attachment: image,
      reasoning,
      tool_call: tools,
    },
  }
}

export function modelEntries(models, apiBase) {
  const entries = {}
  for (const [id, model] of Object.entries(models)) {
    const image = model.modalities?.input?.includes("image") === true
    entries[id] = {
      id,
      name: model.name,
      apiId: id,
      api: { id, url: apiBase, npm: PROVIDER_SDK },
      status: "active",
      capabilities: {
        reasoning: model.reasoning === true,
        attachment: model.attachment === true,
        toolcall: model.tool_call === true,
        input: { text: true, image, audio: false, video: false, pdf: false },
        output: { text: true },
      },
      limit: model.limit,
    }
  }
  return entries
}