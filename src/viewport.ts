const portraitQuery = "(orientation: portrait) and (max-width: 900px)";

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, button"));
}

function bindPortrait(bench: HTMLElement): void {
  if (bench.dataset.portraitBound === "true") return;
  bench.dataset.portraitBound = "true";
  const media = window.matchMedia(portraitQuery);
  const apply = () => {
    if (bench.dataset.portrait === "on") bench.classList.add("portrait");
    else if (bench.dataset.portrait === "off") bench.classList.remove("portrait");
    else bench.classList.toggle("portrait", media.matches);
    for (const button of bench.querySelectorAll<HTMLButtonElement>("[data-portrait-toggle]")) {
      button.setAttribute("aria-pressed", String(bench.classList.contains("portrait")));
    }
  };
  media.addEventListener("change", apply);
  bench.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-portrait-toggle]") : null;
    if (!(button instanceof HTMLButtonElement)) return;
    const next = !bench.classList.contains("portrait");
    bench.dataset.portrait = next ? "on" : "off";
    apply();
  });
  apply();
}

function portraitToggle(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "stage-btn";
  button.dataset.portraitToggle = "true";
  button.textContent = "Portrait";
  button.title = "Tall stage with the controls underneath";
  return button;
}

function naturalSize(media: HTMLElement): { width: number; height: number } {
  if (media instanceof HTMLCanvasElement) return { width: media.width, height: media.height };
  if (media instanceof HTMLImageElement) return { width: media.naturalWidth, height: media.naturalHeight };
  if (media instanceof HTMLVideoElement) return { width: media.videoWidth, height: media.videoHeight };
  return { width: 0, height: 0 };
}

function mountViewport(stage: HTMLElement, media: HTMLElement, bench: HTMLElement | null): void {
  const frame = document.createElement("div");
  frame.className = "view-frame";
  frame.tabIndex = 0;
  frame.setAttribute("aria-label", "Editing view. Scroll or pinch to zoom. Drag to pan, or hold Space.");
  const scaler = document.createElement("div");
  scaler.className = "view-scaler";
  media.before(frame);
  scaler.append(media);
  frame.append(scaler);

  const bar = document.createElement("div");
  bar.className = "stage-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "View");
  const fit = button("Fit", "Fit the frame");
  const actual = button("100%", "Actual pixels");
  const out = button("−", "Zoom out");
  const read = document.createElement("span");
  read.className = "zoom-read";
  read.textContent = "Fit";
  const inn = button("+", "Zoom in");
  const pan = button("Pan", "Drag to move the view. Hold Space while drawing.");
  pan.setAttribute("aria-pressed", "false");
  bar.append(fit, actual, out, read, inn, pan, portraitToggle());
  stage.append(bar);
  stage.classList.add("has-view");
  if (bench) bindPortrait(bench);

  let mode: "fit" | "actual" | "manual" = "fit";
  let manual = 1;
  let hand = false;
  let space = false;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch: { distance: number; scale: number } | null = null;
  let drag: { x: number; y: number; left: number; top: number } | null = null;

  const syncPan = () => {
    const on = hand || space;
    stage.dataset.pan = on ? "true" : "false";
    pan.setAttribute("aria-pressed", String(hand));
    frame.style.cursor = on ? "grab" : "";
  };

  const layout = (scale: number) => {
    const size = naturalSize(media);
    if (!size.width || !size.height || media.hidden) {
      scaler.style.width = "";
      scaler.style.height = "";
      scaler.style.margin = "";
      read.textContent = "Fit";
      return null;
    }
    const width = Math.max(1, size.width * scale);
    const height = Math.max(1, size.height * scale);
    const marginX = Math.max(0, (frame.clientWidth - width) / 2);
    const marginY = Math.max(0, (frame.clientHeight - height) / 2);
    scaler.style.width = `${width}px`;
    scaler.style.height = `${height}px`;
    scaler.style.margin = `${marginY}px ${marginX}px`;
    read.textContent = `${Math.round(scale * 100)}%`;
    return { width, height, marginX, marginY };
  };

  const fitScale = () => {
    const size = naturalSize(media);
    if (!size.width || !size.height) return 1;
    const availW = Math.max(1, frame.clientWidth - 24);
    const availH = Math.max(1, frame.clientHeight - 24);
    return Math.min(availW / size.width, availH / size.height);
  };

  const currentScale = () => (mode === "fit" ? fitScale() : mode === "actual" ? 1 : manual);

  const centerInFrame = () => {
    const size = naturalSize(media);
    const scale = currentScale();
    frame.scrollLeft = 0;
    frame.scrollTop = 0;
    if (!size.width || !size.height) return;
    const width = size.width * scale;
    const height = size.height * scale;
    if (width > frame.clientWidth + 1) frame.scrollLeft = (width - frame.clientWidth) / 2;
    if (height > frame.clientHeight + 1) frame.scrollTop = (height - frame.clientHeight) / 2;
  };

  const apply = () => {
    layout(currentScale());
    if (mode !== "manual") centerInFrame();
    fit.setAttribute("aria-pressed", String(mode === "fit"));
    actual.setAttribute("aria-pressed", String(mode === "actual"));
  };

  const zoomTo = (next: number, clientX: number, clientY: number) => {
    const size = naturalSize(media);
    if (!size.width || !size.height || media.hidden) return;
    const previous = currentScale();
    const scale = Math.min(8, Math.max(0.08, next));
    const rect = frame.getBoundingClientRect();
    const before = layout(previous);
    const anchorX = clientX - rect.left + frame.scrollLeft - (before?.marginX ?? 0);
    const anchorY = clientY - rect.top + frame.scrollTop - (before?.marginY ?? 0);
    mode = "manual";
    manual = scale;
    const after = layout(scale);
    if (!after || previous <= 0) return;
    const ratio = scale / previous;
    frame.scrollLeft = anchorX * ratio + after.marginX - (clientX - rect.left);
    frame.scrollTop = anchorY * ratio + after.marginY - (clientY - rect.top);
    fit.setAttribute("aria-pressed", "false");
    actual.setAttribute("aria-pressed", "false");
  };

  fit.addEventListener("click", () => {
    mode = "fit";
    apply();
  });
  actual.addEventListener("click", () => {
    mode = "actual";
    apply();
  });
  out.addEventListener("click", () => zoomTo(currentScale() / 1.25, frame.clientWidth / 2 + frame.getBoundingClientRect().left, frame.clientHeight / 2 + frame.getBoundingClientRect().top));
  inn.addEventListener("click", () => zoomTo(currentScale() * 1.25, frame.clientWidth / 2 + frame.getBoundingClientRect().left, frame.clientHeight / 2 + frame.getBoundingClientRect().top));
  pan.addEventListener("click", () => {
    hand = !hand;
    syncPan();
  });

  frame.addEventListener(
    "wheel",
    (event) => {
      if (media.hidden) return;
      event.preventDefault();
      zoomTo(currentScale() * (event.deltaY < 0 ? 1.1 : 1 / 1.1), event.clientX, event.clientY);
    },
    { passive: false },
  );

  const canDrag = (event: PointerEvent) => {
    if (media.hidden) return false;
    if (event.button === 1) return true;
    if (hand || space) return true;
    if (media instanceof HTMLVideoElement) return false;
    if (media.classList.contains("draw")) return false;
    return event.button === 0;
  };

  frame.addEventListener("pointerdown", (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      if (!a || !b) return;
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: currentScale() };
      drag = null;
      return;
    }
    if (!canDrag(event)) return;
    drag = { x: event.clientX, y: event.clientY, left: frame.scrollLeft, top: frame.scrollTop };
    frame.setPointerCapture(event.pointerId);
    frame.style.cursor = "grabbing";
  });
  frame.addEventListener("pointermove", (event) => {
    if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      if (!a || !b) return;
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomTo(pinch.scale * (distance / pinch.distance), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    if (!drag) return;
    frame.scrollLeft = drag.left - (event.clientX - drag.x);
    frame.scrollTop = drag.top - (event.clientY - drag.y);
  });
  const endPointer = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    drag = null;
    syncPan();
  };
  frame.addEventListener("pointerup", endPointer);
  frame.addEventListener("pointercancel", endPointer);

  frame.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 120 : 48;
    if (event.key === "ArrowLeft") frame.scrollLeft -= step;
    else if (event.key === "ArrowRight") frame.scrollLeft += step;
    else if (event.key === "ArrowUp") frame.scrollTop -= step;
    else if (event.key === "ArrowDown") frame.scrollTop += step;
    else return;
    event.preventDefault();
  });

  window.addEventListener("keydown", (event) => {
    if (event.code !== "Space" || event.repeat || isTyping(event.target)) return;
    space = true;
    syncPan();
    event.preventDefault();
  });
  window.addEventListener("keyup", (event) => {
    if (event.code !== "Space") return;
    space = false;
    syncPan();
  });

  const watch = new ResizeObserver(() => {
    if (mode === "fit") apply();
    else layout(currentScale());
  });
  watch.observe(frame);
  const mutations = new MutationObserver(() => apply());
  mutations.observe(media, { attributes: true, attributeFilter: ["width", "height", "hidden", "src"] });
  media.addEventListener("load", apply);
  media.addEventListener("loadedmetadata", apply);
  apply();
  syncPan();
}

function button(label: string, title: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "stage-btn";
  element.textContent = label;
  element.title = title;
  if (label === "−" || label === "+") element.setAttribute("aria-label", title);
  return element;
}

function mountPlainBar(stage: HTMLElement, bench: HTMLElement | null): void {
  const bar = document.createElement("div");
  bar.className = "stage-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "View");
  bar.append(portraitToggle());
  stage.append(bar);
  stage.classList.add("has-bar");
  if (bench) bindPortrait(bench);
}

/** Fit, 100%, zoom, pan, and a tall portrait layout for every editing stage. */
export function attachViewports(root: ParentNode): void {
  const bench = root.querySelector(".bench");
  const benchEl = bench instanceof HTMLElement ? bench : null;
  let visual = false;
  for (const stage of root.querySelectorAll(".stage")) {
    if (!(stage instanceof HTMLElement) || stage.classList.contains("paper")) continue;
    const media = stage.querySelector("canvas:not(.wave), img, video");
    if (!(media instanceof HTMLElement)) continue;
    mountViewport(stage, media, benchEl);
    visual = true;
  }
  if (visual) return;
  for (const stage of root.querySelectorAll(".stage")) {
    if (stage instanceof HTMLElement) mountPlainBar(stage, benchEl);
  }
}
