import { dispatch } from "./dispatch.js";
import { cover } from "./cover.js";
import { farm } from "./farm.js";
import { crew } from "./crew.js";
import { festival } from "./festival.js";

const root = document.querySelector<HTMLElement>("#app")!;
const dialog = document.querySelector<HTMLDialogElement>("#code")!;
const copy = document.querySelector<HTMLButtonElement>("#copy")!;
const snippet = document.querySelector("code")!;
const views = { render: farm, crew, festival, cover, dispatch };
let dispose: (() => void) | undefined;
function load() {
  dispose?.();
  dialog.close();
  const key = location.hash.slice(1);
  const active = key === "crew" || key === "festival" || key === "cover" || key === "dispatch" ? key : "render";
  for (const link of document.querySelectorAll("nav a")) {
    if (link.getAttribute("href") === "#" + active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const view = views[active](root);
  snippet.textContent = view.code;
  dispose = view.dispose;
}
document.querySelector("#source")!.addEventListener("click", () => {
  copy.textContent = "Copy TypeScript";
  dialog.showModal();
});
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(snippet.textContent!);
    copy.textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(snippet);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    copy.textContent = "Selected · Copy with Ctrl/Cmd+C";
  }
};
window.addEventListener("hashchange", load);
load();
