// the storage editor: a junk list and a save list of storages (filled in order), then every item marked junk, save or
// ignore. nucleus loot comes prefilled, custom items are typed in
const { LIMITS, NUCLEUS_LOOT, CATEGORIES } = require("./deposit");

const PANEL_W = 900;
const PAD = 20;
const HEADER_H = 64;
const TOP_GAP = 8;
const ROW_H = 44;
const SECTION_H = 44;
const EMPTY_H = 56;
const MAX_TEXT = 48;
const SCROLL_STEP = 80;
const TEXT = "BODY_MEDIUM";
const SMALL = "LABEL_LARGE";

// storage rows: order badge, ender chest / backpack pill, page or slot stepper
const BADGE_X = 36;
const WHERE = { x: 58, w: 236 };
const NUM = { x: 314, w: 136 };
// item rows: name (or text field), junk / save / ignore pill
const ITEM = { x: 20, w: 420, hint: "item name or skyblock id, e.g. Sludge Juice" };
const NAME_X = 34;
const CAT = { x: 470, w: 330 };

const WHERE_LABELS = { ec: "Ender Chest", bp: "Backpack" };
const CAT_LABELS = { junk: "Junk", save: "Save", ignore: "Ignore" };
const SECTIONS = { junk: "Junk Storages", save: "Save Storages", loot: "Nucleus Loot", custom: "Custom Items" };
const ADD_STORAGE = { junk: "+ Add junk storage", save: "+ Add save storage" };

const KEY_ESCAPE = 256;
const KEY_ENTER = 257;
const KEY_TAB = 258;
const KEY_BACKSPACE = 259;
const KEY_KP_ENTER = 335;
const MOD_SHIFT = 1;
const MOD_CTRL = 2;

// store: { state() -> { junk: [{ where, n }], save: [...], presets: { name: cat }, custom: [{ item, cat }], collapsed: {} }
// (edited in place), save(), subtitle() -> { text, warn } }
module.exports = function createDepositEditor(store) {
  let colors = null;
  let focus = null;
  let scrollY = 0;
  let layout = null;
  let rows = [];
  let panel = null;
  const st = () => store.state();
  const custom = () => st().custom;
  const collapsed = (key) => !!st().collapsed[key];
  const presetCat = (name) => (CATEGORIES.includes(st().presets[name]) ? st().presets[name] : "ignore");

  // createColor is only safe once rendering is up, so the palette is built on first draw
  function palette() {
    if (colors) return colors;
    const c = render.createColor;
    colors = {
      dim: c(0, 0, 0, 150),
      panel: c(22, 24, 29, 245),
      border: c(255, 255, 255, 18),
      section: c(27, 30, 37, 255),
      row: c(31, 34, 41, 255),
      rowHover: c(38, 42, 51, 255),
      field: c(16, 18, 23, 255),
      accent: c(91, 140, 255, 255),
      accentSoft: c(91, 140, 255, 60),
      ec: c(170, 110, 255, 255),
      ecSoft: c(170, 110, 255, 70),
      bp: c(240, 170, 70, 255),
      bpSoft: c(240, 170, 70, 70),
      junk: c(235, 100, 80, 255),
      junkSoft: c(235, 100, 80, 70),
      save: c(90, 200, 120, 255),
      saveSoft: c(90, 200, 120, 70),
      ignore: c(170, 176, 190, 255),
      ignoreSoft: c(255, 255, 255, 22),
      text: c(230, 232, 238, 255),
      muted: c(138, 144, 160, 255),
      faint: c(80, 86, 100, 255),
      danger: c(229, 72, 77, 255),
      warn: c(240, 180, 80, 255),
    };
    return colors;
  }

  function countIn(cat) {
    return NUCLEUS_LOOT.filter((name) => presetCat(name) === cat).length
      + custom().filter((r) => r.cat === cat && r.item.trim()).length;
  }

  function buildRows() {
    const out = [];
    for (const list of ["junk", "save"]) {
      const n = st()[list].length;
      out.push({ kind: "section", key: list, h: SECTION_H, summary: `${n} storage${n === 1 ? "" : "s"}, ${countIn(list)} item${countIn(list) === 1 ? "" : "s"}` });
      if (collapsed(list)) continue;
      st()[list].forEach((s, index) => out.push({ kind: "storage", list, index, h: ROW_H }));
      out.push({ kind: "addStorage", list, h: ROW_H });
    }
    const marked = NUCLEUS_LOOT.filter((name) => presetCat(name) !== "ignore").length;
    out.push({ kind: "section", key: "loot", h: SECTION_H, summary: `${marked}/${NUCLEUS_LOOT.length} junk or save` });
    if (!collapsed("loot")) for (const name of NUCLEUS_LOOT) out.push({ kind: "preset", name, h: ROW_H });
    out.push({ kind: "section", key: "custom", h: SECTION_H, summary: `${custom().length} added` });
    if (!collapsed("custom")) {
      if (!custom().length) out.push({ kind: "empty", h: EMPTY_H });
      custom().forEach((r, index) => out.push({ kind: "item", index, h: ROW_H }));
      out.push({ kind: "add", h: ROW_H });
    }
    let y = 0;
    for (const row of out) {
      row.top = y;
      y += row.h;
    }
    return { list: out, height: y };
  }

  function computeLayout(contentH) {
    const x0 = Math.round((panel.width() - PANEL_W) / 2);
    const maxViewH = panel.height() - 120 - HEADER_H - TOP_GAP - PAD;
    const viewH = Math.max(ROW_H * 3, Math.min(contentH, maxViewH));
    const h = HEADER_H + TOP_GAP + viewH + PAD;
    const y0 = Math.round((panel.height() - h) / 2);
    return {
      x0, y0, h, viewH, contentH,
      listY: y0 + HEADER_H + TOP_GAP,
      doneBtn: { x: x0 + PANEL_W - PAD - 110, y: y0 + 16, w: 110, h: 32 },
    };
  }

  const maxScroll = () => (layout ? Math.max(0, layout.contentH - layout.viewH) : 0);
  const clampScroll = () => { scrollY = Math.max(0, Math.min(scrollY, maxScroll())); };
  const rowScreenY = (row) => layout.listY + row.top - scrollY;
  const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  const inView = (y) => y >= layout.listY && y <= layout.listY + layout.viewH;
  const centeredTextY = (y, h, size = TEXT) => y + (h - render.getTextHeight(size)) / 2;

  function rowVisible(row) {
    const y = rowScreenY(row);
    return y + row.h > layout.listY && y < layout.listY + layout.viewH;
  }

  const itemRect = (y) => ({ x: layout.x0 + ITEM.x, y: y + 6, w: ITEM.w, h: ROW_H - 12 });
  const deleteRect = (y) => ({ x: layout.x0 + PANEL_W - PAD - 28, y: y + (ROW_H - 28) / 2, w: 28, h: 28 });
  // a pill split into equal parts, one per option
  function partRect(y, area, options, option) {
    const w = area.w / options.length;
    return { x: layout.x0 + area.x + w * options.indexOf(option), y: y + 6, w, h: ROW_H - 12 };
  }
  function numRects(y) {
    const box = { x: layout.x0 + NUM.x, y: y + 6, w: NUM.w, h: ROW_H - 12 };
    const btn = box.h;
    return { box, minus: { x: box.x, y: box.y, w: btn, h: btn }, plus: { x: box.x + box.w - btn, y: box.y, w: btn, h: btn } };
  }

  // focused fields show the end of the text so the caret stays visible
  function tailToWidth(text, maxW) {
    let shown = text;
    while (shown.length > 0 && render.getTextWidth(shown, TEXT) > maxW) shown = shown.slice(1);
    return shown;
  }

  function drawRowBackground(y, h, mouseX, mouseY, base) {
    const c = palette();
    const r = { x: layout.x0 + 10, y: y + 2, w: PANEL_W - 20, h: h - 4 };
    const hovered = inside(r, mouseX, mouseY) && inView(mouseY);
    render.drawRectRounded(r.x, r.y, r.w, r.h, hovered ? c.rowHover : base, 6);
  }

  function drawChevron(cx, cy, open, color) {
    if (open) {
      render.drawLine(cx - 5, cy - 3, cx, cy + 3, 2, color);
      render.drawLine(cx, cy + 3, cx + 5, cy - 3, 2, color);
    } else {
      render.drawLine(cx - 3, cy - 5, cx + 3, cy, 2, color);
      render.drawLine(cx + 3, cy, cx - 3, cy + 5, 2, color);
    }
  }

  function drawDelete(y, mouseX, mouseY) {
    const c = palette();
    const del = deleteRect(y);
    const hovered = inside(del, mouseX, mouseY) && inView(mouseY);
    if (hovered) render.drawRectRounded(del.x, del.y, del.w, del.h, c.section, 5);
    const color = hovered ? c.danger : c.muted;
    render.drawLine(del.x + 9, del.y + 9, del.x + 19, del.y + 19, 2, color);
    render.drawLine(del.x + 19, del.y + 9, del.x + 9, del.y + 19, 2, color);
  }

  // options: their keys; labels and colours by key (c[key], c[key + "Soft"])
  function drawPill(y, area, options, labels, value, mouseX, mouseY) {
    const c = palette();
    const pill = { x: layout.x0 + area.x, y: y + 6, w: area.w, h: ROW_H - 12 };
    render.drawRectRounded(pill.x, pill.y, pill.w, pill.h, c.field, pill.h / 2);
    for (const option of options) {
      const part = partRect(y, area, options, option);
      const on = value === option;
      const hovered = !on && inside(part, mouseX, mouseY) && inView(mouseY);
      if (on) render.drawRectRounded(part.x + 3, part.y + 3, part.w - 6, part.h - 6, c[option + "Soft"], (part.h - 6) / 2);
      render.drawTextCenteredXY(labels[option], part.x + part.w / 2, part.y + part.h / 2, SMALL, on ? c[option] : hovered ? c.text : c.muted);
    }
  }

  function drawStepButton(r, plus, enabled, mouseX, mouseY) {
    const c = palette();
    const hovered = enabled && inside(r, mouseX, mouseY) && inView(mouseY);
    if (hovered) render.drawRectRounded(r.x + 2, r.y + 2, r.w - 4, r.h - 4, c.section, 5);
    const color = !enabled ? c.faint : hovered ? c.text : c.muted;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    render.drawLine(cx - 5, cy, cx + 5, cy, 2, color);
    if (plus) render.drawLine(cx, cy - 5, cx, cy + 5, 2, color);
  }

  function drawSection(row, y, mouseX, mouseY) {
    const c = palette();
    drawRowBackground(y, row.h, mouseX, mouseY, c.section);
    drawChevron(layout.x0 + 34, y + row.h / 2, !collapsed(row.key), c.text);
    const title = SECTIONS[row.key];
    render.drawText(title, layout.x0 + 52, centeredTextY(y, row.h, "BODY_LARGE"), "BODY_LARGE", c[row.key] || c.text);
    render.drawTextRight(row.summary, layout.x0 + PANEL_W - PAD - 14, centeredTextY(y, row.h, SMALL), SMALL, c.muted);
  }

  function drawStorage(row, y, mouseX, mouseY) {
    const c = palette();
    const s = st()[row.list][row.index];
    drawRowBackground(y, row.h, mouseX, mouseY, c.row);
    // fill order: the first storage takes items until it's full, then the next
    render.drawTextCenteredXY(String(row.index + 1), layout.x0 + BADGE_X, y + row.h / 2, SMALL, c.muted);
    drawPill(y, WHERE, ["ec", "bp"], WHERE_LABELS, s.where, mouseX, mouseY);
    const { box, minus, plus } = numRects(y);
    render.drawRectRounded(box.x, box.y, box.w, box.h, c.field, 5);
    drawStepButton(minus, false, s.n > 1, mouseX, mouseY);
    drawStepButton(plus, true, s.n < LIMITS[s.where], mouseX, mouseY);
    render.drawTextCenteredXY(`/${s.where} ${s.n}`, box.x + box.w / 2, box.y + box.h / 2, TEXT, c[s.where]);
    if (row.index === 0 && st()[row.list].length > 1) {
      render.drawText("fills first", layout.x0 + NUM.x + NUM.w + 16, centeredTextY(y, ROW_H, SMALL), SMALL, c.faint);
    }
    drawDelete(y, mouseX, mouseY);
  }

  function drawDashed(row, y, mouseX, mouseY, label) {
    const c = palette();
    const r = { x: layout.x0 + 10, y: y + 2, w: PANEL_W - 20, h: row.h - 4 };
    const hovered = inside(r, mouseX, mouseY) && inView(mouseY);
    render.drawHollowRectRounded(r.x, r.y, r.w, r.h, 1.5, hovered ? c.accent : c.faint, 6);
    render.drawTextCenteredXY(label, r.x + r.w / 2, r.y + r.h / 2, TEXT, hovered ? c.text : c.muted);
  }

  function drawPreset(row, y, mouseX, mouseY) {
    const c = palette();
    const cat = presetCat(row.name);
    drawRowBackground(y, row.h, mouseX, mouseY, c.row);
    render.drawText(render.trimToWidth(row.name, CAT.x - NAME_X - 20, TEXT), layout.x0 + NAME_X, centeredTextY(y, ROW_H), TEXT, cat === "ignore" ? c.muted : c.text);
    drawPill(y, CAT, CATEGORIES, CAT_LABELS, cat, mouseX, mouseY);
  }

  function drawItemField(index, y) {
    const c = palette();
    const r = itemRect(y);
    const focused = focus && focus.index === index;
    const value = custom()[index].item;
    render.drawRectRounded(r.x, r.y, r.w, r.h, c.field, 5);
    if (focused) render.drawHollowRectRounded(r.x, r.y, r.w, r.h, 1.5, c.accent, 5);
    const textX = r.x + 10;
    const textY = centeredTextY(r.y, r.h);
    const maxW = r.w - 20;
    if (value === "" && !focused) {
      render.drawText(ITEM.hint, textX, textY, TEXT, c.faint);
      return;
    }
    const shown = focused ? tailToWidth(value, maxW - 4) : render.trimToWidth(value, maxW, TEXT);
    render.drawText(shown, textX, textY, TEXT, c.text);
    if (focused && Date.now() % 1000 < 550) {
      const caretX = textX + render.getTextWidth(shown, TEXT) + 1;
      render.drawLine(caretX, r.y + 7, caretX, r.y + r.h - 7, 1.5, c.text);
    }
  }

  function drawItem(row, y, mouseX, mouseY) {
    const c = palette();
    drawRowBackground(y, row.h, mouseX, mouseY, c.row);
    drawItemField(row.index, y);
    drawPill(y, CAT, CATEGORIES, CAT_LABELS, custom()[row.index].cat, mouseX, mouseY);
    drawDelete(y, mouseX, mouseY);
  }

  function drawEmpty(row, y) {
    const c = palette();
    render.drawTextCenteredXY("Anything that isn't nucleus loot: add it here and mark it junk or save", layout.x0 + PANEL_W / 2, y + row.h / 2, SMALL, c.faint);
  }

  const DRAW = {
    section: drawSection,
    storage: drawStorage,
    addStorage: (row, y, mx, my) => drawDashed(row, y, mx, my, ADD_STORAGE[row.list]),
    preset: drawPreset,
    item: drawItem,
    empty: drawEmpty,
    add: (row, y, mx, my) => drawDashed(row, y, mx, my, "+ Add item"),
  };

  function draw(mouseX, mouseY) {
    const c = palette();
    const built = buildRows();
    rows = built.list;
    layout = computeLayout(built.height);
    clampScroll();
    const { x0, y0, h } = layout;

    render.drawRect(0, 0, panel.width(), panel.height(), c.dim);
    render.drawRectRounded(x0, y0, PANEL_W, h, c.panel, 10);
    render.drawHollowRectRounded(x0, y0, PANEL_W, h, 1, c.border, 10);
    render.drawText("Storage", x0 + PAD, centeredTextY(y0, HEADER_H, "HEADING_SMALL"), "HEADING_SMALL", c.text);
    const sub = store.subtitle();
    render.drawText(render.trimToWidth(sub.text, PANEL_W - 110 - 3 * PAD - 100, SMALL), x0 + PAD + 100, centeredTextY(y0, HEADER_H, SMALL), SMALL, sub.warn ? c.warn : c.muted);
    const done = layout.doneBtn;
    render.drawRectRounded(done.x, done.y, done.w, done.h, inside(done, mouseX, mouseY) ? c.accent : c.accentSoft, 6);
    render.drawTextCenteredXY("Done", done.x + done.w / 2, done.y + done.h / 2, TEXT, c.text);

    render.pushScissor(x0, layout.listY, PANEL_W, layout.viewH);
    for (const row of rows) {
      if (rowVisible(row)) DRAW[row.kind](row, rowScreenY(row), mouseX, mouseY);
    }
    render.popScissor();

    if (maxScroll() > 0) {
      const thumbH = Math.max(28, (layout.viewH * layout.viewH) / layout.contentH);
      const thumbY = layout.listY + ((layout.viewH - thumbH) * scrollY) / maxScroll();
      render.drawRectRounded(x0 + PANEL_W - 7, thumbY, 4, thumbH, c.muted, 2);
    }
  }

  function commitFocus() {
    if (!focus) return;
    const r = custom()[focus.index];
    if (r) r.item = r.item.trim();
    focus = null;
    store.save();
  }

  function setNumber(s, n) {
    s.n = Math.max(1, Math.min(LIMITS[s.where], n));
    store.save();
  }

  // a new storage starts one past the last, so ec 6 then ec 7 is one click
  function addStorage(list) {
    const items = st()[list];
    const last = items[items.length - 1];
    const s = last ? { where: last.where, n: last.n } : { where: "ec", n: 1 };
    items.push(s);
    setNumber(s, s.n + (last ? 1 : 0));
  }

  function addItem() {
    commitFocus();
    const last = custom()[custom().length - 1];
    custom().push({ item: "", cat: last ? last.cat : "junk" });
    focus = { index: custom().length - 1 };
    store.save();
    scrollY = Number.MAX_SAFE_INTEGER;
  }

  function removeItem(index) {
    custom().splice(index, 1);
    if (focus && focus.index === index) focus = null;
    else if (focus && focus.index > index) focus.index--;
    store.save();
  }

  function scrollToItem(index) {
    const row = rows.find((x) => x.kind === "item" && x.index === index);
    if (!row) return;
    if (row.top < scrollY) scrollY = row.top;
    if (row.top + row.h > scrollY + layout.viewH) scrollY = row.top + row.h - layout.viewH;
    clampScroll();
  }

  // the junk / save / ignore pill on an item row; true when the click landed on it
  function clickCategory(top, x, y, set) {
    for (const cat of CATEGORIES) {
      if (inside(partRect(top, CAT, CATEGORIES, cat), x, y)) {
        set(cat);
        store.save();
        return true;
      }
    }
    return false;
  }

  function clickStorageRow(row, x, y) {
    const top = rowScreenY(row);
    const s = st()[row.list][row.index];
    for (const where of ["ec", "bp"]) {
      if (inside(partRect(top, WHERE, ["ec", "bp"], where), x, y)) {
        s.where = where;
        // a backpack slot past 9 has no ender chest page to land on
        return setNumber(s, s.n);
      }
    }
    const num = numRects(top);
    if (inside(num.minus, x, y)) return setNumber(s, s.n - 1);
    if (inside(num.plus, x, y)) return setNumber(s, s.n + 1);
    if (inside(deleteRect(top), x, y)) {
      st()[row.list].splice(row.index, 1);
      store.save();
    }
  }

  function clickItemRow(row, x, y) {
    const top = rowScreenY(row);
    if (inside(itemRect(top), x, y)) {
      if (focus && focus.index !== row.index) commitFocus();
      focus = { index: row.index };
      return;
    }
    commitFocus();
    const r = custom()[row.index];
    if (clickCategory(top, x, y, (cat) => { r.cat = cat; })) return;
    if (inside(deleteRect(top), x, y)) removeItem(row.index);
  }

  function rowAt(y) {
    if (!inView(y)) return null;
    return rows.find((r) => {
      const top = rowScreenY(r);
      return y >= top && y < top + r.h;
    }) || null;
  }

  function click(x, y, button) {
    if (!layout || button !== 0) return true;
    if (inside(layout.doneBtn, x, y)) {
      panel.close();
      return true;
    }
    const row = rowAt(y);
    if (row && row.kind === "item") return clickItemRow(row, x, y), true;
    commitFocus();
    if (!row) return true;
    switch (row.kind) {
      case "section":
        st().collapsed[row.key] = !collapsed(row.key);
        store.save();
        break;
      case "storage":
        clickStorageRow(row, x, y);
        break;
      case "addStorage":
        addStorage(row.list);
        break;
      case "preset":
        clickCategory(rowScreenY(row), x, y, (cat) => { st().presets[row.name] = cat; });
        break;
      case "add":
        addItem();
        break;
    }
    return true;
  }

  // scrolling over a page/slot box steps it instead of the list
  function scroll(x, y, vertical) {
    const row = layout && rowAt(y);
    if (row && row.kind === "storage" && inside(numRects(rowScreenY(row)).box, x, y)) {
      const s = st()[row.list][row.index];
      setNumber(s, s.n + Math.sign(vertical));
      return true;
    }
    scrollY -= Math.sign(vertical) * SCROLL_STEP;
    clampScroll();
    return true;
  }

  function key(keyCode, scanCode, modifiers) {
    if (!focus) return false;
    const r = custom()[focus.index];
    switch (keyCode) {
      case KEY_ESCAPE:
        commitFocus();
        return true;
      case KEY_BACKSPACE:
        r.item = modifiers & MOD_CTRL ? "" : r.item.slice(0, -1);
        return true;
      case KEY_ENTER:
      case KEY_KP_ENTER:
      case KEY_TAB: {
        const index = focus.index + ((modifiers & MOD_SHIFT) !== 0 ? -1 : 1);
        commitFocus();
        if (index >= 0 && index < custom().length) {
          focus = { index };
          scrollToItem(index);
        }
        return true;
      }
      default:
        return false;
    }
  }

  function typed(ch) {
    if (!focus || ch < " ") return !!focus;
    const r = custom()[focus.index];
    if (r.item.length < MAX_TEXT) r.item += ch;
    return true;
  }

  panel = gui.panel({
    onDraw: draw,
    onClick: click,
    onScroll: scroll,
    onKey: key,
    onChar: typed,
    onClose: commitFocus,
  });

  const open = () => {
    focus = null;
    scrollY = 0;
    panel.open();
  };
  open.isOpen = () => panel.isOpen();
  return open;
};
