// The only file that knows about outside tools. All of them are free and run
// on this machine: Ollama writes text, Piper speaks, Twemoji draws.
import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const env = (k) => process.env[k]?.trim()
const EMOJI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "@twemoji", "svg")

export const capabilities = () => ({ text: !!env("LLM_MODEL"), audio: !!env("PIPER_VOICES_DIR") })

export async function completeJson(system, user) {
  if (!env("LLM_MODEL")) throw new Error("no local model: set LLM_MODEL in .env (Ollama), or paste a finished book.json")
  const url = `${(env("LLM_BASE_URL") || "http://localhost:11434/v1").replace(/\/$/, "")}/chat/completions`
  const r = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(900_000),
    body: JSON.stringify({ model: env("LLM_MODEL"), response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  }).catch((e) => { throw new Error(`cannot reach the local model at ${url}: ${e.message}. Is Ollama running?`) })
  if (!r.ok) throw new Error(`the local model answered ${r.status}: ${(await r.text()).slice(0, 300)}`)
  return JSON.parse((await r.json()).choices[0].message.content)
}

/** Path of the Twemoji drawing for an emoji, or null. */
export function emojiFile(emoji) {
  const cps = [...emoji].map((c) => c.codePointAt(0).toString(16))
  const f = path.join(EMOJI, `${(cps.includes("200d") ? cps : cps.filter((c) => c !== "fe0f")).join("-")}.svg`)
  return fs.existsSync(f) ? f : null
}

export async function synthesize(text, voice) {
  if (!voice.piper) throw new Error(`voice "${voice.id}" has no piper name: upload a recording instead`)
  if (!env("PIPER_VOICES_DIR")) throw new Error("set PIPER_VOICES_DIR in .env, or upload a recording")
  const model = path.join(env("PIPER_VOICES_DIR"), `${voice.piper}.onnx`)
  if (!fs.existsSync(model)) throw new Error(`voice file not found: ${model}`)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "book-"))
  const out = path.join(tmp, "a.wav")
  try {
    await new Promise((ok, no) => {
      const p = spawn(env("PIPER_COMMAND") || "piper", ["--model", model, "--output_file", out], { stdio: ["pipe", "ignore", "pipe"] })
      let err = ""
      p.stderr.on("data", (d) => { err += d })
      p.on("error", (e) => no(new Error(`cannot start Piper: ${e.message}`)))
      p.on("close", (c) => (c === 0 ? ok() : no(new Error(`Piper failed: ${err.trim().split("\n").at(-1)}`))))
      p.stdin.on("error", () => {})
      p.stdin.end(text.replace(/\s+/g, " ") + "\n")
    })
    return fs.readFileSync(out)
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
}
