import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { load, save, list, bookDir } from "./store.mjs"
import { statusOf, review, generateAudio, findFile, saveFile, listAssets } from "./assets.mjs"
import { addUnits, moveUnit, placeUnit, updateUnit, removeUnit } from "./units.mjs"
import { buildLibrary, LIBRARY } from "./library.mjs"
import { generateBook, rewriteUnit, writeUnit, FORMAT } from "./generate.mjs"
import { capabilities } from "./providers.mjs"
import { build } from "./build.mjs"

const STUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "studio")
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".webm": "audio/webm", ".woff2": "font/woff2", ".pdf": "application/pdf" }

const read = async (req, max = 25e6) => {
  const parts = []; let n = 0
  for await (const c of req) { n += c.length; if (n > max) throw new Error("file is too large"); parts.push(c) }
  return Buffer.concat(parts)
}

export function createServer() {
  const send = (res, code, data) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(data)) }
  const file = (res, f) => {
    if (!f || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, { error: "not found" })
    const head = { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff" }
    if (f.endsWith(".svg")) head["content-security-policy"] = "sandbox; default-src 'none'; style-src 'unsafe-inline'"
    res.writeHead(200, head); fs.createReadStream(f).pipe(res)
  }
  // Changes run one at a time, so an older build can never replace a newer one.
  let last = Promise.resolve()
  const server = http.createServer((req, res) => {
    if (req.method === "GET") return void handle(req, res)
    last = last.then(() => handle(req, res))
  })
  async function handle(req, res) {
    try {
      // Local tool: only this machine's own pages may talk to it.
      const host = req.headers.host ?? ""
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return send(res, 403, { error: "forbidden" })
      if (req.method !== "GET" && req.headers.origin !== `http://${host}`) return send(res, 403, { error: "forbidden" })
      const parts = new URL(req.url, "http://x").pathname.split("/").filter(Boolean).map(decodeURIComponent)
      const json = async () => JSON.parse((await read(req)).toString("utf8") || "{}")
      const [top0, id, what, a, b] = parts
      if (!top0) return file(res, path.join(STUDIO, "index.html"))
      if (top0 === "studio.js" || top0 === "editor.js" || top0 === "studio.css") return file(res, path.join(STUDIO, top0))
      if (top0 === "preview") {
        const root = path.join(bookDir(id), "dist"), f = path.resolve(root, parts.slice(2).join("/") || "index.html")
        return f.startsWith(root + path.sep) ? file(res, f) : send(res, 404, { error: "not found" })
      }
      if (top0 === "library") {
        const f = path.resolve(LIBRARY, parts.slice(1).join("/") || "index.html")
        return f.startsWith(LIBRARY + path.sep) ? file(res, f) : send(res, 404, { error: "not found" })
      }
      if (top0 !== "api") return send(res, 404, { error: "not found" })
      if (id === "info") return send(res, 200, { capabilities: capabilities(), format: FORMAT, books: list().map((x) => { try { return { id: x, title: load(x).title.text } } catch (e) { return { id: x, title: x, error: e.message } } }) })
      if (id === "generate" && req.method === "POST") return send(res, 200, { id: save(await generateBook((await json()).prompt), { replace: false }).id })
      if (id === "import" && req.method === "POST") return send(res, 200, { id: save(await json(), { replace: false }).id })
      if (id === "library" && req.method === "POST") { const x = await json(); return send(res, 200, await buildLibrary({ title: x.title || undefined, final: !!x.final })) }
      if (id !== "books" || !what) return send(res, 404, { error: "not found" })
      const dir = bookDir(what), book = load(what)
      if (req.method === "GET") {
        if (!a) return send(res, 200, { book, items: statusOf(book, dir) })
        if (a === "file") { const x = listAssets(book).find((i) => i.key === b); return file(res, x && findFile(dir, x.kind, x.key)) }
        return send(res, 404, { error: "not found" })
      }
      if (req.method === "PUT" && a === "file") {
        const x = listAssets(book).find((i) => i.key === b && i.kind !== "unit")
        if (!x) return send(res, 404, { error: "this item is no longer in the book" })
        saveFile(dir, x.kind, x.key, await read(req)); return send(res, 200, { ok: true })
      }
      if (req.method === "POST") {
        const input = await json()
        if (a === "review") { review(book, dir, input.key, input.decision, input.version); return send(res, 200, { ok: true }) }
        if (a === "audio") return send(res, 200, await generateAudio(book, dir, { keys: input.keys }))
        if (a === "rewrite") { save(await rewriteUnit(book, input.unit, input.instruction)); return send(res, 200, { ok: true }) }
        if (a === "units") {
          const next = input.op === "add" ? addUnits(book, input.units, input.before) : input.op === "write" ? addUnits(book, await writeUnit(book, input.instruction), input.before)
            : input.op === "place" ? placeUnit(book, input.unit, input.before) : input.op === "update" ? updateUnit(book, input.unit, input.value, input.base)
            : input.op === "move" ? moveUnit(book, input.unit, input.by) : input.op === "remove" ? removeUnit(book, input.unit) : null
          if (!next) throw new Error("unknown change")
          save(next); // Contents, links and page numbers follow at once. Without Chromium only the PDF is left out.
          await build(next, dir).catch(() => build(next, dir, { pdf: false }))
          return send(res, 200, { ok: true })
        }
        if (a === "build") { const r = await build(book, dir, { final: !!input.final }); return send(res, 200, { draft: r.draft, open: r.open }) }
      }
      send(res, 404, { error: "not found" })
    } catch (e) { if (!res.headersSent) send(res, 400, { error: e.message }); else res.destroy() }
  }
  return server
}
