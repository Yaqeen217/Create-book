// Assets are named by the hash of what produced them. Editing one word changes
// one hash, so only that file is regenerated and only its approval is lost.
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { synthesize } from "./providers.mjs"

export const hash = (v) => createHash("sha256").update(typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v)).digest("hex").slice(0, 20)
export const imageKey = (book, pic) => hash({ k: "image", p: pic.prompt, s: book.theme.imageStyle })
export const audioKey = (lang, voice, text) => hash({ k: "audio", lang, v: [voice.id, voice.piper], text })
export const isSpoken = (book, line) => book.audio.mode !== "none" && (line.speak ?? (line.lang ?? book.language) === book.language)

/** Every line of a unit in reading order. */
export function linesOf(unit) {
  const out = [unit.title]
  for (const b of unit.blocks) {
    if (b.line) out.push(b.line)
    if (b.lines) out.push(...b.lines)
    if (b.turns) out.push(...b.turns)
    if (b.type === "list") out.push(...b.items)
    if (b.caption) out.push(b.caption)
    if (b.question) out.push(b.question)
    if (b.type === "vocab") for (const i of b.items) { out.push(...[i.word, ...i.forms].map((text) => ({ text }))); if (i.example) out.push(i.example) }
  }
  return out
}

export function listAssets(book) {
  const map = new Map()
  if (book.cover.image) { const key = imageKey(book, book.cover.image); map.set(key, { kind: "image", key, label: book.cover.image.alt, prompt: book.cover.image.prompt }) }
  for (const u of book.units) {
    map.set(`unit-${u.id}`, { kind: "unit", key: hash(u), unit: u.id, label: u.title.text })
    for (const b of u.blocks) {
      const pics = b.type === "image" ? [b.image] : b.type === "vocab" ? b.items.filter((i) => i.image).map((i) => i.image) : []
      for (const p of pics) { const key = imageKey(book, p); if (!map.has(key)) map.set(key, { kind: "image", key, unit: u.id, label: p.alt, prompt: p.prompt }) }
    }
    if (book.audio.mode !== "files") continue
    for (const l of linesOf(u)) {
      if (!isSpoken(book, l)) continue
      const lang = l.lang ?? book.language
      for (const v of book.audio.voices) { const key = audioKey(lang, v, l.text); if (!map.has(key)) map.set(key, { kind: "audio", key, unit: u.id, label: l.text, voice: v.id, lang }) }
    }
  }
  return [...map.values()]
}

const EXT = { image: ["png", "jpg", "webp", "svg"], audio: ["mp3", "wav", "m4a", "webm"] }
const dirFor = (dir, kind) => path.join(dir, "assets", kind)
export function findFile(dir, kind, key) {
  if (!EXT[kind]) return null
  for (const e of EXT[kind]) { const f = path.join(dirFor(dir, kind), `${key}.${e}`); if (fs.existsSync(f)) return f }
  return null
}
export function sniff(kind, b) {
  const s = b.subarray(0, 12).toString("latin1")
  if (kind === "image") return s.startsWith("\x89PNG") ? "png" : s.startsWith("\xff\xd8") ? "jpg" : s.startsWith("RIFF") && s.endsWith("WEBP") ? "webp" : /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(b.subarray(0, 400).toString("utf8")) ? "svg" : null
  return s.startsWith("ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) ? "mp3" : s.startsWith("RIFF") && s.endsWith("WAVE") ? "wav" : s.slice(4, 8) === "ftyp" ? "m4a" : s.startsWith("\x1aE\xdf\xa3") ? "webm" : null
}
export function saveFile(dir, kind, key, bytes) {
  const ext = sniff(kind, bytes)
  if (!ext) throw new Error(`not a supported ${kind} file`)
  fs.mkdirSync(dirFor(dir, kind), { recursive: true })
  const old = findFile(dir, kind, key)
  if (old) fs.rmSync(old)
  fs.writeFileSync(path.join(dirFor(dir, kind), `${key}.${ext}`), bytes)
}

// Approvals carry the file's own hash, so replacing a file reopens its review.
const reviewFile = (dir) => path.join(dir, "reviews.json")
export const readReviews = (dir) => (fs.existsSync(reviewFile(dir)) ? JSON.parse(fs.readFileSync(reviewFile(dir), "utf8")) : {})
const fileHash = (dir, a) => { if (a.kind === "unit") return a.key; const f = findFile(dir, a.kind, a.key); return f ? hash(fs.readFileSync(f)) : null }

export function statusOf(book, dir) {
  const reviews = readReviews(dir)
  return listAssets(book).map((a) => {
    const h = fileHash(dir, a), r = reviews[a.key]
    return { ...a, status: !h ? "missing" : r && r.hash === h ? r.decision : "pending", version: h }
  })
}
export function review(book, dir, key, decision, version) {
  if (!["approved", "rejected"].includes(decision)) throw new Error("decision must be approved or rejected")
  const a = statusOf(book, dir).find((x) => x.key === key)
  if (!a) throw new Error("this item is no longer in the book")
  if (a.status === "missing") throw new Error("nothing to review yet: the file does not exist")
  if (version !== undefined && version !== a.version) throw new Error("the file changed since you opened it, reload and review again")
  const all = readReviews(dir)
  all[key] = { decision, hash: a.version, at: new Date().toISOString() }
  fs.writeFileSync(reviewFile(dir), JSON.stringify(all, null, 2))
}

/** Speak what is missing (or exactly the keys asked for). Pictures are uploaded. One failure does not stop the rest. */
export async function generateAudio(book, dir, { keys, log = () => {} } = {}) {
  const todo = statusOf(book, dir).filter((a) => a.kind === "audio" && (keys ? keys.includes(a.key) : a.status === "missing"))
  const failed = []
  for (const a of todo) {
    try {
      const bytes = await synthesize(a.label, book.audio.voices.find((v) => v.id === a.voice))
      saveFile(dir, a.kind, a.key, bytes)
      log(`✓ ${a.kind} ${a.label}`)
    } catch (e) { failed.push({ key: a.key, label: a.label, error: e.message }); log(`✗ ${a.kind} ${a.label}: ${e.message}`) }
  }
  return { done: todo.length - failed.length, failed }
}
