// Several separate books on one site: a shelf page plus a folder per book.
import fs from "node:fs"
import path from "node:path"
import { ROOT, list, load, bookDir } from "./store.mjs"
import { build } from "./build.mjs"
import { statusOf } from "./assets.mjs"
import { emojiFile } from "./providers.mjs"
import { esc, dirOf, inkOn } from "./text.mjs"
import { UI } from "./render.mjs"
import { copyFonts } from "./fonts.mjs"

export const LIBRARY = path.join(ROOT, "_library")
/** A final library holds only books with everything approved; the rest are reported. */
export async function buildLibrary({ title = "مكتبتي", final = false, pdf = true, lang = "ar" } = {}) {
  const ready = [], skipped = []
  for (const id of list()) {
    const book = load(id), open = statusOf(book, bookDir(id)).filter((a) => a.status !== "approved").length
    if (final && open) { skipped.push({ id, title: book.title.text, open }); continue }
    ready.push(book)
  }
  if (!ready.length) throw new Error(final ? "no book has everything approved yet" : "there are no books yet")
  const next = path.join(ROOT, `.library-${process.pid}-${Date.now()}`), t = UI[lang]
  fs.mkdirSync(next, { recursive: true })
  try {
    const cards = []
    for (const b of ready) {
      const { dist } = await build(b, bookDir(b.id), { final, pdf })
      fs.cpSync(dist, path.join(next, b.id), { recursive: true })
      const art = b.cover.emoji && emojiFile(b.cover.emoji)
      if (art) fs.copyFileSync(art, path.join(next, b.id, "cover.svg"))
      cards.push(`<li><a href="${b.id}/index.html" style="background:${b.theme.accent};color:${inkOn(b.theme.accent)}">${art ? `<img src="${b.id}/cover.svg" alt="">` : ""}<b lang="${esc(b.title.lang ?? b.language)}" dir="${dirOf(b.title.lang ?? b.language)}">${esc(b.title.text)}</b>${b.title.translation ? `<span dir="auto">${esc(b.title.translation)}</span>` : ""}<small>${esc(t.units(b.units.length))}</small></a></li>`)
    }
    const css = `${copyFonts(next)}*{box-sizing:border-box}body{margin:0;font:18px/1.6 "Noto Sans Variable","Noto Sans Arabic Variable",Tahoma,Arial,sans-serif;color:#1c2526;background:#fff}main{max-width:70rem;margin:0 auto;padding:2.5rem 1.25rem}h1{font-size:2.6rem;line-height:1.3;margin:0 0 2rem}ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,14rem),1fr));gap:1.5rem}a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.4rem;aspect-ratio:3/4;padding:1.5rem;border-radius:.4rem;text-align:center;text-decoration:none}a:focus-visible{outline:4px solid #1c2526;outline-offset:3px}img{width:6rem;height:6rem;margin-bottom:.8rem}b{font-size:1.6rem;line-height:1.3}small{margin-top:.6rem}footer{color:#56666a;font-size:.8rem;margin-top:2.5rem}`
    fs.writeFileSync(path.join(next, "index.html"), `<!DOCTYPE html>
<html lang="${lang}" dir="${dirOf(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${final ? "" : '<meta name="robots" content="noindex">'}<link rel="icon" href="data:,"><style>${css}</style></head><body><main><h1>${esc(title)}</h1><ul>${cards.join("")}</ul><footer>${esc(t.art)}</footer></main></body></html>`)
    fs.rmSync(LIBRARY, { recursive: true, force: true }); fs.renameSync(next, LIBRARY)
  } finally { fs.rmSync(next, { recursive: true, force: true }) }
  return { dir: LIBRARY, books: ready.length, skipped }
}
