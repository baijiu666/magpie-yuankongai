export function parseJsonText(text) {
  try {
    return JSON.parse(String(text ?? ""))
  } catch {
    return null
  }
}

export function errorResponse(status, code, message) {
  return new Response(JSON.stringify({ error: { type: "upstream_error", code, message } }), {
    status,
    headers: { "content-type": "application/json" },
  })
}

export function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  })
}

export function readJsonBody(init) {
  const raw = init?.body
  if (typeof raw === "string") return parseJsonText(raw)
  if (raw instanceof Uint8Array) return parseJsonText(new TextDecoder().decode(raw))
  return null
}

export function* ssePayloadsOfText(text) {
  for (const line of String(text ?? "").split("\n")) {
    if (!line.startsWith("data:")) continue
    const payload = line.slice(5).trim()
    if (payload && payload !== "[DONE]") yield payload
  }
}

export async function* ssePayloads(response) {
  const reader = response.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let start = 0
      let index
      while ((index = buffer.indexOf("\n", start)) >= 0) {
        const line = buffer.slice(start, index).replace(/\r$/, "")
        start = index + 1
        if (!line.startsWith("data:")) continue
        const payload = line.slice(5).trim()
        if (payload && payload !== "[DONE]") yield payload
      }
      buffer = start > 0 ? buffer.slice(start) : buffer
    }
    buffer += decoder.decode()
    for (const payload of ssePayloadsOfText(buffer)) yield payload
  } finally {
    try {
      await reader.cancel()
    } catch {}
  }
}