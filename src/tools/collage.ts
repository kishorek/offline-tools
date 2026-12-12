import { clamp } from "../lib/geometry";
import { formatBytes, stemName } from "../lib/format";
import {
  coverPlacement,
  getLayout,
  layoutsFor,
  outputSizeForRatio,
  ratioPresets,
} from "../lib/layouts";
import {
  assignPhotos,
  blankPlate,
  changeLayout,
  createCollageState,
  firstEmptySlot,
  hitItem,
  renderCollage,
  swapSlots,
  unusedPhotos,
  type CollagePhoto,
  type CollageSticker,
  type CollageText,
  type ItemBounds,
  type SlotBounds,
} from "../lib/collage";
import { canvasToBlob, downloadBlob, presentSelect, qs, setStatus, supportedImageTypes } from "../ui";

const LABELS: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/webp": "WebP",
  "image/png": "PNG",
  "image/avif": "AVIF",
};

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/png": "png",
  "image/avif": "avif",
};

const FONTS = [
  ["Georgia, 'Times New Roman', serif", "Georgia serif"],
  ["'Newsreader', Georgia, serif", "Newsreader"],
  ["'Public Sans', system-ui, sans-serif", "Public Sans"],
  ["system-ui, sans-serif", "System sans"],
  ["ui-monospace, Menlo, Consolas, monospace", "Mono"],
] as const;

const STICKERS = [
  "😀",
  "😂",
  "😍",
  "🥰",
  "😎",
  "🤩",
  "😘",
  "😊",
  "🙌",
  "👏",
  "👍",
  "💪",
  "🎉",
  "✨",
  "💖",
  "🌸",
  "🔥",
  "⭐",
  "🌈",
  "☀️",
  "🍀",
  "🎈",
  "📸",
  "💍",
];

const SHAPES = ["heart", "star", "circle", "square", "triangle"] as const;

const SHAPE_GLYPHS: Record<string, string> = {
  heart: "♥",
  star: "★",
  circle: "●",
  square: "■",
  triangle: "▲",
};

const SWATCHES = ["#f4f0e7", "#ffffff", "#1b1916", "#6e221b", "#145232", "#d5cfc2", "#f3c6c1", "#c9d7c2"];

let serial = 0;
const nextId = (prefix: string) => `${prefix}-${++serial}`;

export function mountCollage(host: HTMLElement) {
  const fontOptions = FONTS.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop photos. Choose a layout, then save the collage.</p>
            <button class="ghost" type="button" id="pick">Choose photos</button>
          </div>
          <canvas id="preview" class="draw" tabindex="0" hidden></canvas>
        </div>
        <p class="meta" id="meta">No photos yet.</p>
      </div>
      <form class="controls" id="form">
        <details class="fold" open>
          <summary>Layout</summary>
          <div class="layout-tabs" id="layout-tabs" role="group" aria-label="Photos per layout"></div>
          <div class="layout-grid" id="layout-grid" aria-label="Layout templates"></div>
        </details>
        <details class="fold">
          <summary>Photos</summary>
          <button class="ghost" type="button" id="add-photos">Choose photos</button>
          <p class="note" id="photo-hint">Photos fill empty slots in order. Drag a slot row onto another to swap.</p>
          <ul class="slot-list" id="slot-list" aria-label="Photo slots"></ul>
          <label class="field" id="zoom-field" hidden>
            <span class="lbl slider-label"><span>Photo size</span><span class="val" id="zoom-val">100%</span></span>
            <input id="zoom" type="range" min="100" max="400" value="100" />
          </label>
          <div id="unused-wrap" hidden>
            <p class="lbl">Unused photos</p>
            <ul class="unused-list" id="unused-list" aria-label="Unused photos"></ul>
          </div>
        </details>
        <details class="fold">
          <summary>Border</summary>
          <label class="field">
            <span class="lbl slider-label"><span>Gap</span><span class="val" id="gap-val">1.2%</span></span>
            <input id="gap" type="range" min="0" max="8" step="0.5" value="1.2" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Margin</span><span class="val" id="margin-val">2%</span></span>
            <input id="margin" type="range" min="0" max="15" step="0.5" value="2" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Corner radius</span><span class="val" id="radius-val">1%</span></span>
            <input id="radius" type="range" min="0" max="20" step="0.5" value="1" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Border width</span><span class="val" id="border-val">0.8%</span></span>
            <input id="border-width" type="range" min="0" max="8" step="0.5" value="0.8" />
          </label>
          <label class="field"><span class="lbl">Border colour</span><input id="border-color" type="color" value="#ffffff" /></label>
        </details>
        <details class="fold">
          <summary>Ratio</summary>
          <label class="field">
            <span class="lbl">Aspect</span>
            <select id="ratio"></select>
          </label>
          <button class="ghost" type="button" id="swap-ratio">Swap portrait / landscape</button>
        </details>
        <details class="fold">
          <summary>Background</summary>
          <label class="field"><span class="lbl">Colour</span><input id="background" type="color" value="#f4f0e7" /></label>
          <div class="swatches" id="swatches"></div>
        </details>
        <details class="fold" id="text-section" hidden>
          <summary>Text</summary>
          <button class="ghost" type="button" id="add-text">Add text</button>
          <p class="note" id="text-hint">Add text, then drag it on the collage.</p>
          <div id="text-editor" hidden>
            <label class="field"><span class="lbl">Text</span><textarea id="text-value" rows="3" maxlength="240"></textarea></label>
            <label class="field"><span class="lbl">Font</span><select id="text-font">${fontOptions}</select></label>
            <label class="field">
              <span class="lbl">Weight</span>
              <select id="text-weight">
                <option value="400">Regular</option>
                <option value="600" selected>Semibold</option>
                <option value="700">Bold</option>
                <option value="800">Heavy</option>
              </select>
            </label>
            <label class="field">
              <span class="lbl slider-label"><span>Size</span><span class="val" id="text-size-val">9%</span></span>
              <input id="text-size" type="range" min="2" max="30" step="1" value="9" />
            </label>
            <label class="field"><span class="lbl">Colour</span><input id="text-color" type="color" value="#1b1916" /></label>
            <label class="field">
              <span class="lbl slider-label"><span>Rotation</span><span class="val" id="text-rotation-val">0°</span></span>
              <input id="text-rotation" type="range" min="-180" max="180" step="1" value="0" />
            </label>
            <label class="check"><input id="text-plate" type="checkbox" /> Background plate</label>
            <div id="text-plate-wrap" hidden>
              <label class="field"><span class="lbl">Plate colour</span><input id="text-plate-color" type="color" value="#f4f0e7" /></label>
            </div>
            <button class="ghost" type="button" id="delete-text">Delete text</button>
          </div>
        </details>
        <details class="fold" id="sticker-section" hidden>
          <summary>Sticker</summary>
          <div class="sticker-grid" id="sticker-grid"></div>
          <p class="note" id="sticker-hint">Pick a sticker, then drag it on the collage.</p>
          <div id="sticker-editor" hidden>
            <label class="field">
              <span class="lbl slider-label"><span>Size</span><span class="val" id="sticker-size-val">15%</span></span>
              <input id="sticker-size" type="range" min="5" max="40" step="1" value="15" />
            </label>
            <label class="field">
              <span class="lbl slider-label"><span>Rotation</span><span class="val" id="sticker-rotation-val">0°</span></span>
              <input id="sticker-rotation" type="range" min="-180" max="180" step="1" value="0" />
            </label>
            <label class="field" id="sticker-color-wrap" hidden><span class="lbl">Shape colour</span><input id="sticker-color" type="color" value="#6e221b" /></label>
            <div class="check-row">
              <button class="ghost" type="button" id="duplicate-sticker">Duplicate</button>
              <button class="ghost" type="button" id="delete-sticker">Delete</button>
            </div>
          </div>
        </details>
        <details class="fold" open>
          <summary>Export</summary>
          <label class="field"><span class="lbl">Format</span><select id="format"></select></label>
          <label class="field" id="quality-field">
            <span class="lbl slider-label"><span>Quality</span><span class="val" id="quality-val">90%</span></span>
            <input id="quality" type="range" min="40" max="95" value="90" />
          </label>
          <label class="field">
            <span class="lbl">Long edge</span>
            <select id="long-edge">
              <option value="1280">1280</option>
              <option value="1920">1920</option>
              <option value="2560" selected>2560</option>
              <option value="3200">3200</option>
            </select>
          </label>
        </details>
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Encode</button>
          <button class="ghost" id="choose-again" type="button">Choose photos</button>
          <button class="ghost" id="download" type="button" hidden>Download</button>
        </div>
        <p class="status" id="status" role="status"></p>
        <input id="file" type="file" accept="image/*" multiple hidden />
      </form>
    </div>
  `;

  const stage = qs<HTMLElement>(host, "#stage");
  const drop = qs<HTMLElement>(host, "#drop");
  const preview = qs<HTMLCanvasElement>(host, "#preview");
  const meta = qs<HTMLElement>(host, "#meta");
  const form = qs<HTMLFormElement>(host, "#form");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const status = qs<HTMLElement>(host, "#status");
  const run = qs<HTMLButtonElement>(host, "#run");
  const download = qs<HTMLButtonElement>(host, "#download");
  const layoutTabs = qs<HTMLElement>(host, "#layout-tabs");
  const layoutGrid = qs<HTMLElement>(host, "#layout-grid");
  const slotList = qs<HTMLUListElement>(host, "#slot-list");
  const unusedWrap = qs<HTMLElement>(host, "#unused-wrap");
  const unusedList = qs<HTMLUListElement>(host, "#unused-list");
  const zoomField = qs<HTMLElement>(host, "#zoom-field");
  const zoom = qs<HTMLInputElement>(host, "#zoom");
  const ratio = qs<HTMLSelectElement>(host, "#ratio");
  const background = qs<HTMLInputElement>(host, "#background");
  const format = qs<HTMLSelectElement>(host, "#format");
  const quality = qs<HTMLInputElement>(host, "#quality");
  const qualityField = qs<HTMLElement>(host, "#quality-field");
  const longEdge = qs<HTMLSelectElement>(host, "#long-edge");
  const textSection = qs<HTMLElement>(host, "#text-section");
  const stickerSection = qs<HTMLElement>(host, "#sticker-section");
  const textEditor = qs<HTMLElement>(host, "#text-editor");
  const textHint = qs<HTMLElement>(host, "#text-hint");
  const stickerEditor = qs<HTMLElement>(host, "#sticker-editor");
  const stickerHint = qs<HTMLElement>(host, "#sticker-hint");

  let state = createCollageState("one");
  let layoutFilter: number | "all" = "all";
  let pendingSlot: number | null = null;
  let resultBlob: Blob | null = null;
  let previewItems: ItemBounds[] = [];
  let previewSlots: SlotBounds[] = [];
  let drag:
    | {
        kind: "item";
        id: string;
        itemKind: "text" | "sticker";
        startX: number;
        startY: number;
        originX: number;
        originY: number;
      }
    | {
        kind: "pan";
        slot: number;
        startX: number;
        startY: number;
        panX: number;
        panY: number;
        overflowX: number;
        overflowY: number;
      }
    | null = null;
  let renderToken = 0;

  const photoById = (id: string | null) => (id ? state.photos.find((photo) => photo.id === id) : undefined);
  const filledSlots = () => state.slots.filter((slot) => photoById(slot.photoId)).length;
  const hasContent = () => state.photos.length > 0 || state.texts.length > 0 || state.stickers.length > 0;
  const selectedSlotIndex = () => {
    if (state.selected?.kind !== "slot") return null;
    const index = Number(state.selected.id);
    return Number.isInteger(index) && index >= 0 && index < state.slots.length ? index : null;
  };
  const selectedText = () =>
    state.selected?.kind === "text" ? state.texts.find((item) => item.id === state.selected?.id) : undefined;
  const selectedSticker = () =>
    state.selected?.kind === "sticker" ? state.stickers.find((item) => item.id === state.selected?.id) : undefined;
  const ratioLabel = (value: number) =>
    ratioPresets.find((preset) => Math.abs(preset.ratio - value) < 1e-3)?.label ?? `${value.toFixed(2)}:1`;
  const clearResult = () => {
    resultBlob = null;
    download.hidden = true;
  };
  const makeThumb = (bitmap: ImageBitmap): HTMLCanvasElement => {
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 48;
    canvas.className = "slot-thumb";
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const scale = Math.max(48 / bitmap.width, 48 / bitmap.height);
      const w = bitmap.width * scale;
      const h = bitmap.height * scale;
      ctx.drawImage(bitmap, (48 - w) / 2, (48 - h) / 2, w, h);
    }
    return canvas;
  };
  const openPicker = (slot: number | null) => {
    pendingSlot = slot;
    fileInput.click();
  };

  const renderLayoutPicker = () => {
    layoutTabs.replaceChildren(
      ...(["all", 1, 2, 3, 4, 5, 6, 7] as const).map((count) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "layout-tab";
        button.textContent = count === "all" ? "All" : String(count);
        button.setAttribute("aria-pressed", String(layoutFilter === count));
        button.addEventListener("click", () => {
          layoutFilter = count;
          renderLayoutPicker();
        });
        return button;
      }),
    );
    layoutGrid.replaceChildren(
      ...layoutsFor(layoutFilter).map((template) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "layout-thumb";
        button.title = template.label;
        button.setAttribute("aria-label", template.label);
        button.setAttribute("aria-pressed", String(template.id === state.layoutId));
        const shape = document.createElement("span");
        shape.className = "layout-shape";
        for (const slot of template.slots) {
          const cell = document.createElement("span");
          const pad = 2;
          cell.style.left = `${slot.x * 100 + pad / 2}%`;
          cell.style.top = `${slot.y * 100 + pad / 2}%`;
          cell.style.width = `${Math.max(0, slot.w * 100 - pad)}%`;
          cell.style.height = `${Math.max(0, slot.h * 100 - pad)}%`;
          shape.append(cell);
        }
        button.append(shape);
        button.addEventListener("click", () => {
          changeLayout(state, template.id);
          renderLayoutPicker();
          refreshPhotoUi();
          syncEditors();
          scheduleRender();
        });
        return button;
      }),
    );
  };

  const refreshPhotoUi = () => {
    slotList.replaceChildren(
      ...state.slots.map((plate, index) => {
        const item = document.createElement("li");
        item.draggable = true;
        item.dataset.slot = String(index);
        item.setAttribute(
          "aria-current",
          String(state.selected?.kind === "slot" && state.selected.id === String(index)),
        );
        const badge = document.createElement("span");
        badge.className = "slot-index";
        badge.textContent = String(index + 1);
        const photo = photoById(plate.photoId);
        const thumb = photo ? makeThumb(photo.bitmap) : document.createElement("span");
        if (!photo) thumb.className = "slot-thumb empty";
        const name = document.createElement("span");
        name.className = "slot-name";
        name.textContent = photo ? photo.name : "Empty";
        const replace = document.createElement("button");
        replace.type = "button";
        replace.className = "ghost slot-action";
        replace.textContent = photo ? "Replace" : "Choose";
        replace.addEventListener("click", () => openPicker(index));
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ghost slot-action";
        remove.textContent = "Remove";
        remove.hidden = !photo;
        remove.addEventListener("click", () => {
          state.slots[index] = blankPlate();
          refreshPhotoUi();
          syncEditors();
          scheduleRender();
        });
        item.addEventListener("click", (event) => {
          if (event.target instanceof HTMLButtonElement) return;
          state.selected = { kind: "slot", id: String(index) };
          refreshPhotoUi();
          syncEditors();
          scheduleRender();
        });
        item.addEventListener("dragstart", (event) => {
          event.dataTransfer?.setData("text/plain", String(index));
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
        });
        item.addEventListener("dragover", (event) => event.preventDefault());
        item.addEventListener("drop", (event) => {
          event.preventDefault();
          const from = Number(event.dataTransfer?.getData("text/plain"));
          if (Number.isInteger(from) && from !== index) {
            swapSlots(state, from, index);
            refreshPhotoUi();
            scheduleRender();
          }
        });
        item.append(badge, thumb, name, replace, remove);
        return item;
      }),
    );
    const unused = unusedPhotos(state);
    unusedWrap.hidden = unused.length === 0;
    unusedList.replaceChildren(
      ...unused.map((photo) => {
        const item = document.createElement("li");
        item.append(makeThumb(photo.bitmap));
        const name = document.createElement("span");
        name.className = "unused-name";
        name.textContent = photo.name;
        const assign = document.createElement("button");
        assign.type = "button";
        assign.className = "ghost";
        assign.textContent = "Use";
        assign.addEventListener("click", () => {
          const index = selectedSlotIndex() ?? firstEmptySlot(state);
          if (index === null) {
            setStatus(status, "error", "Select a slot first.");
            return;
          }
          state.slots[index].photoId = photo.id;
          state.slots[index].zoom = 1;
          state.slots[index].panX = 0;
          state.slots[index].panY = 0;
          state.selected = { kind: "slot", id: String(index) };
          refreshPhotoUi();
          syncEditors();
          scheduleRender();
        });
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ghost";
        remove.textContent = "Delete";
        remove.addEventListener("click", () => {
          const used = new Set(state.slots.map((slot) => slot.photoId));
          if (used.has(photo.id)) return;
          const index = state.photos.findIndex((entry) => entry.id === photo.id);
          if (index >= 0) state.photos.splice(index, 1);
          photo.bitmap.close();
          refreshPhotoUi();
          scheduleRender();
        });
        item.append(name, assign, remove);
        return item;
      }),
    );
    drop.hidden = hasContent();
    preview.hidden = !hasContent();
  };

  const syncEditors = () => {
    const slotIndex = selectedSlotIndex();
    const plate = slotIndex === null ? null : state.slots[slotIndex];
    const photo = plate ? photoById(plate.photoId) : undefined;
    zoomField.hidden = !photo;
    if (plate && photo) {
      zoom.value = String(Math.round(plate.zoom * 100));
      qs<HTMLElement>(host, "#zoom-val").textContent = `${Math.round(plate.zoom * 100)}%`;
    }

    textSection.hidden = false;
    const text = selectedText();
    textEditor.hidden = !text;
    textHint.hidden = Boolean(text);
    if (text) {
      qs<HTMLTextAreaElement>(host, "#text-value").value = text.value;
      const fontSelect = qs<HTMLSelectElement>(host, "#text-font");
      fontSelect.value = text.fontFamily;
      fontSelect.dispatchEvent(new Event("change", { bubbles: true }));
      const weightSelect = qs<HTMLSelectElement>(host, "#text-weight");
      weightSelect.value = String(text.fontWeight);
      weightSelect.dispatchEvent(new Event("change", { bubbles: true }));
      qs<HTMLInputElement>(host, "#text-size").value = String(Math.round(text.sizeRatio * 100));
      qs<HTMLElement>(host, "#text-size-val").textContent = `${Math.round(text.sizeRatio * 100)}%`;
      qs<HTMLInputElement>(host, "#text-color").value = text.color;
      qs<HTMLInputElement>(host, "#text-rotation").value = String(text.rotation);
      qs<HTMLElement>(host, "#text-rotation-val").textContent = `${text.rotation}°`;
      const plateToggle = qs<HTMLInputElement>(host, "#text-plate");
      plateToggle.checked = Boolean(text.background);
      qs<HTMLElement>(host, "#text-plate-wrap").hidden = !text.background;
      if (text.background) qs<HTMLInputElement>(host, "#text-plate-color").value = text.background;
    }

    stickerSection.hidden = false;
    const sticker = selectedSticker();
    stickerEditor.hidden = !sticker;
    stickerHint.hidden = Boolean(sticker);
    if (sticker) {
      qs<HTMLInputElement>(host, "#sticker-size").value = String(Math.round(sticker.sizeRatio * 100));
      qs<HTMLElement>(host, "#sticker-size-val").textContent = `${Math.round(sticker.sizeRatio * 100)}%`;
      qs<HTMLInputElement>(host, "#sticker-rotation").value = String(sticker.rotation);
      qs<HTMLElement>(host, "#sticker-rotation-val").textContent = `${sticker.rotation}°`;
      qs<HTMLElement>(host, "#sticker-color-wrap").hidden = sticker.kind === "emoji";
      qs<HTMLInputElement>(host, "#sticker-color").value = sticker.color;
    }

    for (const row of slotList.querySelectorAll("li")) {
      row.setAttribute("aria-current", String(row.dataset.slot === String(slotIndex)));
    }
  };

  const scheduleRender = () => {
    const token = ++renderToken;
    requestAnimationFrame(() => {
      if (token !== renderToken) return;
      try {
        clearResult();
        const layout = getLayout(state.layoutId);
        const rendered = renderCollage({
          state,
          layout,
          longEdge: 1400,
          selection: state.selected,
        });
        preview.width = rendered.canvas.width;
        preview.height = rendered.canvas.height;
        const ctx = preview.getContext("2d");
        if (ctx) ctx.drawImage(rendered.canvas, 0, 0);
        preview.hidden = !hasContent();
        drop.hidden = hasContent();
        previewItems = rendered.items;
        previewSlots = rendered.slots;
        const filled = filledSlots();
        const size = outputSizeForRatio(state.ratio, Number(longEdge.value) || 2560);
        meta.textContent =
          filled === 0 && state.texts.length === 0 && state.stickers.length === 0
            ? "No photos yet."
            : `${filled} of ${layout.count} slots filled · ${ratioLabel(state.ratio)} · Export ${size.width} × ${size.height}`;
        preview.setAttribute(
          "aria-label",
          `Collage preview, ${filled} of ${layout.count} slots filled, ${ratioLabel(state.ratio)}, ${rendered.canvas.width} by ${rendered.canvas.height}`,
        );
        run.disabled = filled === 0;
      } catch (error) {
        setStatus(status, "error", error instanceof Error ? error.message : "Could not draw the collage.");
      }
    });
  };

  const loadPhoto = async (file: File): Promise<CollagePhoto | null> => {
    try {
      const bitmap = await createImageBitmap(file);
      return { id: nextId("photo"), bitmap, name: file.name };
    } catch {
      return null;
    }
  };

  const addFiles = async (files: File[]) => {
    setStatus(status, "busy", "Reading photos…");
    const loaded: CollagePhoto[] = [];
    for (const file of files) {
      const photo = await loadPhoto(file);
      if (photo) loaded.push(photo);
    }
    if (loaded.length === 0) {
      setStatus(status, "error", "This browser could not read those images.");
      return;
    }
    state.photos.push(...loaded);
    assignPhotos(state, loaded.map((photo) => photo.id));
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
    setStatus(status, "ok", `${loaded.length} photo${loaded.length === 1 ? "" : "s"} added.`);
  };

  const replaceSlot = async (index: number, file: File) => {
    const photo = await loadPhoto(file);
    if (!photo) {
      setStatus(status, "error", "This browser could not read that image.");
      return;
    }
    state.photos.push(photo);
    state.slots[index] = { photoId: photo.id, zoom: 1, panX: 0, panY: 0 };
    state.selected = { kind: "slot", id: String(index) };
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
    setStatus(status, "ok", "Photo placed.");
  };

  fileInput.addEventListener("change", () => {
    const files = [...(fileInput.files ?? [])].filter((file) => file.type.startsWith("image/"));
    fileInput.value = "";
    if (files.length === 0) {
      setStatus(status, "error", "That file type is not supported here.");
      return;
    }
    if (pendingSlot !== null) {
      const index = pendingSlot;
      pendingSlot = null;
      void replaceSlot(index, files[0]);
      return;
    }
    void addFiles(files);
  });

  stage.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    stage.dataset.drag = "true";
    drop.dataset.drag = "true";
  });
  stage.addEventListener("dragleave", () => {
    delete stage.dataset.drag;
    delete drop.dataset.drag;
  });
  stage.addEventListener("drop", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    delete stage.dataset.drag;
    delete drop.dataset.drag;
    const files = [...(event.dataTransfer.files ?? [])].filter((file) => file.type.startsWith("image/"));
    if (files.length === 0) {
      setStatus(status, "error", "That file type is not supported here.");
      return;
    }
    void addFiles(files);
  });

  const canvasPoint = (event: PointerEvent | MouseEvent) => {
    const bounds = preview.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * (preview.width / Math.max(1, bounds.width)),
      y: (event.clientY - bounds.top) * (preview.height / Math.max(1, bounds.height)),
    };
  };

  preview.addEventListener("pointerdown", (event) => {
    if (preview.hidden) return;
    const point = canvasPoint(event);
    const item = hitItem(point.x, point.y, previewItems);
    if (item) {
      state.selected = { kind: item.kind, id: item.id };
      const source =
        item.kind === "text"
          ? state.texts.find((entry) => entry.id === item.id)
          : state.stickers.find((entry) => entry.id === item.id);
      if (source) {
        drag = {
          kind: "item",
          id: item.id,
          itemKind: item.kind,
          startX: point.x,
          startY: point.y,
          originX: source.x,
          originY: source.y,
        };
        preview.setPointerCapture(event.pointerId);
      }
      refreshPhotoUi();
      syncEditors();
      scheduleRender();
      return;
    }
    const slot = previewSlots.find(
      (entry) =>
        point.x >= entry.x &&
        point.x <= entry.x + entry.w &&
        point.y >= entry.y &&
        point.y <= entry.y + entry.h,
    );
    if (slot) {
      state.selected = { kind: "slot", id: String(slot.index) };
      const plate = state.slots[slot.index];
      const photo = plate.photoId ? photoById(plate.photoId) : undefined;
      if (plate.photoId && photo) {
        const placement = coverPlacement(
          photo.bitmap.width,
          photo.bitmap.height,
          slot.w,
          slot.h,
          plate.zoom,
          0,
          0,
        );
        drag = {
          kind: "pan",
          slot: slot.index,
          startX: point.x,
          startY: point.y,
          panX: plate.panX,
          panY: plate.panY,
          overflowX: Math.max(0, placement.dw - slot.w),
          overflowY: Math.max(0, placement.dh - slot.h),
        };
        preview.setPointerCapture(event.pointerId);
      }
      refreshPhotoUi();
      syncEditors();
      scheduleRender();
      return;
    }
    state.selected = null;
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
  });

  preview.addEventListener("pointermove", (event) => {
    const current = drag;
    if (!current) return;
    const point = canvasPoint(event);
    if (current.kind === "item") {
      const item =
        current.itemKind === "text"
          ? state.texts.find((entry) => entry.id === current.id)
          : state.stickers.find((entry) => entry.id === current.id);
      if (!item) return;
      item.x = clamp(current.originX + (point.x - current.startX) / preview.width, 0, 1);
      item.y = clamp(current.originY + (point.y - current.startY) / preview.height, 0, 1);
    } else {
      const plate = state.slots[current.slot];
      if (current.overflowX > 0) {
        plate.panX = clamp(current.panX + (point.x - current.startX) / (current.overflowX / 2), -1, 1);
      }
      if (current.overflowY > 0) {
        plate.panY = clamp(current.panY + (point.y - current.startY) / (current.overflowY / 2), -1, 1);
      }
    }
    scheduleRender();
  });

  const endDrag = (event: PointerEvent) => {
    if (preview.hasPointerCapture(event.pointerId)) preview.releasePointerCapture(event.pointerId);
    drag = null;
  };
  preview.addEventListener("pointerup", endDrag);
  preview.addEventListener("pointercancel", endDrag);

  preview.addEventListener("dblclick", (event) => {
    const point = canvasPoint(event);
    const slot = previewSlots.find(
      (entry) =>
        point.x >= entry.x &&
        point.x <= entry.x + entry.w &&
        point.y >= entry.y &&
        point.y <= entry.y + entry.h,
    );
    if (slot) openPicker(slot.index);
  });

  preview.addEventListener("keydown", (event) => {
    const item =
      state.selected?.kind === "text"
        ? state.texts.find((entry) => entry.id === state.selected?.id)
        : state.selected?.kind === "sticker"
          ? state.stickers.find((entry) => entry.id === state.selected?.id)
          : undefined;
    if (!item) return;
    const step = event.shiftKey ? 0.05 : 0.01;
    if (event.key === "ArrowLeft") item.x = clamp(item.x - step, 0, 1);
    else if (event.key === "ArrowRight") item.x = clamp(item.x + step, 0, 1);
    else if (event.key === "ArrowUp") item.y = clamp(item.y - step, 0, 1);
    else if (event.key === "ArrowDown") item.y = clamp(item.y + step, 0, 1);
    else return;
    event.preventDefault();
    scheduleRender();
  });

  const addText = () => {
    const text: CollageText = {
      id: nextId("text"),
      value: "Your text",
      x: 0.5,
      y: 0.5,
      sizeRatio: 0.09,
      fontFamily: "Georgia, 'Times New Roman', serif",
      fontWeight: 600,
      color: "#1b1916",
      background: null,
      paddingRatio: 0.3,
      rotation: 0,
    };
    state.texts.push(text);
    state.selected = { kind: "text", id: text.id };
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
    qs<HTMLTextAreaElement>(host, "#text-value").focus();
    qs<HTMLTextAreaElement>(host, "#text-value").select();
  };

  const addSticker = (kind: "emoji" | "shape", glyph: string) => {
    const sticker: CollageSticker = {
      id: nextId("sticker"),
      kind,
      glyph,
      x: 0.5,
      y: 0.5,
      sizeRatio: 0.15,
      rotation: 0,
      color: "#6e221b",
    };
    state.stickers.push(sticker);
    state.selected = { kind: "sticker", id: sticker.id };
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const filled = filledSlots();
    if (filled === 0) return;
    const long = Number(longEdge.value) || 2560;
    let canvas: HTMLCanvasElement;
    try {
      canvas = renderCollage({ state, layout: getLayout(state.layoutId), longEdge: long }).canvas;
    } catch (error) {
      setStatus(status, "error", error instanceof Error ? error.message : "Could not prepare a canvas.");
      return;
    }
    const type = format.value;
    const qualityValue = type === "image/png" ? undefined : Number(quality.value) / 100;
    setStatus(status, "busy", "Encoding…");
    run.disabled = true;
    void canvasToBlob(canvas, type, qualityValue)
      .then((blob) => {
        resultBlob = blob;
        const size = outputSizeForRatio(state.ratio, long);
        meta.textContent = `${filled} of ${getLayout(state.layoutId).count} slots filled · ${size.width} × ${size.height} · ${formatBytes(blob.size)}`;
        download.hidden = false;
        setStatus(status, "ok", "Encoded. The file has no embedded metadata.");
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Encoding failed.");
      })
      .finally(() => {
        run.disabled = filledSlots() === 0;
      });
  });

  download.addEventListener("click", () => {
    if (!resultBlob) return;
    const first = state.slots
      .map((slot) => photoById(slot.photoId))
      .find((photo): photo is CollagePhoto => Boolean(photo));
    const base = first ? stemName(first.name) : "collage";
    const extension = EXTENSIONS[resultBlob.type] ?? "png";
    downloadBlob(resultBlob, `${base}.${extension}`);
  });

  ratio.replaceChildren(
    ...ratioPresets.map((preset) => {
      const option = document.createElement("option");
      option.value = String(preset.ratio);
      option.textContent = preset.label;
      option.selected = Math.abs(preset.ratio - state.ratio) < 1e-3;
      return option;
    }),
  );
  presentSelect(ratio);
  presentSelect(qs<HTMLSelectElement>(host, "#text-font"));
  presentSelect(qs<HTMLSelectElement>(host, "#text-weight"));
  presentSelect(longEdge);

  ratio.addEventListener("change", () => {
    state.ratio = Number(ratio.value) || 1;
    scheduleRender();
  });

  qs<HTMLButtonElement>(host, "#swap-ratio").addEventListener("click", () => {
    const next = ratioPresets.find((preset) => Math.abs(preset.ratio - 1 / state.ratio) < 1e-3);
    if (!next) return;
    state.ratio = next.ratio;
    ratio.value = String(next.ratio);
    ratio.dispatchEvent(new Event("change", { bubbles: true }));
  });

  for (const [id, key, labelId] of [
    ["gap", "gap", "gap-val"],
    ["margin", "margin", "margin-val"],
    ["radius", "radius", "radius-val"],
    ["border-width", "borderWidth", "border-val"],
  ] as const) {
    const input = qs<HTMLInputElement>(host, `#${id}`);
    input.addEventListener("input", () => {
      state[key] = Number(input.value) / 100;
      qs<HTMLElement>(host, `#${labelId}`).textContent = `${input.value}%`;
      scheduleRender();
    });
  }

  qs<HTMLInputElement>(host, "#border-color").addEventListener("input", (event) => {
    state.borderColor = (event.target as HTMLInputElement).value;
    scheduleRender();
  });

  background.addEventListener("input", () => {
    state.background = background.value;
    scheduleRender();
  });

  const swatches = qs<HTMLElement>(host, "#swatches");
  swatches.replaceChildren(
    ...SWATCHES.map((colour) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.style.background = colour;
      button.title = colour;
      button.setAttribute("aria-label", `Background ${colour}`);
      button.addEventListener("click", () => {
        background.value = colour;
        state.background = colour;
        scheduleRender();
      });
      return button;
    }),
  );

  zoom.addEventListener("input", () => {
    const index = selectedSlotIndex();
    if (index === null) return;
    state.slots[index].zoom = Number(zoom.value) / 100;
    qs<HTMLElement>(host, "#zoom-val").textContent = `${zoom.value}%`;
    scheduleRender();
  });

  qs<HTMLButtonElement>(host, "#add-text").addEventListener("click", addText);
  qs<HTMLButtonElement>(host, "#delete-text").addEventListener("click", () => {
    const text = selectedText();
    if (!text) return;
    state.texts = state.texts.filter((item) => item.id !== text.id);
    state.selected = null;
    refreshPhotoUi();
    syncEditors();
    scheduleRender();
  });

  const bindTextInput = (
    id: string,
    update: (text: CollageText, input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => void,
  ) => {
    const input = qs<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(host, `#${id}`);
    const apply = () => {
      const text = selectedText();
      if (!text) return;
      update(text, input);
      scheduleRender();
    };
    input.addEventListener("input", apply);
    input.addEventListener("change", apply);
  };

  bindTextInput("text-value", (text, input) => {
    text.value = input.value;
  });
  bindTextInput("text-font", (text, input) => {
    text.fontFamily = input.value;
  });
  bindTextInput("text-weight", (text, input) => {
    text.fontWeight = Number(input.value) || 600;
  });
  bindTextInput("text-size", (text, input) => {
    text.sizeRatio = Number(input.value) / 100;
    qs<HTMLElement>(host, "#text-size-val").textContent = `${input.value}%`;
  });
  bindTextInput("text-color", (text, input) => {
    text.color = input.value;
  });
  bindTextInput("text-rotation", (text, input) => {
    text.rotation = Number(input.value) || 0;
    qs<HTMLElement>(host, "#text-rotation-val").textContent = `${input.value}°`;
  });
  bindTextInput("text-plate-color", (text, input) => {
    text.background = input.value;
  });

  qs<HTMLInputElement>(host, "#text-plate").addEventListener("change", (event) => {
    const text = selectedText();
    if (!text) return;
    const checked = (event.target as HTMLInputElement).checked;
    text.background = checked ? qs<HTMLInputElement>(host, "#text-plate-color").value : null;
    qs<HTMLElement>(host, "#text-plate-wrap").hidden = !checked;
    scheduleRender();
  });

  const stickerGrid = qs<HTMLElement>(host, "#sticker-grid");
  const stickerChoices = [
    ...STICKERS.map((glyph) => ({ kind: "emoji" as const, glyph, label: glyph })),
    ...SHAPES.map((glyph) => ({ kind: "shape" as const, glyph, label: glyph })),
  ];
  stickerGrid.replaceChildren(
    ...stickerChoices.map((choice) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sticker-pick";
      button.textContent = choice.kind === "emoji" ? choice.glyph : SHAPE_GLYPHS[choice.glyph];
      button.title = choice.label;
      button.setAttribute("aria-label", `Add ${choice.label} sticker`);
      button.addEventListener("click", () => addSticker(choice.kind, choice.glyph));
      return button;
    }),
  );

  qs<HTMLInputElement>(host, "#sticker-size").addEventListener("input", (event) => {
    const sticker = selectedSticker();
    if (!sticker) return;
    const input = event.target as HTMLInputElement;
    sticker.sizeRatio = Number(input.value) / 100;
    qs<HTMLElement>(host, "#sticker-size-val").textContent = `${input.value}%`;
    scheduleRender();
  });
  qs<HTMLInputElement>(host, "#sticker-rotation").addEventListener("input", (event) => {
    const sticker = selectedSticker();
    if (!sticker) return;
    const input = event.target as HTMLInputElement;
    sticker.rotation = Number(input.value) || 0;
    qs<HTMLElement>(host, "#sticker-rotation-val").textContent = `${input.value}°`;
    scheduleRender();
  });
  qs<HTMLInputElement>(host, "#sticker-color").addEventListener("input", (event) => {
    const sticker = selectedSticker();
    if (!sticker) return;
    sticker.color = (event.target as HTMLInputElement).value;
    scheduleRender();
  });
  qs<HTMLButtonElement>(host, "#duplicate-sticker").addEventListener("click", () => {
    const sticker = selectedSticker();
    if (!sticker) return;
    const copy: CollageSticker = {
      ...sticker,
      id: nextId("sticker"),
      x: clamp(sticker.x + 0.05, 0, 1),
      y: clamp(sticker.y + 0.05, 0, 1),
    };
    state.stickers.push(copy);
    state.selected = { kind: "sticker", id: copy.id };
    syncEditors();
    scheduleRender();
  });
  qs<HTMLButtonElement>(host, "#delete-sticker").addEventListener("click", () => {
    const sticker = selectedSticker();
    if (!sticker) return;
    state.stickers = state.stickers.filter((item) => item.id !== sticker.id);
    state.selected = null;
    syncEditors();
    scheduleRender();
  });

  quality.addEventListener("input", () => {
    qs<HTMLElement>(host, "#quality-val").textContent = `${quality.value}%`;
  });
  longEdge.addEventListener("change", () => scheduleRender());

  const syncQuality = () => {
    const lossless = format.value === "image/png";
    quality.disabled = lossless;
    qualityField.hidden = lossless;
    qs<HTMLElement>(host, "#quality-val").textContent = `${quality.value}%`;
  };

  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => openPicker(null));
  qs<HTMLButtonElement>(host, "#add-photos").addEventListener("click", () => openPicker(null));
  qs<HTMLButtonElement>(host, "#choose-again").addEventListener("click", () => openPicker(null));

  void supportedImageTypes().then((types) => {
    format.replaceChildren(
      ...types.map((type) => {
        const option = document.createElement("option");
        option.value = type;
        option.textContent = LABELS[type] ?? type;
        if (type === "image/webp" || (type === "image/jpeg" && !types.includes("image/webp"))) {
          option.selected = true;
        }
        return option;
      }),
    );
    presentSelect(format);
    syncQuality();
  });

  format.addEventListener("change", syncQuality);

  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    for (const photo of state.photos) photo.bitmap.close();
  });

  renderLayoutPicker();
  refreshPhotoUi();
  syncEditors();
  scheduleRender();
}
