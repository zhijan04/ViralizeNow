// Genera supabase/functions/frame-ops/index.ts juntando el núcleo, Code.gs y el servidor.
// Uso: node tools/build-supabase.js
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

function core() {
  const code = read("apps-script/Code.gs");
  const tpl = read("supabase/src/core.js");
  if (!tpl.includes("/*__CODE_GS__*/")) throw new Error("falta el marcador en core.js");
  return tpl.replace("/*__CODE_GS__*/", () => code.replace(/^/gm, "  "));
}

function build() {
  const out = [
    "// @ts-nocheck",
    "// ============================================================================",
    "// Frame Ops · función de Supabase «frame-ops»",
    "// ARCHIVO GENERADO por tools/build-supabase.js: no lo edites a mano.",
    "// Pegalo entero en Supabase → Edge Functions → frame-ops.",
    "// ============================================================================",
    "",
    read("supabase/src/deno-entry.js").replace(/^\/\/ -+ servidor HTTP\n/, ""),
    core(),
  ].join("\n");
  // Los import tienen que ir arriba de todo: se mueven.
  const imports = out.match(/^import .*;$/gm) || [];
  const body = out.replace(/^import .*;\n/gm, "");
  const lines = body.split("\n");
  const final = ["// @ts-nocheck", ...imports, ...lines.filter((l, i) => !(i === 0 && l === "// @ts-nocheck"))].join("\n");
  const dest = path.join(root, "supabase/functions/frame-ops/index.ts");
  fs.writeFileSync(dest, final);
  return dest;
}

module.exports = { core, build };
if (require.main === module) console.log("Generado:", path.relative(root, build()));
