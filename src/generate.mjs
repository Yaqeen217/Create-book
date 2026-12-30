// prompt -> outline -> one unit at a time. Each answer is checked against the
// schema; a bad one goes back once with the exact errors.
import { z } from "zod"
import { Book, Unit, parseBook } from "./schema.mjs"
import { completeJson } from "./providers.mjs"

export const FORMAT = `A book is JSON: { id, title:Line, subtitle?:Line, author?, cover?:{emoji?, image?:{prompt (English), alt}}, language, translationLanguage?, uiLanguage:"ar"|"en", unitLabel, theme:{accent:"#rrggbb", imageStyle}, audio:{mode:"none"|"browser"|"files", voices:[{id,label,piper?}]}, units:[Unit] }
Unit = { id:"lowercase-dashes", title:Line, blocks:[Block] }
Line = { text, translation?, lang?, speak? }
Block is one of:
{type:"heading", line:Line}
{type:"text", lines:[Line]}
{type:"vocab", items:[{word, translation?, forms?:[inflected forms used in this unit], example?:Line, emoji?, image?:{prompt (English), alt}}]}
{type:"dialogue", turns:[{speaker, text, translation?}]}
{type:"image", image:{prompt (English), alt}, caption?:Line}
{type:"list", ordered?, items:[Line]}
{type:"table", headers:[string], rows:[[string]]}
{type:"callout", tone:"info"|"tip"|"warning", lines:[Line]}
{type:"quiz", question:Line, options:[string], answer:zero-based index, explanation?}
language is the BCP-47 code of the content. Use translationLanguage and translation only when the reader needs a second language. Text in another language than the book's carries its own lang. Pick only the blocks that suit the subject: vocab is for language or terminology, not for every book. Give vocab items an emoji that shows the word: it becomes the word's picture. Add image only where no emoji fits, because the person has to supply that file. Use audio mode "browser" unless told otherwise. Give the book a cover emoji that suits its subject. No other keys.`

const RULES = `You write original books. Do not copy text, exercises or characters from existing books. State only facts you are sure of. Answer with JSON only.\n\n${FORMAT}`

async function ask(user, schema, llm) {
  let answer = await llm(RULES, user)
  let r = schema.safeParse(answer)
  if (!r.success) {
    const errors = r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n")
    answer = await llm(RULES, `${user}\n\nYour last answer:\n${JSON.stringify(answer)}\n\nFix these errors and answer with the whole JSON again:\n${errors}`)
    r = schema.safeParse(answer)
    if (!r.success) throw new Error("the model's answer does not fit the book format: " + r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "))
  }
  return r.data
}

const { units: _u, ...meta } = Book._def.schema.shape
const Outline = z.object({ ...meta, units: z.array(z.object({ id: Unit.shape.id, title: Unit.shape.title, brief: z.string().min(1) })).min(1).max(60) })

export async function generateBook(prompt, { llm = completeJson, log = () => {} } = {}) {
  const outline = await ask(`Plan the book this person asked for. Give every field of the book, but each unit is only {id, title, brief}: brief says what the unit covers and which blocks suit it.\n\nRequest:\n${prompt}`, Outline, llm)
  log(`outline: ${outline.units.length} units`)
  const units = []
  for (const u of outline.units) {
    units.push(await ask(`Write one Unit in full.\n\nThe person's request:\n${prompt}\n\nThe plan:\n${JSON.stringify(outline)}\n\nWrite the unit with id "${u.id}".`, Unit.refine((x) => x.id === u.id, { message: `id must be "${u.id}"`, path: ["id"] }), llm))
    log(`unit ${units.length}/${outline.units.length}: ${u.title.text}`)
  }
  return parseBook({ ...outline, units })
}

/** One more unit for a book that already exists. */
export async function writeUnit(book, instruction, { llm = completeJson } = {}) {
  const { units, ...rest } = book
  return ask(`Write one new Unit for this book. It comes after the units listed, so build on them and repeat nothing. Give it an id that is not taken.\n\nBook: ${JSON.stringify(rest)}\n\nUnits so far: ${JSON.stringify(units.map((u) => ({ id: u.id, title: u.title.text })))}\n\nRequest:\n${instruction}`, Unit, llm)
}

export async function rewriteUnit(book, unitId, instruction, { llm = completeJson } = {}) {
  const unit = book.units.find((u) => u.id === unitId)
  if (!unit) throw new Error(`no unit "${unitId}"`)
  const { units, ...rest } = book
  const next = await ask(`Change this unit as asked. Keep its id and everything the request does not touch.\n\nBook: ${JSON.stringify(rest)}\n\nUnit: ${JSON.stringify(unit)}\n\nRequest:\n${instruction}`, Unit.refine((x) => x.id === unitId, { message: "keep the id", path: ["id"] }), llm)
  return parseBook({ ...book, units: units.map((u) => (u.id === unitId ? next : u)) })
}
