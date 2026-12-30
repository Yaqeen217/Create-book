import fs from "node:fs"
import { load, save, list, bookDir } from "./store.mjs"
import { statusOf, generateAudio } from "./assets.mjs"
import { generateBook, FORMAT } from "./generate.mjs"
import { build } from "./build.mjs"
import { addUnits } from "./units.mjs"
import { buildLibrary } from "./library.mjs"
import { createServer } from "./server.mjs"

const [cmd, arg, ...flags] = process.argv.slice(2)
const log = (s) => console.log(s)
const commands = {
  studio() { const port = Number(process.env.PORT || 4300); createServer().listen(port, "127.0.0.1", () => log(`http://localhost:${port}`)) },
  async new() { const b = save(await generateBook(fs.existsSync(arg) ? fs.readFileSync(arg, "utf8") : arg, { log }), { replace: false }); log(`books/${b.id}/book.json`) },
  import() { log(save(JSON.parse(fs.readFileSync(arg, "utf8"))).id) },
  async audio() { const r = await generateAudio(load(arg), bookDir(arg), { log }); if (r.failed.length) process.exitCode = 1 },
  status() { const n = {}; for (const a of statusOf(load(arg), bookDir(arg))) { const k = `${a.kind} ${a.status}`; n[k] = (n[k] ?? 0) + 1 } console.table(n) },
  async build() { const r = await build(load(arg), bookDir(arg), { final: flags.includes("--final"), pdf: !flags.includes("--no-pdf") }); log(`${r.dist}${r.draft ? ` (draft, ${r.open} not approved)` : ""}`) },
  "add-units"() { const b = save(addUnits(load(arg), JSON.parse(fs.readFileSync(flags[0], "utf8")))); log(`${b.id}: ${b.units.length} units`) },
  async library() { const all = [arg, ...flags].filter(Boolean); const r = await buildLibrary({ final: all.includes("--final"), pdf: !all.includes("--no-pdf"), title: all.find((x) => !x.startsWith("--")) }); log(`${r.dir}: ${r.books} book(s)`); r.skipped.forEach((s) => log(`  skipped ${s.id}: ${s.open} not approved`)) },
  list() { list().forEach(log) },
  format() { log(FORMAT) },
}
if (!commands[cmd] || (["new", "import", "audio", "status", "build", "add-units"].includes(cmd) && !arg)) {
  console.error('npm run studio\nnpm run book -- new "<prompt>" | import <book.json> | audio <id> | status <id> | build <id> [--final] [--no-pdf] | add-units <id> <units.json> | library [title] [--final] | list | format'); process.exit(1)
}
try { await commands[cmd]() } catch (e) { console.error(e.message); process.exit(1) }
