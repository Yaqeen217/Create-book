// Changes to a book's list of units. The contents page, unit numbers, next and
// previous links and PDF page numbers all follow this list on the next build.
import { parseBook } from "./schema.mjs"
import { hash } from "./assets.mjs"

const at = (book, id) => { const i = book.units.findIndex((u) => u.id === id); if (i < 0) throw new Error(`no unit "${id}"`); return i }

/** Where a unit goes: in front of another one, or at the end when none is named. */
const slot = (book, before) => (before ? at(book, before) : book.units.length)

/** Adds one unit or several. A taken id gets the next free number, never replaces. */
export function addUnits(book, input, before) {
  const taken = new Set(book.units.map((u) => u.id)), added = []
  for (const u of Array.isArray(input) ? input : [input]) {
    let id = u?.id
    for (let n = 2; taken.has(id); n++) id = `${String(u.id).slice(0, 58)}-${n}`
    taken.add(id); added.push({ ...u, id })
  }
  if (!added.length) throw new Error("no units to add")
  return parseBook({ ...book, units: book.units.toSpliced(slot(book, before), 0, ...added) })
}
/** Puts a unit in front of another one, or last. */
export function placeUnit(book, id, before) {
  if (id === before) return book
  const unit = book.units[at(book, id)], rest = { ...book, units: book.units.filter((u) => u !== unit) }
  return parseBook({ ...book, units: rest.units.toSpliced(slot(rest, before), 0, unit) })
}
/** Replaces a unit's content. `base` is the version the person was editing. */
export function updateUnit(book, id, value, base) {
  const i = at(book, id)
  if (base !== undefined && base !== hash(book.units[i])) throw new Error("this unit changed since you opened it: reopen it and edit again")
  return parseBook({ ...book, units: book.units.with(i, { ...value, id }) })
}
export function moveUnit(book, id, by) {
  const from = at(book, id), to = Math.max(0, Math.min(book.units.length - 1, from + Math.trunc(Number(by) || 0))), units = [...book.units]
  units.splice(to, 0, ...units.splice(from, 1))
  return parseBook({ ...book, units })
}
export function removeUnit(book, id) {
  if (book.units.length === 1) throw new Error("a book needs at least one unit")
  return parseBook({ ...book, units: book.units.toSpliced(at(book, id), 1) })
}
