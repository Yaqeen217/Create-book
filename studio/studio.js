const $ = (i) => document.getElementById(i), KIND = { unit: "وحدة", image: "صورة", audio: "صوت" }, ST = { missing: "ناقص", pending: "بانتظار المراجعة", approved: "معتمد", rejected: "مرفوض" }
let info, id, items = [], book, filter = "todo", timer
const say = (t, ms = 5000) => { $("msg").textContent = t; clearTimeout(timer); if (ms) timer = setTimeout(() => { $("msg").textContent = "" }, ms) }
async function api(path, method = "GET", body) {
  const raw = body instanceof Blob
  const r = await fetch("/api/" + path, { method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) })
  const d = await r.json(); if (!r.ok) throw new Error(d.error); return d
}
const busy = (b, label, fn) => async () => { b.disabled = true; if (label) say(label, 0); try { await fn() } catch (e) { say(e.message, 12000) } finally { b.disabled = false } }
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const btn = (text, cls, fn) => { const b = el("button", { textContent: text, className: cls }); b.onclick = busy(b, "", fn); return b }

async function start(pick) {
  info = await api("info")
  $("books").replaceChildren(...info.books.map((b) => new Option(b.title, b.id)))
  $("unitWrite").disabled = !info.capabilities.text
  $("generate").disabled = !info.capabilities.text
  $("modelNote").textContent = info.capabilities.text ? "" : "لا يوجد نموذج محلي مفعّل. انسخ الطلب لـ Claude، ثم الصق الملف الذي يعطيك إياه في الأسفل."
  $("create").open = !info.books.length
  id = pick ?? info.books[0]?.id; if (id) { $("books").value = id; await refresh() }
}
async function refresh() {
  ({ book, items } = await api("books/" + id)); $("work").hidden = false
  $("speak").hidden = !items.some((i) => i.kind === "audio")
  $("open").href = `/preview/${id}/index.html`; $("pdf").href = `/preview/${id}/${id}.pdf`
  draw()
}
function draw() {
  $("count").textContent = `معتمد ${items.filter((i) => i.status === "approved").length} من ${items.length}`
  const show = items.filter((i) => filter === "all" || (filter === "todo" ? i.status !== "approved" : i.kind === filter))
  $("items").replaceChildren(...(show.length ? show.map(row) : [el("p", { textContent: "لا يوجد شيء هنا." })]))
}
function row(i) {
  const src = `/api/books/${id}/file/${i.key}?v=${i.version}`, view = el("div"), acts = el("div", { className: "acts" })
  if (i.kind === "image" && i.version) view.append(el("img", { src, alt: i.label }))
  else if (i.kind === "unit") view.append(el("a", { href: `/preview/${id}/${i.unit}.html`, target: "_blank", textContent: "اعرض" }))
  else view.textContent = KIND[i.kind]
  const voice = i.voice && book.audio.voices.find((v) => v.id === i.voice)?.label
  const mid = el("div", {}, el("p", { textContent: i.kind === "unit" ? `${book.units.findIndex((u) => u.id === i.unit) + 1}. ${i.label}` : i.label, dir: "auto" }), el("p", { className: "st " + i.status, textContent: `${KIND[i.kind]}${voice ? " · " + voice : ""} · ${ST[i.status]}` }))
  if (i.prompt && i.status !== "approved") mid.append(el("p", { className: "st", textContent: i.prompt, dir: "auto" }))
  if (i.kind === "audio" && i.version) mid.append(el("audio", { controls: true, preload: "none", src }))
  const decide = (decision) => async () => { await api(`books/${id}/review`, "POST", { key: i.key, decision, version: i.version }); await refresh() }
  if (i.version && i.status !== "approved") acts.append(btn("اعتماد", "", decide("approved")))
  if (i.version && i.status !== "rejected") acts.append(btn("رفض", "no", decide("rejected")))
  if (i.kind === "unit") {
    const n = book.units.findIndex((u) => u.id === i.unit), change = (body) => async () => { await api(`books/${id}/units`, "POST", { unit: i.unit, ...body }); await refresh() }
    if (n > 0) acts.append(btn("قدّم", "plain", change({ op: "move", by: -1 })))
    if (n < book.units.length - 1) acts.append(btn("أخّر", "plain", change({ op: "move", by: 1 })))
    if (book.units.length > 1) acts.append(btn("احذف", "no", async () => { if (confirm(`حذف الوحدة «${i.label}» من الكتاب؟ تبقى نسخة منها في مجلد history.`)) await change({ op: "remove" })() }))
    if (info.capabilities.text) acts.append(btn("عدّل بطلب", "plain", async () => { const instruction = prompt("ما التعديل المطلوب على هذه الوحدة؟"); if (!instruction) return; say("جارٍ التعديل", 0); await api(`books/${id}/rewrite`, "POST", { unit: i.unit, instruction }); say("تم التعديل. ابنِ مسودة لمشاهدته."); await refresh() }))
  } else {
    const input = el("input", { type: "file", accept: i.kind === "image" ? "image/png,image/jpeg,image/webp,image/svg+xml" : "audio/*", hidden: true })
    input.onchange = async () => { if (!input.files[0]) return; try { await api(`books/${id}/file/${i.key}`, "PUT", input.files[0]); await refresh() } catch (e) { say(e.message) } }
    acts.append(input, btn(i.version ? "استبدل الملف" : "ارفع ملفاً", "plain", async () => input.click()))
    if (i.kind === "audio") acts.append(recorder(i))
    if (i.kind === "audio" && info.capabilities.audio) acts.append(btn("ولّد الصوت", "plain", async () => { const r = await api(`books/${id}/audio`, "POST", { keys: [i.key] }); if (r.failed[0]) throw new Error(r.failed[0].error); await refresh() }))
  }
  return el("div", { className: "item" }, view, mid, acts)
}
function recorder(i) {
  let rec
  const b = btn("سجّل بصوتك", "plain", async () => {
    if (rec) return rec.stop()
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), bits = []
    rec = new MediaRecorder(stream)
    rec.ondataavailable = (e) => bits.push(e.data)
    rec.onstop = async () => { stream.getTracks().forEach((t) => t.stop()); rec = null; try { await api(`books/${id}/file/${i.key}`, "PUT", new Blob(bits)); await refresh() } catch (e) { say(e.message) } }
    rec.start(); b.textContent = "أوقف التسجيل"
  })
  return b
}
$("books").onchange = () => { id = $("books").value; refresh().catch((e) => say(e.message)) }
document.querySelectorAll(".tab").forEach((t) => { t.onclick = () => { filter = t.dataset.f; document.querySelectorAll(".tab").forEach((x) => x.setAttribute("aria-pressed", x === t)); draw() } })
$("generate").onclick = busy($("generate"), "يكتب النموذج الكتاب وحدة وحدة، وقد يطول ذلك على جهازك", async () => { const r = await api("generate", "POST", { prompt: $("prompt").value }); say("الكتاب جاهز للمراجعة"); await start(r.id) })
$("copy").onclick = busy($("copy"), "", async () => { await navigator.clipboard.writeText(`اكتب لي كتاباً أصلياً حسب الوصف التالي، وأعطني الناتج ملف book.json واحداً بالصيغة المذكورة أدناه.\n\nالوصف:\n${$("prompt").value}\n\n${info.format}`); say("تم النسخ. الصقه في محادثة Claude.") })
$("import").onclick = busy($("import"), "", async () => { const r = await api("import", "POST", JSON.parse($("json").value.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""))); $("json").value = ""; say("أُضيف الكتاب"); await start(r.id) })
$("speak").onclick = busy($("speak"), "جارٍ توليد الأصوات", async () => { const r = await api(`books/${id}/audio`, "POST", {}); await refresh(); say(r.failed.length ? `نجح ${r.done} وفشل ${r.failed.length}: ${r.failed[0].error}` : `تم توليد ${r.done}`, 12000) })
$("draft").onclick = busy($("draft"), "جارٍ بناء المسودة", async () => { const r = await api(`books/${id}/build`, "POST", {}); say(`المسودة جاهزة. بقي ${r.open} عنصر للاعتماد.`) })
$("final").onclick = busy($("final"), "جارٍ بناء النسخة النهائية", async () => { await api(`books/${id}/build`, "POST", { final: true }); say("النسخة النهائية جاهزة في مجلد dist") })
const parse = (s) => JSON.parse(s.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""))
const units = async (body, done) => { await api(`books/${id}/units`, "POST", body); await refresh(); say(done) }
$("unitAdd").onclick = busy($("unitAdd"), "", async () => { const x = parse($("unitJson").value); await units({ op: "add", units: x.units ?? x }, "أُضيفت، والفهرس محدّث"); $("unitJson").value = "" })
$("unitWrite").onclick = busy($("unitWrite"), "يكتب النموذج الوحدة", () => units({ op: "write", instruction: $("unitPrompt").value }, "أُضيفت الوحدة، والفهرس محدّث"))
$("unitCopy").onclick = busy($("unitCopy"), "", async () => { const { units: u, ...rest } = book; await navigator.clipboard.writeText(`اكتب وحدة جديدة أصلية (Unit واحدة بصيغة JSON) لهذا الكتاب، تكمل الوحدات الموجودة ولا تكررها، وبمعرّف غير مستخدم.\n\nالوصف:\n${$("unitPrompt").value}\n\nالكتاب:\n${JSON.stringify(rest)}\n\nالوحدات الموجودة:\n${u.map((x) => `${x.id}: ${x.title.text}`).join("\n")}\n\n${info.format}`); say("تم النسخ. الصقه في محادثة Claude.") })
$("library").onclick = busy($("library"), "جارٍ بناء المكتبة", async () => { const final = confirm("نسخة نهائية؟ تدخلها الكتب المعتمدة بالكامل فقط.\nاختر «إلغاء» لبناء مسودة بكل الكتب."); const r = await api("library", "POST", { final }); $("libOpen").hidden = false; say(`المكتبة جاهزة: ${r.books}${r.skipped.length ? `\nلم تدخل لأنها غير معتمدة: ${r.skipped.map((s) => s.title).join("، ")}` : ""}`, 12000) })
start().catch((e) => say(e.message, 0))
