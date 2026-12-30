const RTL = new Set(["ar", "he", "fa", "ur", "ps", "ku-arab", "sd", "ug", "yi"])
export const dirOf = (lang) => (RTL.has(lang.toLowerCase()) || RTL.has(lang.toLowerCase().split("-")[0]) ? "rtl" : "ltr")
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])

/** Black or white, whichever reads better on a colour. */
export function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#111" : "#fff"
}

const W = "[\\p{L}\\p{M}\\p{N}_]"
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Split text into plain and vocabulary parts. Case-folds with the book's own
 *  locale (Turkish İ/i, I/ı) and uses Unicode letter boundaries, not \b. */
export function splitTerms(text, terms, lang) {
  // Fold per character so indexes in the folded text match the original.
  const chars = [...text]
  const fold = (s) => [...s].map((c) => { const l = c.toLocaleLowerCase(lang); return [...l].length === 1 ? l : c }).join("")
  const map = new Map()
  for (const t of terms) for (const f of [t.word, ...t.forms]) if (!map.has(fold(f))) map.set(fold(f), { word: t.word, say: f })
  if (!map.size) return [{ text }]
  const alts = [...map.keys()].sort((a, b) => b.length - a.length).map(reEsc).join("|")
  const re = new RegExp(`(?<!${W})(?:${alts})(?!${W})`, "gu")
  const folded = fold(text)
  const cp = (i) => [...folded.slice(0, i)].length // UTF-16 index -> code point index
  const out = []
  let last = 0
  for (const m of folded.matchAll(re)) {
    const a = cp(m.index), z = a + [...m[0]].length
    if (a > last) out.push({ text: chars.slice(last, a).join("") })
    out.push({ text: chars.slice(a, z).join(""), ...map.get(m[0]) })
    last = z
  }
  if (last < chars.length) out.push({ text: chars.slice(last).join("") })
  return out
}
