import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { parseBook, BLOCKS } from "../src/schema.mjs"
import { splitTerms } from "../src/text.mjs"
import { statusOf, review, saveFile, listAssets, imageKey } from "../src/assets.mjs"
import { generateBook, rewriteUnit } from "../src/generate.mjs"
import { build } from "../src/build.mjs"
import { addUnits, moveUnit, removeUnit } from "../src/units.mjs"
import { inkOn } from "../src/text.mjs"

const sample = (n) => JSON.parse(fs.readFileSync(new URL(`../samples/${n}.json`, import.meta.url)))
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "bk-"))
const T = (word, forms = []) => ({ word, forms })
const hits = (s, terms, l = "tr") => splitTerms(s, terms, l).filter((p) => p.word).map((p) => p.text)

test("Turkish words match with their own letters and casing", () => {
  assert.deepEqual(hits("Çocuk ve ışık. Işık!", [T("çocuk"), T("ışık")]), ["Çocuk", "ışık", "Işık"])
  assert.deepEqual(hits("İzmir güzel", [T("izmir")]), ["İzmir"])
  assert.deepEqual(hits("annem", [T("anne")]), [])
  assert.deepEqual(hits("annem", [T("anne", ["annem"])]), ["annem"])
  assert.equal(splitTerms("Annem", [T("anne", ["annem"])], "tr")[0].say, "annem") // speaks the form on the page
  assert.equal(splitTerms("👩 İki ev.", [T("ev")], "tr").map((p) => p.text).join(""), "👩 İki ev.")
})
test("different kinds of books pass the same schema; mistakes are named", () => {
  for (const n of ["turkce-a1", "rihlat-qatra"]) parseBook(sample(n))
  const b = sample("turkce-a1"); b.units[0].blocks.push({ type: "map" })
  assert.throws(() => parseBook(b), /units\.0\.blocks/)
  const q = sample("rihlat-qatra"); q.units[0].blocks[3].answer = 9
  assert.throws(() => parseBook(q), /not one of the options/)
})
test("every block type renders on web and in print", async () => {
  const l = { text: "word <b>" }, img = { prompt: "p", alt: "a" }
  const all = { heading: { line: l }, text: { lines: [l] }, vocab: { items: [{ word: "word", emoji: "🏠", example: l }] }, dialogue: { turns: [{ speaker: "A", text: "x" }] }, image: { image: img }, list: { items: [l] }, table: { headers: ["a"], rows: [["1"]] }, callout: { lines: [l] }, quiz: { question: l, options: ["a", "b"], answer: 0 } }
  assert.deepEqual(Object.keys(all).sort(), Object.keys(BLOCKS).sort())
  const dir = tmp(), book = parseBook({ id: "x", title: l, language: "en", uiLanguage: "en", units: [{ id: "u", title: l, blocks: Object.entries(all).map(([type, v]) => ({ type, ...v })) }] })
  await build(book, dir, { pdf: false })
  const html = fs.readFileSync(path.join(dir, "dist/u.html"), "utf8")
  assert.ok(!html.includes("word <b>")); assert.ok(html.includes("&lt;b&gt;")); assert.ok(html.includes('class="term"'))
})
test("final build waits for approval, and an edit reopens only that item", async () => {
  const dir = tmp(), data = sample("rihlat-qatra"), book = parseBook(data)
  await assert.rejects(build(book, dir, { final: true, pdf: false }), /not approved/)
  const img = listAssets(book).find((a) => a.kind === "image")
  assert.throws(() => review(book, dir, img.key, "approved"), /does not exist/)
  saveFile(dir, "image", img.key, fs.readFileSync(new URL("../samples/qatra.svg", import.meta.url)))
  for (const a of statusOf(book, dir)) review(book, dir, a.key, "approved", a.version)
  assert.equal((await build(book, dir, { final: true, pdf: false })).draft, false)
  data.units[1].title.text = "مطر"
  const open = statusOf(parseBook(data), dir).filter((a) => a.status !== "approved")
  assert.deepEqual(open.map((a) => a.unit), ["matar"])
  saveFile(dir, "image", img.key, Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))
  assert.equal(statusOf(book, dir).find((a) => a.key === img.key).status, "pending")
  assert.throws(() => saveFile(dir, "image", imageKey(book, book.units[0].blocks[0].image), Buffer.from("hello")), /not a supported/)
})
test("recorded mode asks for one clip per voice, only in the book's language", () => {
  const d = sample("turkce-a1"); d.audio = { mode: "files", voices: [{ id: "f", label: "امرأة" }, { id: "m", label: "رجل" }] }
  const audio = listAssets(parseBook(d)).filter((a) => a.kind === "audio")
  assert.equal(audio.filter((a) => a.label === "anne").length, 2)
  assert.ok(audio.every((a) => a.lang === "tr" && !/[\u0600-\u06ff]/.test(a.label)))
})
test("a prompt becomes a book, unit by unit, and a bad answer is sent back once", async () => {
  const b = sample("rihlat-qatra"), calls = []
  const llm = async (_s, user) => {
    calls.push(user)
    if (user.startsWith("Plan")) return { ...b, units: b.units.map((u) => ({ id: u.id, title: u.title, brief: "x" })) }
    const u = b.units.find((x) => user.includes(`unit with id "${x.id}"`))
    return u.id === "matar" && !user.includes("Fix these errors") ? { ...u, blocks: [] } : u
  }
  assert.deepEqual((await generateBook("دورة الماء", { llm })).units.map((u) => u.id), ["bahr", "matar"])
  assert.equal(calls.length, 4)
  const next = await rewriteUnit(parseBook(b), "bahr", "shorter", { llm: async () => ({ ...b.units[0], blocks: [b.units[0].blocks[1]] }) })
  assert.equal(next.units[0].blocks.length, 1); assert.equal(next.units[1].blocks.length, 3)
})

test("Piper records through its command, and a missing voice file is explained", async () => {
  const { synthesize } = await import("../src/providers.mjs"), dir = tmp()
  fs.writeFileSync(path.join(dir, "v.onnx"), "")
  fs.writeFileSync(path.join(dir, "piper"), '#!/bin/sh\nprintf "RIFF0000WAVE" > "$4"; cat >> "$4"\n', { mode: 0o755 })
  Object.assign(process.env, { PIPER_VOICES_DIR: dir, PIPER_COMMAND: path.join(dir, "piper") })
  assert.equal((await synthesize("çocuk", { id: "m", piper: "v" })).toString().trim(), "RIFF0000WAVEçocuk")
  await assert.rejects(synthesize("x", { id: "m", piper: "none" }), /not found/)
})

const links = (dir, f) => [...fs.readFileSync(path.join(dir, "dist", f), "utf8").matchAll(/id="to-([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]])
test("the contents page follows the units through adding, moving and removing", async () => {
  const dir = tmp(); let book = parseBook(sample("turkce-a1"))
  book = moveUnit(addUnits(book, [{ ...book.units[0], title: { text: "Renkler" } }, { ...book.units[0], id: "sayi" }]), "sayi", -3)
  await build(book, dir, { pdf: false })
  assert.deepEqual(links(dir, "contents.html"), [["sayi", "sayi.html"], ["aile", "aile.html"], ["ev", "ev.html"], ["aile-2", "aile-2.html"]])
  assert.match(fs.readFileSync(path.join(dir, "dist/ev.html"), "utf8"), /pager"><a href="aile.html".*href="aile-2.html"/)
  for (const [, f] of links(dir, "contents.html")) assert.ok(fs.existsSync(path.join(dir, "dist", f)))
  await build(removeUnit(book, "ev"), dir, { pdf: false })
  assert.equal(links(dir, "contents.html").length, 3); assert.ok(!fs.existsSync(path.join(dir, "dist/ev.html")))
  assert.throws(() => removeUnit(removeUnit(parseBook(sample("turkce-a1")), "ev"), "aile"), /at least one/)
})
test("text on the book's colour stays readable", () => { assert.equal(inkOn("#9f1239"), "#fff"); assert.equal(inkOn("#ffe066"), "#111") })
test("a unit goes in at any place, and its content can grow and shrink", async () => {
  const { placeUnit, updateUnit } = await import("../src/units.mjs"), { hash } = await import("../src/assets.mjs")
  const book = parseBook(sample("turkce-a1")), ids = (b) => b.units.map((u) => u.id).join(), extra = { ...book.units[0], id: "sayi" }
  assert.equal(ids(addUnits(book, extra, "aile")), "sayi,aile,ev")
  assert.equal(ids(placeUnit(book, "ev", "aile")), "ev,aile"); assert.equal(ids(placeUnit(book, "aile")), "ev,aile")
  assert.throws(() => addUnits(book, extra, "nope"), /no unit/)
  const aile = structuredClone(book.units[0]), base = hash(aile), dir = tmp()
  aile.blocks[0].items.push({ word: "dede", forms: [], emoji: "👴" }); aile.blocks.splice(1, 1)
  for (const a of statusOf(book, dir)) review(book, dir, a.key, "approved", a.version)
  const next = updateUnit(book, "aile", aile, base)
  assert.equal(next.units[0].blocks[0].items.at(-1).word, "dede"); assert.equal(next.units[0].blocks.length, book.units[0].blocks.length - 1)
  assert.deepEqual(statusOf(next, dir).filter((a) => a.status !== "approved").map((a) => a.unit), ["aile"])
  assert.throws(() => updateUnit(next, "aile", aile, base), /changed since/)
})
