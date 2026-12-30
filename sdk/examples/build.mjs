// A portable, offline example. No server, WASM build or network required.
import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const result = await build({
  entryPoints: ["examples/app.ts"],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
  minify: true,
});
const html = await readFile("examples/index.html", "utf8");
const css = await readFile("examples/style.css", "utf8");
await mkdir("demo", { recursive: true });
const js = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
await writeFile(
  "demo/index.html",
  html.replace("/* STYLES */", () => css).replace("/* SCRIPT */", () => js),
);
console.log("Open sdk/demo/index.html in a browser.");

const gpu = await build({
  entryPoints: ["bench/gpu.mjs"],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
  minify: true,
});
const template = await readFile("bench/gpu.html", "utf8");
await writeFile(
  "demo/gpu.html",
  template.replace(
    '<script type="module" src="./gpu.mjs"></script>',
    () => "<script>" + gpu.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + "</script>",
  ),
);
