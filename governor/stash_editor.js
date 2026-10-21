// the stash list as a table: item, ender chest or backpack, page or slot number. nucleus loot comes prefilled (tick
// what to stash), custom rows are typed in; an item listed twice goes to its second storage once the first is full
const { LIMITS, NUCLEUS_LOOT } = require("./stash");

const PANEL_W = 900;
const PAD = 20;
const HEADER_H = 64;
const COLS_H = 30;
const ROW_H = 44;
const EMPTY_H = 64;
const SECTION_H = 44;
const CHECK = 22;
const SECTIONS = { loot: "Nucleus Loot", custom: "Custom" };
const MAX_TEXT = 48;
const SCROLL_STEP = 80;
const TEXT = "BODY_MEDIUM";
const SMALL = "LABEL_LARGE";

const NAME_X = 58;
const ITEM = { x: 20, w: 380, hint: ["e.g. Helix Fossil", "e.g. Gemstone Mixture", "item name or skyblock id"] };
const WHERE = { x: 420, w: 236 };
const NUM = { x: 676, w: 136 };
const WHERE_LABELS = { ec: "Ender Chest", bp: "Backpack" };
const NUM_LABELS = { ec: "page", bp: "slot" };

const KEY_ESCAPE = 256;
const KEY_ENTER = 257;
const KEY_TAB = 258;
const KEY_BACKSPACE = 259;
const KEY_KP_ENTER = 335;
const MOD_SHIFT = 1;
const MOD_CTRL = 2;

// store: { state() -> { presets: { name: { on, where, n } }, custom: [{ item, where: "ec"|"bp", n }], collapsed: {} }
// (edited in place), save(), subtitle() -> { text, warn } }
module.exports = function createStashEditor(store) {
  let colors = null;
  let focus = null;
  let scrollY = 0;
  let layout = null;
  let rows = [];
  let panel = null;
  const list = () => store.state().custom;
  const collapsed = (key) => !!store.state().collapsed[key];
  function preset(name) {
    const presets = store.state().presets;
    if (!presets[name]) presets[name] = { on: false, where: "ec", n: 1 };
    return presets[name];
  }
  // preset rows and custom rows draw the storage controls from the same { where, n } record
  const record = (row) => (row.kind === "preset" ? preset(row.name) : list()[row.index]);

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
      text: c(230, 232, 238, 255),
      muted: c(138, 144, 160, 255),
      faint: c(80, 86, 100, 255),
      danger: c(229, 72, 77, 255),
      warn: c(240, 180, 80, 255),
    };
    return colors;
  }

  function buildRows() {
    const out = [];
    const on = NUCLEUS_LOOT.filter((name) => preset(name).on).length;
    out.push({ kind: "section", key: "loot", h: SECTION_H, summary: `${on}/${NUCLEUS_LOOT.length} stashed` });
    if (!collapsed("loot")) for (const name of NUCLEUS_LOOT) out.push({ kind: "preset", name, h: ROW_H });
    out.push({ kind: "section", key: "custom", h: SECTION_H, summary: `${list().length} added` });
    if (!collapsed("custom")) {
      if (!list().length) out.push({ kind: "empty", h: EMPTY_H });
      list().forEach((r, index) => out.push({ kind: "item", index, h: ROW_H }));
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
    const maxViewH = panel.height() - 120 - HEADER_H - COLS_H - PAD;
    const viewH = Math.max(ROW_H * 3, Math.min(contentH, maxViewH));
    const h = HEADER_H + COLS_H + viewH + PAD;
    const y0 = Math.round((panel.height() - h) / 2);
    return {
      x0, y0, h, viewH, contentH,
      listY: y0 + HEADER_H + COLS_H,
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
  // the storage picker is two halves of one pill
  function whereRect(y, where) {
    const half = WHERE.w / 2;
    return { x: layout.x0 + WHERE.x + (where === "bp" ? half : 0), y: y + 6, w: half, h: ROW_H - 12 };
  }
  function numRects(y) {
    const box = { x: layout.x0 + NUM.x, y: y + 6, w: NUM.w, h: ROW_H - 12 };
    const btn = box.h;
    return { box, minus: { x: box.x, y: box.y, w: btn, h: btn }, plus: { x: box.x + box.w - btn, y: box.y, w: btn, h: btn } };
  }
  const checkRect = (y) => ({ x: layout.x0 + ITEM.x + 6, y: y + (ROW_H - CHECK) / 2, w: CHECK, h: CHECK });
  const deleteRect = (y) => ({ x: layout.x0 + PANEL_W - PAD - 28, y: y + (ROW_H - 28) / 2, w: 28, h: 28 });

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

  function drawItemField(index, y) {
    const c = palette();
    const r = itemRect(y);
    const focused = focus && focus.index === index;
    const value = list()[index].item;
    render.drawRectRounded(r.x, r.y, r.w, r.h, c.field, 5);
    if (focused) render.drawHollowRectRounded(r.x, r.y, r.w, r.h, 1.5, c.accent, 5);
    const textX = r.x + 10;
    const textY = centeredTextY(r.y, r.h);
    const maxW = r.w - 20;
    if (value === "" && !focused) {
      render.drawText(ITEM.hint[Math.min(index, ITEM.hint.length - 1)], textX, textY, TEXT, c.faint);
      return;
    }
    const shown = focused ? tailToWidth(value, maxW - 4) : render.trimToWidth(value, maxW, TEXT);
    render.drawText(shown, textX, textY, TEXT, c.text);
    if (focused && Date.now() % 1000 < 550) {
      const caretX = textX + render.getTextWidth(shown, TEXT) + 1;
      render.drawLine(caretX, r.y + 7, caretX, r.y + r.h - 7, 1.5, c.text);
    }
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

  function drawCheckbox(r, on) {
    const c = palette();
    if (on) {
      render.drawRectRounded(r.x, r.y, r.w, r.h, c.accent, 5);
      render.drawLine(r.x + 5, r.y + 11, r.x + 9, r.y + 16, 2.5, c.text);
      render.drawLine(r.x + 9, r.y + 16, r.x + 17, r.y + 6, 2.5, c.text);
    } else {
      render.drawHollowRectRounded(r.x, r.y, r.w, r.h, 1.5, c.muted, 5);
    }
  }

  function drawSection(row, y, mouseX, mouseY) {
    const c = palette();
    drawRowBackground(y, row.h, mouseX, mouseY, c.section);
    drawChevron(layout.x0 + 34, y + row.h / 2, !collapsed(row.key), c.text);
    render.drawText(SECTIONS[row.key], layout.x0 + 52, centeredTextY(y, row.h, "BODY_LARGE"), "BODY_LARGE", c.text);
    render.drawTextRight(row.summary, layout.x0 + PANEL_W - PAD - 14, centeredTextY(y, row.h, SMALL), SMALL, c.muted);
  }

  function drawPreset(row, y, mouseX, mouseY) {
    const c = palette();
    const p = preset(row.name);
    drawRowBackground(y, row.h, mouseX, mouseY, c.row);
    drawCheckbox(checkRect(y), p.on);
    render.drawText(render.trimToWidth(row.name, ITEM.x + ITEM.w - NAME_X, TEXT), layout.x0 + NAME_X, centeredTextY(y, ROW_H), TEXT, p.on ? c.text : c.muted);
    // the storage controls stay clickable while off, so one can be set up before it's ticked
    drawWhere(row, y, mouseX, mouseY, !p.on);
    drawNumber(row, y, mouseX, mouseY, !p.on);
  }

  function drawWhere(row, y, mouseX, mouseY, faded) {
    const c = palette();
    const r = record(row);
    const pill = { x: layout.x0 + WHERE.x, y: y + 6, w: WHERE.w, h: ROW_H - 12 };
    render.drawRectRounded(pill.x, pill.y, pill.w, pill.h, c.field, pill.h / 2);
    for (const where of ["ec", "bp"]) {
      const half = whereRect(y, where);
      const on = r.where === where;
      const hovered = !on && inside(half, mouseX, mouseY) && inView(mouseY);
      if (on) render.drawRectRounded(half.x + 3, half.y + 3, half.w - 6, half.h - 6, c[where + "Soft"], (half.h - 6) / 2);
      render.drawTextCenteredXY(WHERE_LABELS[where], half.x + half.w / 2, half.y + half.h / 2, SMALL, on && !faded ? c[where] : hovered ? c.text : on ? c.muted : c.faint);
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

  function drawNumber(row, y, mouseX, mouseY, faded) {
    const c = palette();
    const r = record(row);
    const { box, minus, plus } = numRects(y);
    render.drawRectRounded(box.x, box.y, box.w, box.h, c.field, 5);
    drawStepButton(minus, false, r.n > 1, mouseX, mouseY);
    drawStepButton(plus, true, r.n < LIMITS[r.where], mouseX, mouseY);
    const label = `/${r.where} ${r.n}`;
    render.drawTextCenteredXY(label, box.x + box.w / 2, box.y + box.h / 2, TEXT, faded ? c.muted : c[r.where]);
  }

  function drawItem(row, y, mouseX, mouseY) {
    const c = palette();
    drawRowBackground(y, row.h, mouseX, mouseY, c.row);
    drawItemField(row.index, y);
    drawWhere(row, y, mouseX, mouseY);
    drawNumber(row, y, mouseX, mouseY);
    const del = deleteRect(y);
    const hovered = inside(del, mouseX, mouseY) && inView(mouseY);
    if (hovered) render.drawRectRounded(del.x, del.y, del.w, del.h, c.section, 5);
    const color = hovered ? c.danger : c.muted;
    render.drawLine(del.x + 9, del.y + 9, del.x + 19, del.y + 19, 2, color);
    render.drawLine(del.x + 19, del.y + 9, del.x + 9, del.y + 19, 2, color);
  }

  function drawEmpty(row, y) {
    const c = palette();
    const cx = layout.x0 + PANEL_W / 2;
    render.drawTextCenteredXY("Nothing to stash yet", cx, y + row.h / 2 - 10, TEXT, c.muted);
    render.drawTextCenteredXY("Add an item, then pick the ender chest page or backpack slot it goes in", cx, y + row.h / 2 + 12, SMALL, c.faint);
  }

  function drawAdd(row, y, mouseX, mouseY) {
    const c = palette();
    const r = { x: layout.x0 + 10, y: y + 2, w: PANEL_W - 20, h: row.h - 4 };
    const hovered = inside(r, mouseX, mouseY) && inView(mouseY);
    render.drawHollowRectRounded(r.x, r.y, r.w, r.h, 1.5, hovered ? c.accent : c.faint, 6);
    render.drawTextCenteredXY("+ Add item", r.x + r.w / 2, r.y + r.h / 2, TEXT, hovered ? c.text : c.muted);
  }

  const DRAW = { section: drawSection, preset: drawPreset, item: drawItem, empty: drawEmpty, add: drawAdd };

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
    render.drawText("Stash Items", x0 + PAD, centeredTextY(y0, HEADER_H, "HEADING_SMALL"), "HEADING_SMALL", c.text);
    const sub = store.subtitle();
    render.drawText(sub.text, x0 + PAD + 190, centeredTextY(y0, HEADER_H, SMALL), SMALL, sub.warn ? c.warn : c.muted);
    const done = layout.doneBtn;
    render.drawRectRounded(done.x, done.y, done.w, done.h, inside(done, mouseX, mouseY) ? c.accent : c.accentSoft, 6);
    render.drawTextCenteredXY("Done", done.x + done.w / 2, done.y + done.h / 2, TEXT, c.text);

    const headY = layout.listY - COLS_H + 6;
    render.drawText("Item", x0 + ITEM.x + 10, headY, SMALL, c.muted);
    render.drawText("Storage", x0 + WHERE.x + 10, headY, SMALL, c.muted);
    render.drawText("Page / slot", x0 + NUM.x + 10, headY, SMALL, c.muted);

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
    const r = list()[focus.index];
    if (r) r.item = r.item.trim();
    focus = null;
    store.save();
  }

  // a new row starts where the last one went, so filling one storage with several items is quick
  function addRow() {
    commitFocus();
    const last = list()[list().length - 1];
    list().push({ item: "", where: last ? last.where : "ec", n: last ? last.n : 1 });
    focus = { index: list().length - 1 };
    store.save();
    scrollY = Number.MAX_SAFE_INTEGER;
  }

  function removeRow(index) {
    list().splice(index, 1);
    if (focus && focus.index === index) focus = null;
    else if (focus && focus.index > index) focus.index--;
    store.save();
  }

  function setNumber(r, n) {
    r.n = Math.max(1, Math.min(LIMITS[r.where], n));
    store.save();
  }

  function scrollToRow(index) {
    const row = rows.find((x) => x.kind === "item" && x.index === index);
    if (!row) return;
    if (row.top < scrollY) scrollY = row.top;
    if (row.top + row.h > scrollY + layout.viewH) scrollY = row.top + row.h - layout.viewH;
    clampScroll();
  }

  function clickItemRow(row, x, y) {
    const top = rowScreenY(row);
    if (inside(itemRect(top), x, y)) {
      if (focus && focus.index !== row.index) commitFocus();
      focus = { index: row.index };
      return;
    }
    commitFocus();
    if (clickStorage(row, top, x, y)) return;
    if (inside(deleteRect(top), x, y)) removeRow(row.index);
  }

  function clickPresetRow(row, x, y) {
    commitFocus();
    const top = rowScreenY(row);
    if (clickStorage(row, top, x, y)) return;
    // anywhere else on the row ticks it, the box is small
    const p = preset(row.name);
    p.on = !p.on;
    store.save();
  }

  // true when the click landed on the storage picker or the page/slot stepper
  function clickStorage(row, top, x, y) {
    const r = record(row);
    for (const where of ["ec", "bp"]) {
      if (inside(whereRect(top, where), x, y)) {
        r.where = where;
        // a backpack slot past 9 has no ender chest page to land on
        setNumber(r, r.n);
        return true;
      }
    }
    const num = numRects(top);
    if (inside(num.minus, x, y)) setNumber(r, r.n - 1);
    else if (inside(num.plus, x, y)) setNumber(r, r.n + 1);
    return inside(num.box, x, y);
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
    if (row && row.kind === "item") clickItemRow(row, x, y);
    else if (row && row.kind === "preset") clickPresetRow(row, x, y);
    else if (row && row.kind === "section") {
      commitFocus();
      store.state().collapsed[row.key] = !collapsed(row.key);
      store.save();
    } else if (row && row.kind === "add") addRow();
    else commitFocus();
    return true;
  }

  // scrolling over a page/slot box steps it instead of the list
  function scroll(x, y, vertical) {
    const row = layout && rowAt(y);
    if (row && (row.kind === "item" || row.kind === "preset") && inside(numRects(rowScreenY(row)).box, x, y)) {
      const r = record(row);
      setNumber(r, r.n + Math.sign(vertical));
      return true;
    }
    scrollY -= Math.sign(vertical) * SCROLL_STEP;
    clampScroll();
    return true;
  }

  function key(keyCode, scanCode, modifiers) {
    if (!focus) return false;
    const r = list()[focus.index];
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
        if (index >= 0 && index < list().length) {
          focus = { index };
          scrollToRow(index);
        }
        return true;
      }
      default:
        return false;
    }
  }

  function typed(ch) {
    if (!focus || ch < " ") return !!focus;
    const r = list()[focus.index];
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

  return () => {
    focus = null;
    scrollY = 0;
    panel.open();
  };
};
