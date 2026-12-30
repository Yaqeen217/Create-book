// The one contract every book goes through. Nothing here is subject-specific:
// a new kind of book is new data, a new kind of page is one new block type.
import { z } from "zod"

const str = z.string().trim().min(1)
export const Line = z.object({
  text: str,
  translation: str.optional(),
  lang: str.optional(), // defaults to book.language
  speak: z.boolean().optional(), // defaults to true for book.language
}).strict()

const Picture = z.object({ prompt: str, alt: str }).strict()

export const VocabItem = z.object({
  word: str,
  translation: str.optional(),
  forms: z.array(str).default([]), // inflected forms that also link to this word
  example: Line.optional(),
  emoji: str.optional(),
  image: Picture.optional(),
}).strict()

export const BLOCKS = {
  heading: z.object({ type: z.literal("heading"), line: Line }).strict(),
  text: z.object({ type: z.literal("text"), lines: z.array(Line).min(1) }).strict(),
  vocab: z.object({ type: z.literal("vocab"), items: z.array(VocabItem).min(1) }).strict(),
  dialogue: z.object({ type: z.literal("dialogue"), turns: z.array(Line.extend({ speaker: str }).strict()).min(1) }).strict(),
  image: z.object({ type: z.literal("image"), image: Picture, caption: Line.optional() }).strict(),
  list: z.object({ type: z.literal("list"), ordered: z.boolean().default(false), items: z.array(Line).min(1) }).strict(),
  table: z.object({ type: z.literal("table"), headers: z.array(str).min(1), rows: z.array(z.array(z.string())).min(1) }).strict(),
  callout: z.object({ type: z.literal("callout"), tone: z.enum(["info", "tip", "warning"]).default("info"), lines: z.array(Line).min(1) }).strict(),
  quiz: z.object({
    type: z.literal("quiz"), question: Line, options: z.array(str).min(2),
    answer: z.number().int().min(0), explanation: str.optional(),
  }).strict(),
}
export const Block = z.discriminatedUnion("type", Object.values(BLOCKS))

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "lowercase letters, digits and dashes only")
export const Unit = z.object({ id, title: Line, blocks: z.array(Block).min(1) }).strict()
export const Voice = z.object({ id, label: str, piper: str.optional() }).strict()

export const Book = z.object({
  id,
  title: Line,
  subtitle: Line.optional(),
  author: str.optional(),
  cover: z.object({ emoji: str.optional(), image: Picture.optional() }).strict().default({}),
  language: str, // BCP-47 language of the content, e.g. "tr", "ar", "en"
  translationLanguage: str.optional(),
  uiLanguage: z.enum(["ar", "en"]).default("ar"),
  unitLabel: str.default("الوحدة"),
  theme: z.object({
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0f766e"),
    imageStyle: str.default("flat educational illustration, simple plain background, consistent soft palette, no text"),
  }).strict().default({}),
  audio: z.object({
    mode: z.enum(["none", "browser", "files"]).default("browser"),
    voices: z.array(Voice).default([]),
  }).strict().default({}),
  site: z.object({
    baseUrl: z.string().url().optional(), // enables QR codes in the PDF
    adsenseClient: z.string().regex(/^ca-pub-\d+$/).optional(),
  }).strict().default({}),
  units: z.array(Unit).min(1),
}).strict().superRefine((b, ctx) => {
  const bad = (path, message) => ctx.addIssue({ code: "custom", path, message })
  const seen = new Set()
  b.units.forEach((u, i) => {
    if (seen.has(u.id)) bad(["units", i, "id"], `duplicate unit id "${u.id}"`)
    if (["index", "contents", "print"].includes(u.id)) bad(["units", i, "id"], `"${u.id}" is reserved`)
    seen.add(u.id)
    u.blocks.forEach((k, j) => {
      if (k.type === "quiz" && k.answer >= k.options.length) bad(["units", i, "blocks", j, "answer"], "answer is not one of the options")
      if (k.type === "table" && k.rows.some((r) => r.length !== k.headers.length)) bad(["units", i, "blocks", j, "rows"], "every row needs one cell per header")
    })
  })
  if (new Set(b.audio.voices.map((v) => v.id)).size !== b.audio.voices.length) bad(["audio", "voices"], "duplicate voice id")
  if (b.audio.mode === "files" && !b.audio.voices.length) bad(["audio", "voices"], 'mode "files" needs at least one voice')
})

export function parseBook(data) {
  const r = Book.safeParse(data)
  if (r.success) return r.data
  throw new Error("book.json:\n" + r.error.issues.map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n"))
}
