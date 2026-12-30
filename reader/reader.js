(() => {
  const d = document, body = d.body, sel = d.getElementById("voice"), all = d.getElementById("all"), note = d.getElementById("note")
  const recorded = JSON.parse(body.dataset.voices), store = "voice:" + body.dataset.book
  const synth = window.speechSynthesis
  let run = 0, player = null
  const remember = (v) => { try { localStorage.setItem(store, v) } catch { /* private mode */ } }
  const recall = () => { try { return localStorage.getItem(store) } catch { return null } }
  const primary = (l) => l.toLowerCase().replace("_", "-").split("-")[0]
  const device = (lang) => (synth ? synth.getVoices().filter((v) => primary(v.lang) === primary(lang)) : [])
  const hasClips = [...d.querySelectorAll("[data-clips]")].some((e) => e.dataset.clips !== "{}")

  function fill() {
    if (!sel) return
    const list = hasClips ? recorded.map((v) => [v.id, v.label]) : device(body.dataset.lang).map((v) => [v.voiceURI, v.name])
    const want = recall()
    sel.replaceChildren(...list.map(([v, n]) => new Option(n, v, false, v === want)))
    sel.parentElement.hidden = list.length < 2
  }
  fill()
  synth?.addEventListener?.("voiceschanged", fill)
  sel?.addEventListener("change", () => { remember(sel.value); stop() })

  function stop() {
    run++
    player?.pause(); player = null
    synth?.cancel()
    d.querySelectorAll(".playing").forEach((e) => e.classList.remove("playing"))
    if (all?.dataset.label) { all.textContent = all.dataset.label; delete all.dataset.label }
  }
  function speak(el) {
    const clips = JSON.parse(el.dataset.clips), file = clips[sel?.value] ?? Object.values(clips)[0]
    note.textContent = ""
    if (file) return new Promise((ok, no) => { player = new Audio(file); player.onended = ok; player.onerror = () => no(new Error("audio")); player.play().catch(no) })
    const voices = device(el.dataset.lang)
    if (!voices.length) { note.textContent = body.dataset.novoice; return Promise.reject(new Error("no voice")) }
    return new Promise((ok, no) => {
      const u = new SpeechSynthesisUtterance(el.dataset.say)
      u.voice = voices.find((v) => v.voiceURI === sel?.value) ?? voices[0]
      u.lang = u.voice.lang; u.rate = 0.9; u.onend = ok; u.onerror = no
      synth.speak(u)
    })
  }
  async function play(list) {
    stop()
    const me = run
    for (const el of list) {
      if (me !== run) return
      el.classList.add("playing")
      if (list.length > 1) el.scrollIntoView({ block: "center", behavior: "smooth" })
      try { await speak(el) } catch { if (me === run) stop(); return }
      el.classList.remove("playing")
    }
    if (me === run) stop()
  }
  d.addEventListener("click", (e) => {
    const say = e.target.closest("[data-say]")
    if (say) return void play([say])
    const opt = e.target.closest(".opt")
    if (!opt) return
    const q = opt.closest(".quiz"), right = [...q.querySelectorAll(".opt")].indexOf(opt) === Number(q.dataset.answer), v = q.querySelector(".verdict"), why = q.querySelector(".why")
    q.querySelectorAll(".opt").forEach((o) => o.classList.remove("ok", "no"))
    opt.classList.add(right ? "ok" : "no")
    v.textContent = right ? v.dataset.right : v.dataset.wrong
    if (why) why.hidden = !right
  })
  all?.addEventListener("click", () => {
    if (all.dataset.label) return stop()
    play([...d.querySelectorAll("[data-seq]")])
    all.dataset.label = all.textContent; all.textContent = all.dataset.stop
  })
  addEventListener("pagehide", stop)

  // The contents page remembers which unit this reader opened last.
  const mark = "unit:" + body.dataset.book
  try {
    if (body.dataset.unit) localStorage.setItem(mark, body.dataset.unit)
    const row = body.classList.contains("contents") && d.getElementById("to-" + localStorage.getItem(mark))
    if (row) row.querySelector(".name").append(Object.assign(d.createElement("span"), { className: "last", textContent: d.querySelector(".toc").dataset.last }))
  } catch { /* private mode */ }
})()
