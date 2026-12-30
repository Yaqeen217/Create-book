import path from "node:path"
import { esc, dirOf, splitTerms, inkOn } from "./text.mjs"
import { audioKey, imageKey, isSpoken, findFile } from "./assets.mjs"
import { emojiFile } from "./providers.mjs"

export const UI = {
  ar: { contents: "المحتويات", next: "التالي", prev: "السابق", listen: "استمع للوحدة", stop: "إيقاف", voice: "الصوت", home: "الغلاف", start: "افتح الكتاب", last: "آخر وحدة فتحتها", units: (n) => (n === 1 ? "وحدة واحدة" : n === 2 ? "وحدتان" : n <= 10 ? `${n} وحدات` : `${n} وحدة`), library: "المكتبة", draft: "مسودة: لم تُعتمد كل العناصر بعد", noVoice: "لا يوجد على هذا الجهاز صوت لهذه اللغة", hint: "اضغط على أي كلمة ملوّنة أو جملة لسماعها", say: "استمع", scan: "امسح الرمز لسماع الوحدة", art: "الرسومات من Twemoji برخصة CC BY 4.0", right: "صحيح", wrong: "حاول مرة أخرى", answers: "الإجابة", missing: "صورة ناقصة" },
  en: { contents: "Contents", next: "Next", prev: "Previous", listen: "Listen to the unit", stop: "Stop", voice: "Voice", home: "Cover", start: "Open the book", last: "Last opened", units: (n) => `${n} unit${n === 1 ? "" : "s"}`, library: "Library", draft: "Draft: not every item is approved yet", noVoice: "This device has no voice for this language", hint: "Tap any coloured word or sentence to hear it", say: "Listen", scan: "Scan to hear this unit", art: "Drawings from Twemoji, CC BY 4.0", right: "Correct", wrong: "Try again", answers: "Answer", missing: "Picture missing" },
}

export function renderer(book, dir, { print = false } = {}) {
  const t = UI[book.uiLanguage]
  const used = { emoji: new Set(), files: new Set() }
  const attrs = (lang) => `lang="${esc(lang)}" dir="${dirOf(lang)}"`

  /** The clip is found by text and voice, so the page needs no ids. */
  const clip = (line) => {
    if (print || !isSpoken(book, line)) return ""
    const lang = line.lang ?? book.language, files = {}
    if (book.audio.mode === "files") for (const v of book.audio.voices) {
      const f = findFile(dir, "audio", audioKey(lang, v, line.text))
      if (f) { used.files.add(f); files[v.id] = `assets/audio/${path.basename(f)}` }
    }
    return ` data-say="${esc(line.text)}" data-lang="${esc(lang)}" data-clips="${esc(JSON.stringify(files))}"`
  }
  const picture = (pic, cls) => {
    const f = findFile(dir, "image", imageKey(book, pic))
    if (!f) return `<div class="${cls} missing">${esc(t.missing)}: ${esc(pic.alt)}</div>`
    used.files.add(f)
    return `<img class="${cls}" src="assets/image/${path.basename(f)}" alt="${esc(pic.alt)}">`
  }
  const itemPicture = (i) => {
    if (i.image) return picture(i.image, "pic")
    const f = i.emoji && emojiFile(i.emoji)
    if (f) { used.emoji.add(f); return `<img class="pic" src="assets/emoji/${path.basename(f)}" alt="">` }
    return i.emoji ? `<div class="pic glyph" aria-hidden="true">${esc(i.emoji)}</div>` : ""
  }

  function unit(u, index) {
    const terms = u.blocks.filter((b) => b.type === "vocab").flatMap((b) => b.items)
    const inner = (line) => {
      const lang = line.lang ?? book.language
      if (print || lang !== book.language || !isSpoken(book, line)) return esc(line.text)
      return splitTerms(line.text, terms, lang).map((p) => (p.word ? `<button type="button" class="term"${clip({ text: p.say })}>${esc(p.text)}</button>` : esc(p.text))).join("")
    }
    const sayBtn = (line) => { const c = clip(line); return c ? `<button type="button" class="say" data-seq${c} aria-label="${esc(t.say)}: ${esc(line.text)}"></button>` : "" }
    const tr = (line) => (line.translation ? `<span class="tr" ${attrs(book.translationLanguage ?? book.uiLanguage)}>${esc(line.translation)}</span>` : "")
    const ln = (line) => `<span class="src" ${attrs(line.lang ?? book.language)}>${sayBtn(line)}${inner(line)}</span>${tr(line)}`
    const block = {
      heading: (b) => `<h3>${ln(b.line)}</h3>`,
      text: (b) => `<div class="text">${b.lines.map((l) => `<p>${ln(l)}</p>`).join("")}</div>`,
      vocab: (b) => `<div class="vocab">${b.items.map((i) => {
        const c = clip({ text: i.word }), tag = c ? "button" : "div"
        return `<div class="card">${`<${tag}${c ? ' type="button" data-seq' : ""} class="word"${c}>${itemPicture(i)}<b ${attrs(book.language)}>${esc(i.word)}</b>`}</${tag}>${i.translation ? `<span class="tr" ${attrs(book.translationLanguage ?? book.uiLanguage)}>${esc(i.translation)}</span>` : ""}${i.example ? `<div class="ex">${ln(i.example)}</div>` : ""}</div>`
      }).join("")}</div>`,
      dialogue: (b) => { const who = [...new Set(b.turns.map((x) => x.speaker))]; return `<div class="dialogue">${b.turns.map((x) => `<div class="turn s${who.indexOf(x.speaker) % 2}" ><strong>${esc(x.speaker)}</strong><p>${ln(x)}</p></div>`).join("")}</div>` },
      image: (b) => `<figure>${picture(b.image, "big")}${b.caption ? `<figcaption>${ln(b.caption)}</figcaption>` : ""}</figure>`,
      list: (b) => { const g = b.ordered ? "ol" : "ul"; return `<${g} ${attrs(book.language)}>${b.items.map((l) => `<li>${ln(l)}</li>`).join("")}</${g}>` },
      table: (b) => `<div class="scroll"><table ${attrs(book.language)}><thead><tr>${b.headers.map((h) => `<th dir="auto">${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td dir="auto">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`,
      callout: (b) => `<aside class="callout ${b.tone}">${b.lines.map((l) => `<p>${ln(l)}</p>`).join("")}</aside>`,
      quiz: (b) => print
        ? `<div class="quiz"><p>${ln(b.question)}</p><ol ${attrs(book.language)}>${b.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ol><p class="key">${esc(t.answers)}: ${b.answer + 1}</p></div>`
        : `<div class="quiz" data-answer="${b.answer}"><p>${ln(b.question)}</p><div class="opts" ${attrs(book.language)}>${b.options.map((o) => `<button type="button" class="opt">${esc(o)}</button>`).join("")}</div><p class="verdict" role="status" data-right="${esc(t.right)}" data-wrong="${esc(t.wrong)}"></p>${b.explanation ? `<p class="why" hidden dir="auto">${esc(b.explanation)}</p>` : ""}</div>`,
    }
    return `<article id="${u.id}"><p class="eyebrow">${esc(book.unitLabel)} ${index + 1}</p><h2>${ln(u.title)}</h2>${u.blocks.map((b) => block[b.type](b)).join("\n")}</article>`
  }

  const trAttrs = attrs(book.translationLanguage ?? book.uiLanguage)
  const drawing = (emoji, cls) => {
    const f = emoji && emojiFile(emoji)
    if (!f) return ""
    used.emoji.add(f)
    return `<img class="${cls}" src="assets/emoji/${path.basename(f)}" alt="">`
  }
  /** The first picture inside a unit stands for it in the contents. */
  const thumb = (u) => {
    for (const b of u.blocks) {
      if (b.type === "image") return findFile(dir, "image", imageKey(book, b.image)) ? picture(b.image, "thumb") : ""
      if (b.type === "vocab") for (const i of b.items) { const d = drawing(i.emoji, "thumb"); if (d) return d }
    }
    return ""
  }
  const cover = () => `<header class="cover">${book.cover.image ? picture(book.cover.image, "art") : drawing(book.cover.emoji, "art")}<h1 ${attrs(book.title.lang ?? book.language)}>${esc(book.title.text)}</h1>${book.title.translation ? `<p class="tr" ${trAttrs}>${esc(book.title.translation)}</p>` : ""}${book.subtitle ? `<p class="sub" ${attrs(book.subtitle.lang ?? book.language)}>${esc(book.subtitle.text)}</p>` : ""}<p class="by">${book.author ? `${esc(book.author)} · ` : ""}${esc(t.units(book.units.length))}</p>${print ? "" : `<a class="open" href="contents.html">${esc(t.start)}</a>`}</header>`
  /** Built from the units themselves, so it is never out of step with the book. */
  const toc = (pages = {}) => `<nav class="toc" id="contents" data-last="${esc(t.last)}" aria-labelledby="toc-title"><h2 id="toc-title">${esc(t.contents)}</h2><ol>${book.units.map((u, i) => `<li><a id="to-${u.id}" href="${print ? `#${u.id}` : `${u.id}.html`}"><span class="num">${i + 1}</span><span class="name"><b ${attrs(u.title.lang ?? book.language)}>${esc(u.title.text)}</b>${u.title.translation ? `<small ${trAttrs}>${esc(u.title.translation)}</small>` : ""}</span>${print ? `<span class="dots"></span><span class="pg">${pages[u.id] ?? ""}</span>` : thumb(u)}</a></li>`).join("")}</ol></nav>`

  function page({ title, body, draft, nav = "", audio = false, kind = "", unitId }) {
    const ads = book.site.adsenseClient && !draft && !print
      ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${book.site.adsenseClient}" crossorigin="anonymous"></script>` : ""
    const bar = print || kind === "front" ? "" : `<div class="bar"><span class="where"><a href="index.html">${esc(book.title.text)}</a>${kind === "contents" ? "" : `<a class="toclink" href="contents.html${unitId ? `#to-${unitId}` : ""}">${esc(t.contents)}</a>`}</span>${audio && book.audio.mode !== "none" ? `<span class="tools"><label>${esc(t.voice)} <select id="voice"></select></label><button type="button" id="all" data-stop="${esc(t.stop)}">${esc(t.listen)}</button></span>` : ""}</div>`
    return `<!DOCTYPE html>
<html lang="${book.uiLanguage}" dir="${dirOf(book.uiLanguage)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${draft ? '<meta name="robots" content="noindex">' : ""}<link rel="icon" href="data:,"><link rel="stylesheet" href="reader.css"><style>:root{--accent:${book.theme.accent};--on-accent:${inkOn(book.theme.accent)}}</style>${ads}</head>
<body class="${print ? "print" : "web"} ${kind}"${unitId ? ` data-unit="${unitId}"` : ""} data-voices="${esc(JSON.stringify(book.audio.voices.map(({ id, label }) => ({ id, label }))))}" data-book="${book.id}" data-lang="${esc(book.language)}" data-novoice="${esc(t.noVoice)}">${bar}${draft ? `<p class="draft">${esc(t.draft)}</p>` : ""}<main>${audio && book.audio.mode !== "none" && !print ? `<p class="hint">${esc(t.hint)}</p>` : ""}${body}</main><p id="note" role="status"></p>${nav}<footer>${used.emoji.size ? esc(t.art) : ""}</footer>${print ? "" : '<script src="reader.js"></script>'}</body></html>`
  }
  return { unit, cover, toc, page, used, t }
}
