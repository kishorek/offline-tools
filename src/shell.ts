import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/600.css";
import "@fontsource/public-sans/400.css";
import "@fontsource/public-sans/500.css";
import "@fontsource/ibm-plex-mono/400.css";
import { categories, toolsIn, type Tool } from "./catalog";
import { attachViewports } from "./viewport";

export function siteBase(): string {
  const base = import.meta.env.BASE_URL || "/";
  return base.endsWith("/") ? base : `${base}/`;
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return map[char] ?? char;
  });
}

function chrome(main: string, editor = false, foot?: string): string {
  const base = siteBase();
  const footCopy = foot ?? "Processing happens in this tab. Model-backed tools download their weights once from Hugging Face into this browser.";
  return `
    <a class="skip" href="#main">Skip to content</a>
    <div class="page${editor ? " editor" : ""}">
      <header class="top">
        <a class="mark" href="${base}">Offline Tools</a>
        <nav aria-label="Categories">
          <a href="${base}#image">Image</a>
          <a href="${base}#video">Video</a>
          <a href="${base}#audio">Audio</a>
        </nav>
      </header>
      <main id="main">${main}</main>
      <footer class="foot">
        <p>${footCopy}</p>
        <p><a href="https://github.com/kishorek/offline-tools">Source</a></p>
      </footer>
    </div>
  `;
}

export function mountHome() {
  const app = document.querySelector("#app");
  if (!app) throw new Error("Missing #app");
  const sections = categories
    .map((category) => {
      const rows = toolsIn(category.id)
        .map(
          (tool) => `
            <li>
              <a class="tool-row" href="${siteBase()}${tool.href}">
                <span class="tool-name">${esc(tool.name)}</span>
                <span class="tool-summary">${esc(tool.summary)}<span class="engine">${esc(tool.engine)}</span></span>
                <span class="go">Open</span>
              </a>
            </li>`,
        )
        .join("");
      return `
        <section class="category" id="${category.id}" aria-labelledby="cat-${category.id}">
          <div>
            <h2 class="kicker" id="cat-${category.id}">${esc(category.label)}</h2>
            <p class="lede">${esc(category.lede)}</p>
          </div>
          <ol class="tool-list">${rows}</ol>
        </section>`;
    })
    .join("");
  app.innerHTML = chrome(`
    <header class="mast">
      <h1>Offline media tools</h1>
      <p class="dek">They run in this tab. Files are not uploaded. More tools can join these three groups later.</p>
    </header>
    <div class="catalog">${sections}</div>
  `);
}

export function mountPage(tool: Tool, mount: (host: HTMLElement) => void) {
  const app = document.querySelector("#app");
  if (!app) throw new Error("Missing #app");
  const category = categories.find((entry) => entry.id === tool.category);
  app.innerHTML = chrome(
    `
    <header class="tool-head">
      <p class="crumb"><a href="${siteBase()}#${tool.category}">${esc(category?.label ?? tool.category)}</a></p>
      <h1>${esc(tool.name)}</h1>
      <p class="dek">${esc(tool.summary)}</p>
    </header>
    <div id="tool"></div>
  `,
    true,
    esc(tool.privacy),
  );
  const host = app.querySelector("#tool");
  if (!(host instanceof HTMLElement)) throw new Error("Missing tool host");
  mount(host);
  attachViewports(host);
}
