import fs from "node:fs"
import path from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import QRCode from "qrcode"
import { PDFDocument } from "pdf-lib"
import { statusOf } from "./assets.mjs"
import { renderer } from "./render.mjs"
import { copyFonts } from "./fonts.mjs"

const READER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "reader")

/** Writes dist/. A final build refuses while anything is not approved. */
export async function build(book, dir, { final = false, pdf = true } = {}) {
  const open = statusOf(book, dir).filter((a) => a.status !== "approved")
  if (final && open.length) throw new Error(`${open.length} item(s) not approved yet:\n` + open.slice(0, 20).map((a) => `  ${a.status}  ${a.kind}  ${a.label}${a.voice ? ` (${a.voice})` : ""}`).join("\n"))
  const draft = !final
  const dist = path.join(dir, "dist"), next = path.join(dir, `.dist-${process.pid}-${Date.now()}`)
  fs.mkdirSync(next, { recursive: true })
  try {
    const web = renderer(book, dir), t = web.t
    const write = (n, s) => fs.writeFileSync(path.join(next, n), s)
    book.units.forEach((u, i) => {
      const a = book.units[i - 1], z = book.units[i + 1]
      const nav = `<nav class="pager"><a href="${a ? `${a.id}.html` : "contents.html"}">${t[a ? "prev" : "contents"]}</a><a class="next" href="${z ? `${z.id}.html` : "contents.html"}">${t[z ? "next" : "contents"]}</a></nav>`
      write(`${u.id}.html`, web.page({ title: `${u.title.text} · ${book.title.text}`, body: web.unit(u, i), nav, draft, audio: true, unitId: u.id }))
    })
    write("index.html", web.page({ title: book.title.text, body: web.cover(), draft, kind: "front" }))
    write("contents.html", web.page({ title: `${t.contents} · ${book.title.text}`, body: web.toc(), draft, kind: "contents" }))
    write("reader.css", copyFonts(next) + fs.readFileSync(path.join(READER, "reader.css"), "utf8"))
    fs.copyFileSync(path.join(READER, "reader.js"), path.join(next, "reader.js"))

    const paper = renderer(book, dir, { print: true })
    const parts = []
    for (const [i, u] of book.units.entries()) {
      const qr = book.site.baseUrl && book.audio.mode !== "none"
        ? `<div class="qr">${await QRCode.toString(new URL(`${u.id}.html`, book.site.baseUrl.replace(/\/?$/, "/")).href, { type: "svg", margin: 0 })}<span>${t.scan}</span></div>` : ""
      parts.push(paper.unit(u, i).replace("</article>", `${qr}</article>`))
    }
    const sheet = (body) => paper.page({ title: book.title.text, body, draft })
    for (const [kind, set] of [["emoji", new Set([...web.used.emoji, ...paper.used.emoji])], ["", new Set([...web.used.files, ...paper.used.files])]]) for (const f of set) {
      const to = path.join(next, "assets", kind || path.basename(path.dirname(f)))
      fs.mkdirSync(to, { recursive: true })
      fs.copyFileSync(f, path.join(to, path.basename(f)))
    }
    if (pdf) await printBook({ dir: next, out: `${book.id}.pdf`, front: (pages) => paper.cover() + paper.toc(pages), parts, ids: book.units.map((u) => u.id), sheet })
    fs.rmSync(dist, { recursive: true, force: true })
    fs.renameSync(next, dist)
  } finally { fs.rmSync(next, { recursive: true, force: true }) }
  return { dist, draft, open: open.length }
}

/** Units start on a new page, so printing each one alone tells how many pages it
 *  takes. The contents page is then filled with the real page numbers. */
async function printBook({ dir, out, front, parts, ids, sheet }) {
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }).catch((e) => { throw new Error(`PDF needs Chromium once: npx playwright install chromium\n${e.message.split("\n")[0]}`) })
  const html = path.join(dir, "print.html")
  try {
    const p = await browser.newPage()
    const print = async (body) => {
      fs.writeFileSync(html, sheet(body))
      await p.goto(pathToFileURL(html).href, { waitUntil: "load" })
      await p.evaluate(() => document.fonts.ready)
      const bytes = await p.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true, outline: true, tagged: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: '<div style="width:100%;text-align:center;font-size:9px;color:#666"><span class="pageNumber"></span></div>' })
      return { bytes, count: (await PDFDocument.load(bytes)).getPageCount() }
    }
    const pages = {}
    let at = (await print(front(Object.fromEntries(ids.map((id) => [id, 888]))))).count + 1
    for (const [i, id] of ids.entries()) { pages[id] = at; at += (await print(parts[i])).count }
    const book = await print(front(pages) + parts.join(""))
    if (book.count !== at - 1) throw new Error(`page numbers do not add up (${book.count} pages, expected ${at - 1})`)
    fs.writeFileSync(path.join(dir, out), book.bytes)
  } finally { await browser.close(); fs.rmSync(html, { force: true }) }
}
