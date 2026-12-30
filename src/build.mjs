import fs from "node:fs"
import path from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import QRCode from "qrcode"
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
      const nav = `<nav class="pager"><a href="${a ? `${a.id}.html` : "index.html"}">${t[a ? "prev" : "home"]}</a>${z ? `<a class="next" href="${z.id}.html">${t.next}</a>` : ""}</nav>`
      write(`${u.id}.html`, web.page({ title: `${u.title.text} · ${book.title.text}`, body: web.unit(u, i), nav, draft, audio: true }))
    })
    write("index.html", web.page({ title: book.title.text, body: web.cover() + web.toc(), draft }))
    write("reader.css", copyFonts(next) + fs.readFileSync(path.join(READER, "reader.css"), "utf8"))
    fs.copyFileSync(path.join(READER, "reader.js"), path.join(next, "reader.js"))

    const paper = renderer(book, dir, { print: true })
    const parts = []
    for (const [i, u] of book.units.entries()) {
      const qr = book.site.baseUrl && book.audio.mode !== "none"
        ? `<div class="qr">${await QRCode.toString(new URL(`${u.id}.html`, book.site.baseUrl.replace(/\/?$/, "/")).href, { type: "svg", margin: 0 })}<span>${t.scan}</span></div>` : ""
      parts.push(paper.unit(u, i).replace("</article>", `${qr}</article>`))
    }
    write("print.html", paper.page({ title: book.title.text, body: paper.cover() + paper.toc() + parts.join(""), draft }))
    for (const [kind, set] of [["emoji", new Set([...web.used.emoji, ...paper.used.emoji])], ["", new Set([...web.used.files, ...paper.used.files])]]) for (const f of set) {
      const to = path.join(next, "assets", kind || path.basename(path.dirname(f)))
      fs.mkdirSync(to, { recursive: true })
      fs.copyFileSync(f, path.join(to, path.basename(f)))
    }
    if (pdf) await printPdf(path.join(next, "print.html"), path.join(next, `${book.id}.pdf`))
    fs.rmSync(path.join(next, "print.html"))
    fs.rmSync(dist, { recursive: true, force: true })
    fs.renameSync(next, dist)
  } finally { fs.rmSync(next, { recursive: true, force: true }) }
  return { dist, draft, open: open.length }
}

async function printPdf(html, out) {
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }).catch((e) => { throw new Error(`PDF needs Chromium once: npx playwright install chromium\n${e.message.split("\n")[0]}`) })
  try {
    const p = await browser.newPage()
    await p.goto(pathToFileURL(html).href, { waitUntil: "load" })
    await p.evaluate(() => document.fonts.ready)
    await p.pdf({ path: out, format: "A4", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: '<div style="width:100%;text-align:center;font-size:9px;color:#666"><span class="pageNumber"></span></div>', margin: { top: "16mm", bottom: "18mm", left: "16mm", right: "16mm" } })
  } finally { await browser.close() }
}
