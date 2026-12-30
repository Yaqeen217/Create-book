// Edits one unit as a form. The person never sees JSON unless they ask for it.
const TYPES = { text: "نص", vocab: "مفردات مصوّرة", dialogue: "حوار", heading: "عنوان فرعي", list: "قائمة", table: "جدول", image: "صورة", callout: "ملاحظة", quiz: "سؤال" }
const blank = () => ({ text: "" })
const NEW = {
  text: () => ({ lines: [blank()] }), vocab: () => ({ items: [{ word: "", forms: [] }] }), dialogue: () => ({ turns: [{ speaker: "", text: "" }, { speaker: "", text: "" }] }),
  heading: () => ({ line: blank() }), list: () => ({ ordered: false, items: [blank()] }), table: () => ({ headers: ["", ""], rows: [["", ""]] }),
  image: () => ({ image: { prompt: "", alt: "" } }), callout: () => ({ tone: "info", lines: [blank()] }), quiz: () => ({ question: blank(), options: ["", ""], answer: 0 }),
}
let leaveEditor = () => true

function editUnit({ book, unit, save, close, say, format }) {
  const form = document.getElementById("editor"), two = !!book.translationLanguage
  let d = structuredClone(unit), start = JSON.stringify(d), serial = 0
  const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter(Boolean)); return e }
  const act = (text, cls, fn, label) => { const b = h("button", { type: "button", textContent: text, className: cls, onclick: fn }); if (label) { b.ariaLabel = label; b.title = label } return b }
  const redraw = (fn) => () => { fn(); draw() }

  /** A labelled input bound to one key. An emptied optional key is removed. */
  function field(label, o, k, { need = false, area = false, hint = "", dir = "auto" } = {}) {
    const input = h(area ? "textarea" : "input", { id: `f${++serial}`, value: o[k] ?? "", required: need, placeholder: hint, dir, ...(area ? { rows: 2 } : { type: "text" }) })
    input.oninput = () => { if (input.value.trim() || need) o[k] = input.value; else delete o[k] }
    return h("label", { className: "f" + (area ? " wide" : ""), htmlFor: input.id }, h("span", { textContent: label }), input)
  }
  function line(o, label = "النص", opt = {}) {
    const kids = [field(label, o, "text", { need: true, area: true, ...opt })]
    if (two) {
      kids.push(field("الترجمة", o, "translation", { area: true }))
      const s = h("select", { id: `f${++serial}` }, new Option(`لغة الكتاب (${book.language})`, ""), new Option(`لغة الشرح (${book.translationLanguage})`, book.translationLanguage))
      if (o.lang && ![...s.options].some((x) => x.value === o.lang)) s.add(new Option(o.lang, o.lang))
      s.value = o.lang ?? ""; s.onchange = () => { if (s.value) o.lang = s.value; else delete o.lang }
      kids.push(h("label", { className: "f", htmlFor: s.id }, h("span", { textContent: "لغة النص" }), s))
    }
    return kids
  }
  /** Any list: each entry can move, go away, or get a new one after it. */
  function rows(list, make, add, name, min = 1) {
    return h("div", { className: "rows" }, list.map((o, i) => h("div", { className: "line" }, h("div", { className: "fields" }, make(o, i)), h("span", { className: "acts" },
      i > 0 && act("↑", "plain icon", redraw(() => list.splice(i - 1, 0, ...list.splice(i, 1))), `انقل ${name} لأعلى`),
      i < list.length - 1 && act("↓", "plain icon", redraw(() => list.splice(i + 1, 0, ...list.splice(i, 1))), `انقل ${name} لأسفل`),
      list.length > min && act("✕", "no icon", redraw(() => list.splice(i, 1)), `احذف ${name}`)))),
    act(`+ ${name}`, "plain", redraw(() => list.push(add()))))
  }
  const BODY = {
    heading: (b) => line(b.line, "العنوان", { area: false }),
    text: (b) => rows(b.lines, (l) => line(l), blank, "سطر"),
    list: (b) => [check("قائمة مرقّمة", b, "ordered"), rows(b.items, (l) => line(l), blank, "بند")],
    callout: (b) => [pick("النوع", b, "tone", { info: "معلومة", tip: "نصيحة", warning: "تنبيه" }), rows(b.lines, (l) => line(l), blank, "سطر")],
    dialogue: (b) => rows(b.turns, (l) => [field("المتحدث", l, "speaker", { need: true }), ...line(l)], () => ({ speaker: "", text: "" }), "جملة"),
    vocab: (b) => rows(b.items, (w) => {
      w.example ??= { text: "" }
      const forms = { v: (w.forms ?? []).join("، ") }, f = field("صيغ أخرى للكلمة", forms, "v", { hint: "افصل بينها بفاصلة" })
      f.querySelector("input").addEventListener("input", () => { w.forms = (forms.v ?? "").split(/[,،]/).map((x) => x.trim()).filter(Boolean) })
      return [field("الكلمة", w, "word", { need: true }), two && field("الترجمة", w, "translation"), field("الرسمة (إيموجي)", w, "emoji", { hint: "🍎" }), f, field("جملة مثال", w.example, "text"), two && field("ترجمة المثال", w.example, "translation"), w.image && field("وصف الصورة المطلوبة", w.image, "prompt", { need: true }), w.image && field("اسم الصورة", w.image, "alt", { need: true }),
        w.image ? act("ألغِ الصورة واستخدم الإيموجي", "plain", redraw(() => delete w.image)) : act("استخدم صورة من عندي", "plain", redraw(() => { w.image = { prompt: w.word || " ", alt: w.word || " " } }))]
    }, () => ({ word: "", forms: [] }), "كلمة"),
    image: (b) => { b.caption ??= { text: "" }; return [field("اسم الصورة (يُقرأ لمن لا يراها)", b.image, "alt", { need: true }), field("وصف الصورة المطلوبة", b.image, "prompt", { need: true }), field("تعليق تحت الصورة", b.caption, "text"), two && field("ترجمة التعليق", b.caption, "translation"), h("p", { className: "quiet", textContent: "بعد الحفظ ارفع ملف الصورة من قائمة المراجعة." })] },
    quiz: (b) => {
      const group = `q${++serial}`, right = b.options.map((_, i) => i === b.answer)
      const o = b.options.map((v, i) => ({ v, right: right[i] })), sync = () => { b.options = o.map((x) => x.v ?? ""); b.answer = Math.max(0, o.findIndex((x) => x.right)) }
      return [...line(b.question, "السؤال"), h("div", { className: "rows" }, o.map((x, i) => {
        const f = field(`خيار ${i + 1}`, x, "v", { need: true }); f.querySelector("input").addEventListener("input", sync)
        const r = h("input", { type: "radio", name: group, checked: x.right, onchange: () => { o.forEach((y) => { y.right = y === x }); sync() } })
        return h("div", { className: "line" }, h("div", { className: "fields" }, f, h("label", { className: "inline" }, r, " الإجابة الصحيحة")), o.length > 2 && act("✕", "no icon", redraw(() => { o.splice(i, 1); sync() }), "احذف الخيار"))
      }), act("+ خيار", "plain", redraw(() => b.options.push("")))), field("شرح يظهر بعد الإجابة", b, "explanation", { area: true })]
    },
    table: (b) => {
      const cell = (o, k, label, need) => { const i = h("input", { type: "text", value: o[k], dir: "auto", ariaLabel: label, required: need }); i.oninput = () => { o[k] = i.value }; return i }
      return [h("div", { className: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, b.headers.map((_, c) => h("th", {}, cell(b.headers, c, `عنوان العمود ${c + 1}`, true), b.headers.length > 1 && act("احذف العمود", "no small", redraw(() => { b.headers.splice(c, 1); b.rows.forEach((r) => r.splice(c, 1)) })))), h("th"))),
        h("tbody", {}, b.rows.map((r, i) => h("tr", {}, r.map((_, c) => h("td", {}, cell(r, c, `الصف ${i + 1}، العمود ${c + 1}`))), h("td", {}, b.rows.length > 1 && act("✕", "no icon", redraw(() => b.rows.splice(i, 1)), "احذف الصف"))))))),
      act("+ صف", "plain", redraw(() => b.rows.push(b.headers.map(() => "")))), act("+ عمود", "plain", redraw(() => { b.headers.push(""); b.rows.forEach((r) => r.push("")) }))]
    },
  }
  function check(label, o, k) { return h("label", { className: "inline" }, h("input", { type: "checkbox", checked: o[k], onchange: (e) => { o[k] = e.target.checked } }), ` ${label}`) }
  function pick(label, o, k, opts) { const s = h("select", { onchange: () => { o[k] = s.value } }, Object.entries(opts).map(([v, t]) => new Option(t, v))); s.value = o[k]; return h("label", { className: "f" }, h("span", { textContent: label }), s) }
  /** "Add a section here", offered before every section and at the end. */
  function adder(i) {
    const s = h("select", { ariaLabel: "أضف قسماً هنا" }, new Option("+ أضف قسماً هنا", ""), Object.entries(TYPES).map(([v, t]) => new Option(t, v)))
    s.onchange = () => { d.blocks.splice(i, 0, { type: s.value, ...NEW[s.value]() }); draw(); const at = form.querySelectorAll(".block")[i]; at.scrollIntoView({ block: "center" }); at.querySelector("input,textarea")?.focus() }
    return h("div", { className: "adder" }, s)
  }
  /** Drops what the form left empty, so optional parts stay optional. */
  function clean() {
    const u = structuredClone(d)
    for (const b of u.blocks) { if (b.type === "vocab") b.items.forEach((w) => { if (!w.example?.text?.trim()) delete w.example }); if (b.type === "image" && !b.caption?.text?.trim()) delete b.caption }
    return u
  }
  const dirty = () => JSON.stringify(clean()) !== start
  leaveEditor = () => { if (!form.hidden && dirty() && !confirm("لديك تعديلات غير محفوظة. هل تريد تركها؟")) return false; form.hidden = true; form.replaceChildren(); leaveEditor = () => true; close(); return true }

  function draw() {
    const y = scrollY
    form.replaceChildren(
      h("div", { className: "row head" }, h("button", { type: "submit", textContent: "احفظ الوحدة" }), act("رجوع", "plain", () => leaveEditor())),
      h("section", { className: "block" }, h("h2", { textContent: "عنوان الوحدة" }), h("div", { className: "fields" }, field("العنوان", d.title, "text", { need: true }), two && field("ترجمة العنوان", d.title, "translation"))),
      ...d.blocks.flatMap((b, i) => [adder(i), h("section", { className: "block" }, h("div", { className: "row bar" }, h("h2", { textContent: `${i + 1}. ${TYPES[b.type]}` }), h("span", { className: "acts" },
        i > 0 && act("↑", "plain icon", redraw(() => d.blocks.splice(i - 1, 0, ...d.blocks.splice(i, 1))), "انقل القسم لأعلى"), i < d.blocks.length - 1 && act("↓", "plain icon", redraw(() => d.blocks.splice(i + 1, 0, ...d.blocks.splice(i, 1))), "انقل القسم لأسفل"),
        act("كرّر", "plain", redraw(() => d.blocks.splice(i + 1, 0, structuredClone(b)))), act("احذف القسم", "no", redraw(() => d.blocks.splice(i, 1))))), h("div", { className: "body" }, BODY[b.type](b)))]),
      adder(d.blocks.length), ai())
    scrollTo(0, y)
  }
  function ai() {
    const ask = h("textarea", { rows: 2, id: "aiAsk", placeholder: "مثال: زد 5 كلمات عن الأقارب وسؤالين" }), json = h("textarea", { rows: 4, dir: "ltr", id: "aiJson" })
    return h("details", {}, h("summary", { textContent: "زد المحتوى بمساعدة Claude" }), h("label", { htmlFor: "aiAsk", textContent: "ما الذي تريد إضافته أو تغييره؟" }), ask,
      act("انسخ الطلب لـ Claude", "plain", async () => { try { await navigator.clipboard.writeText(`عدّل هذه الوحدة حسب الطلب، وأعطني الوحدة كاملة (Unit واحدة بصيغة JSON) بنفس المعرّف، ودون تغيير ما لم أطلبه.\n\nالطلب:\n${ask.value}\n\nالوحدة:\n${JSON.stringify(clean())}\n\nلغة الكتاب: ${book.language}. لغة الترجمة: ${book.translationLanguage ?? "لا يوجد"}.\n\n${format}`); say("تم النسخ. الصقه في محادثة Claude.") } catch (e) { say(e.message) } }),
      h("label", { htmlFor: "aiJson", textContent: "الصق الوحدة المعدّلة لتظهر في المحرّر قبل الحفظ" }), json,
      act("اعرضها في المحرّر", "", () => { try { const x = JSON.parse(json.value.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")); if (!x.title || !Array.isArray(x.blocks) || x.blocks.some((b) => !TYPES[b.type])) throw new Error("هذا ليس محتوى وحدة صحيحاً"); const keep = d; d = { ...x, id: d.id }; try { draw() } catch { d = keep; draw(); throw new Error("بعض الأقسام ناقصة في النص الملصوق") } say("راجع التعديلات ثم احفظ") } catch (e) { say(e.message) } }))
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (!d.blocks.length) return say("أضف قسماً واحداً على الأقل قبل الحفظ")
    const b = form.querySelector("[type=submit]"); b.disabled = true; say("جارٍ الحفظ", 0)
    try { const value = clean(); await save(value); d = value; start = JSON.stringify(value); leaveEditor() } catch (x) { say(x.message, 12000); b.disabled = false }
  }
  form.hidden = false; draw(); start = JSON.stringify(clean()); scrollTo(0, 0)
}
addEventListener("beforeunload", (e) => { if (!document.getElementById("editor").hidden) e.preventDefault() })
