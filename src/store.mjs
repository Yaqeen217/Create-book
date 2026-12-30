import fs from "node:fs"
import path from "node:path"
import { parseBook } from "./schema.mjs"
export const ROOT = path.resolve(process.env.BOOKS_DIR || "books")
export function bookDir(id) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id ?? "")) throw new Error("invalid book id")
  return path.join(ROOT, id)
}
export const load = (id) => {
  const f = path.join(bookDir(id), "book.json")
  if (!fs.existsSync(f)) throw new Error(`no book "${id}"`)
  return parseBook(JSON.parse(fs.readFileSync(f, "utf8")))
}
export function save(data, { replace = true } = {}) {
  const book = parseBook(data), dir = bookDir(book.id), f = path.join(dir, "book.json")
  if (fs.existsSync(f)) {
    if (!replace) throw new Error(`a book named "${book.id}" already exists`)
    fs.mkdirSync(path.join(dir, "history"), { recursive: true }) // every save keeps the one before it
    fs.copyFileSync(f, path.join(dir, "history", `${new Date().toISOString().replace(/[:.]/g, "-")}.json`))
  }
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(f + ".tmp", JSON.stringify(book, null, 2) + "\n")
  fs.renameSync(f + ".tmp", f)
  return book
}
export const list = () => (fs.existsSync(ROOT) ? fs.readdirSync(ROOT).filter((d) => fs.existsSync(path.join(ROOT, d, "book.json"))) : [])
