// Fonts travel with the book (SIL OFL), so Arabic and Turkish look the same on
// every device and in the PDF. Other scripts fall back to the reader's fonts.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "@fontsource-variable")
export function copyFonts(dist) {
  let css = ""
  fs.mkdirSync(path.join(dist, "fonts"), { recursive: true })
  for (const [pkg, keep] of [["noto-sans", /latin|vietnamese|cyrillic|greek/], ["noto-sans-arabic", /arabic-wght/]]) {
    for (const face of fs.readFileSync(path.join(root, pkg, "index.css"), "utf8").match(/@font-face\s*{[^}]*}/g)) {
      const file = face.match(/url\(\.\/files\/([^)]+)\)/)[1]
      if (!keep.test(file)) continue
      fs.copyFileSync(path.join(root, pkg, "files", file), path.join(dist, "fonts", file))
      css += face.replace("./files/", "fonts/") + "\n"
    }
  }
  return css
}
