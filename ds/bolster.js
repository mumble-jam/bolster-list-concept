/* Bolster design system 0.1.0: tooltips (data-tip), field formats, forms, the combobox, the address field.
   Styling never needs it. */

/* ── tooltip.js ── */
// Tooltips for anything that carries data-tip="…" (D52): every icon that stands without a label, in a
// control (an icon button) or in content (an icon in a table cell), names itself here.
//   <button class="button" data-icon-only aria-label="Close" data-tip="Close">…svg…</button>
//   <span data-tip="Materials">…svg…</span>
// One tooltip in the top layer, so a card's or a table's overflow never clips it. It shows after a
// short pause under a mouse, at once on keyboard focus, and goes on leave, blur, scroll, a press or
// Escape. It's for sighted pointer and keyboard users: the element keeps its own accessible name
// (aria-label), so the tooltip itself is hidden from screen readers. Touch has no hover: never put
// the only copy of something important in a tooltip.
// A tip with more than words (a colour key, figures) puts it in a <template data-tip-html> inside the element; it's
// shown instead of data-tip, which stays as the text it falls back to (D147):
//   <div class="split-bar" role="img" aria-label="…" data-tip="Labor $4,653 · …"><template data-tip-html><dl class="tip-key">…</dl></template>…</div>
(() => {
  if (window.BolsterTips) return;
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.setAttribute("popover", "manual");
  tip.setAttribute("aria-hidden", "true");
  let on = null, timer = 0;
  const host = () => [...document.querySelectorAll("dialog:modal")].pop() || document.body;
  function place(el) {
    const r = el.getBoundingClientRect(), gap = 6, pad = 8;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let top = r.top - gap - h;
    if (top < pad) top = r.bottom + gap;
    const left = Math.max(pad, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - pad));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }
  function show(el) {
    clearTimeout(timer);
    const text = el.dataset.tip;
    if (!text || !el.isConnected) return;
    on = el;
    // inside a modal sheet the tooltip lives in it, or the sheet would cover it
    if (tip.parentElement !== host()) { if (tip.matches(":popover-open")) tip.hidePopover(); host().append(tip); }
    const rich = el.querySelector(":scope > template[data-tip-html]");
    if (rich) { tip.replaceChildren(rich.content.cloneNode(true)); tip.dataset.rich = ""; } else { tip.textContent = text; delete tip.dataset.rich; }
    // focus can land while another popover is still opening (a page moving focus as its menu opens or closes),
    // and the browser refuses a second one mid-show: then the tip comes a frame later, if it's still wanted
    if (!tip.matches(":popover-open")) {
      try { tip.showPopover(); } catch { requestAnimationFrame(() => { if (on === el && el.isConnected && !tip.matches(":popover-open")) { tip.showPopover(); place(el); } }); return; }
    }
    place(el);
  }
  function hide() {
    clearTimeout(timer);
    on = null;
    if (tip.isConnected && tip.matches(":popover-open")) tip.hidePopover();
  }
  // a control that shows its own label needs no tooltip: only an icon standing alone gets one (the
  // phone's search and Add filter, the Create button folded to its +)
  const labelled = (el) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const p = t.parentElement, b = p.getBoundingClientRect(), cs = getComputedStyle(p);
      if (/[\p{L}\p{N}]/u.test(t.textContent) && !p.closest(".avatar") && b.width > 3 && b.height > 3 && cs.clipPath === "none" && +cs.opacity > 0) return true;
    }
    return false;
  };
  const target = (e) => { const el = e.target.closest?.("[data-tip]"); return el && !labelled(el) ? el : null; };
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const el = target(e);
    if (el === on) return;
    if (!el) return hide();
    clearTimeout(timer);
    timer = setTimeout(() => show(el), on ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--delay-tip")) || 300);
  });
  document.addEventListener("pointerout", (e) => { if (e.pointerType === "mouse" && target(e) && !target(e).contains(e.relatedTarget)) hide(); });
  document.addEventListener("focusin", (e) => { const el = target(e); if (el && el.matches(":focus-visible")) show(el); });
  document.addEventListener("focusout", (e) => { if (target(e) === on) hide(); });
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && on) hide(); });
  addEventListener("scroll", hide, { passive: true, capture: true });
  const mount = () => document.body.append(tip);
  document.body ? mount() : addEventListener("DOMContentLoaded", mount);
  window.BolsterTips = { show, hide };
})();


/* ── field.js ── */
// Field behaviour (D136, D137, I27): what a field does with what's typed. A value is tidied into its format when the
// field is left, never while it's typed (the caret never jumps, a paste is never mangled), and only when it's right:
// a value that isn't stays as typed, for its error to say why (form.js shows it, in these words).
//
//   <input class="input" type="tel" data-format="phone">        US and Canada: (555) 014-2290; +… kept international
//   <input class="input" type="email" data-format="email">      spaces gone, the domain in lower case; checked for its shape
//   <input class="input" data-format="postal">                  US: 78704 or 78704-1234; Canada: K1A 0B1
//   <input class="input" data-format="number" data-numeric inputmode="decimal"
//          [data-decimals="2"] [data-step="0.25"] [data-min="0"] [data-max="…"]>   1,250.5; ↑ and ↓ step it
//   <input class="input" data-format="money" …>                 always two decimals: 1,009.10
//
// The country is the nearest [data-country] (an address, the form, the page: the company's), the US when there's none.
// It decides the phone's and the postal code's shape, and how numbers are grouped (1,250.5 or 1.250,5).
//   BolsterField.check(el)   the message for what's wrong with its value, or ""
//   BolsterField.value(el)   what's stored: +15550142290 for a phone, 1250.5 for a number
window.BolsterField = (() => {
  const NANP = ["US", "CA"];
  const LOCALE = { US: "en-US", CA: "en-CA", GB: "en-GB", IE: "en-IE", AU: "en-AU", DE: "de-DE", FR: "fr-FR", ES: "es-ES", IT: "it-IT", NL: "nl-NL", PL: "pl-PL", PT: "pt-PT", UA: "uk-UA" };
  const countryOf = (el) => (el.closest("[data-country]")?.dataset.country || "US").toUpperCase();
  const localeOf = (el) => LOCALE[countryOf(el)] || `en-${countryOf(el)}`;
  const seps = (loc) => { const p = new Intl.NumberFormat(loc).formatToParts(12345.6); return { group: p.find((x) => x.type === "group")?.value || ",", dec: p.find((x) => x.type === "decimal")?.value || "." }; };
  const label = (el) => (el.labels?.[0] ? [...el.labels[0].childNodes].filter((n) => !n.classList?.contains("field-optional")).map((n) => n.textContent).join("").trim() : "This");

  // ---------- phone ----------
  function phone(el, v) {
    const ext = v.match(/\s*(?:ext\.?|x|#)\s*(\d{1,6})\s*$/i);
    const main = ext ? v.slice(0, ext.index) : v;
    const d = main.replace(/\D/g, ""), plus = main.trim().startsWith("+"), nanp = NANP.includes(countryOf(el));
    const tail = ext ? ` ext. ${ext[1]}` : "";
    const national = (n) => `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`;
    if (plus) {
      if (d.length < 8 || d.length > 15) return { error: "Enter the number with its country code, like +44 20 7946 0958" };
      if (nanp && d.length === 11 && d[0] === "1") return { text: national(d.slice(1)) + tail, stored: `+${d}` };
      return { text: "+" + main.replace(/^\s*\+/, "").replace(/[^\d]+/g, " ").trim() + tail, stored: `+${d}` };
    }
    if (nanp) {
      const n = d.length === 11 && d[0] === "1" ? d.slice(1) : d;
      if (n.length !== 10) return { error: "Enter a 10-digit phone number, like (555) 014-2290, or start with + and the country code" };
      return { text: national(n) + tail, stored: `+1${n}` };
    }
    if (d.length < 6 || d.length > 15) return { error: "Enter a phone number, like +44 20 7946 0958" };
    return { text: main.replace(/[^\d()+]+/g, " ").trim() + tail, stored: d };
  }

  // ---------- email ----------
  function email(el, v) {
    const t = v.replace(/\s+/g, "");
    const at = t.lastIndexOf("@");
    if (at < 1 || !/^[^@]+@[^@]+\.[^@.]{2,}$/.test(t)) return { error: "Enter an email address like name@example.com" };
    return { text: t.slice(0, at + 1) + t.slice(at + 1).toLowerCase(), stored: t.slice(0, at + 1) + t.slice(at + 1).toLowerCase() };
  }

  // ---------- postal code ----------
  function postal(el, v) {
    const c = countryOf(el), t = v.trim().toUpperCase();
    if (c === "US") {
      const d = t.replace(/[\s-]/g, "");
      if (!/^\d{5}(\d{4})?$/.test(d)) return { error: "Enter a 5-digit ZIP code, like 78704" };
      return { text: d.length === 9 ? `${d.slice(0, 5)}-${d.slice(5)}` : d };
    }
    if (c === "CA") {
      const d = t.replace(/\s/g, "");
      if (!/^[A-CEGHJ-NPR-TVXY]\d[A-CEGHJ-NPR-TV-Z]\d[A-CEGHJ-NPR-TV-Z]\d$/.test(d)) return { error: "Enter a postal code like K1A 0B1" };
      return { text: `${d.slice(0, 3)} ${d.slice(3)}` };
    }
    return { text: t.replace(/\s+/g, " ") };
  }

  // ---------- number and money ----------
  function parse(el, v) {
    const { group, dec } = seps(localeOf(el));
    let t = v.replace(/[\s  ]/g, "").replace(/^[$€£]/, "");
    // a group mark has three digits after it, or it isn't one: 12,5 in the US is a mistake, not 125
    const whole = t.split(dec)[0].replace(/^-/, "");
    if (whole.includes(group) && !whole.split(group).every((g, i) => (i ? g.length === 3 : g.length >= 1 && g.length <= 3))) return NaN;
    t = t.split(group).join("");
    if (dec !== ".") t = t.replace(dec, ".");
    return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? +t : NaN;
  }
  function number(el, v, money) {
    const n = parse(el, v), loc = localeOf(el), { dec } = seps(loc);
    if (Number.isNaN(n)) return { error: money ? `Enter an amount, like 1${seps(loc).group}250${dec}00` : `Enter a number, like 12${dec}5` };
    const min = el.dataset.min, max = el.dataset.max;
    if (min !== undefined && n < +min) return { error: `${label(el)} must be ${fmt(el, +min, money)} or more` };
    if (max !== undefined && n > +max) return { error: `${label(el)} must be ${fmt(el, +max, money)} or less` };
    const places = money ? 2 : +(el.dataset.decimals ?? 2);
    const r = Math.round(n * 10 ** places) / 10 ** places;
    return { text: fmt(el, r, money), stored: r };
  }
  const fmt = (el, n, money) => new Intl.NumberFormat(localeOf(el), money ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: +(el.dataset.decimals ?? 2) }).format(n);

  const FORMATS = { phone, email, postal, number: (el, v) => number(el, v, false), money: (el, v) => number(el, v, true) };
  const run = (el) => { const f = FORMATS[el.dataset.format]; const v = el.value; return f && v.trim() ? f(el, v) : null; };
  const check = (el) => run(el)?.error || "";
  const value = (el) => { const r = run(el); return r && !r.error ? r.stored ?? r.text : el.value.trim(); };

  // tidied when left: in the capture phase, so a form checking the same blur sees the tidy value
  document.addEventListener("focusout", (e) => {
    const el = e.target; if (!el.matches?.("input[data-format]")) return;
    const r = run(el);
    if (r && !r.error && r.text !== el.value) { el.value = r.text; el.dispatchEvent(new Event("input", { bubbles: true })); }
  }, true);

  // ↑ and ↓ step a number by its step (Shift: ten steps), held between its min and max
  document.addEventListener("keydown", (e) => {
    const el = e.target;
    if (!el.matches?.('input[data-format="number"], input[data-format="money"]') || el.readOnly || el.disabled) return;
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const step = +(el.dataset.step || 1) * (e.shiftKey ? 10 : 1);
    let n = el.value.trim() ? parse(el, el.value) : 0;
    if (Number.isNaN(n)) return;
    n = Math.round((n + (e.key === "ArrowUp" ? step : -step)) * 1e6) / 1e6;
    if (el.dataset.min !== undefined) n = Math.max(+el.dataset.min, n);
    if (el.dataset.max !== undefined) n = Math.min(+el.dataset.max, n);
    el.value = fmt(el, n, el.dataset.format === "money");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

  return { check, value, countryOf };
})();


/* ── form.js ── */
// Form behaviour (D134, I25): when a form checks, what it says, how it saves and what it asks before losing work.
// Styling never needs it; a form without it is still a working form (the browser's own checks, a plain submit).
// Every form saves the same way (direction A): changes are kept until Save.
//
//   BolsterForm.attach(form, { save, checks })    checking, the summary, the busy Save; `save(values)` returns a promise
//   BolsterForm.track(form, note)                 counts what isn't saved yet into `note` (.form-actions-note), and has
//                                                 the browser ask before a reload or a closed tab loses it
//   BolsterForm.leave(form) → Promise<boolean>     ask before losing changes: Keep editing, Discard, Save
//
// Checks: the platform's (required, type="email", min, max, pattern) in the system's words, a format's (data-format,
// field.js), plus `checks[id](value, form)` returning a message or nothing. A message can be set on the field: data-error-empty, data-error-format.
window.BolsterForm = (() => {
  const fieldsOf = (form) => [...form.elements].filter((el) => el.name && !el.disabled && el.type !== "submit" && el.type !== "button" && el.type !== "hidden");
  const labelOf = (el) => {
    const l = el.labels?.[0] || el.closest("fieldset")?.querySelector("legend");
    return (l ? [...l.childNodes].filter((n) => !(n.classList?.contains("field-optional") || n.classList?.contains("field-required"))).map((n) => n.textContent).join("") : el.name).trim();
  };
  const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
  // a part that holds more than its text (a combobox's chips) says what it holds as el.formValue
  const valueOf = (form, el) => (el.type === "checkbox" ? el.checked : el.type === "radio" ? form.elements[el.name].value : el.formValue ?? el.value);
  const snapshot = (form) => Object.fromEntries(fieldsOf(form).map((el) => [el.name, valueOf(form, el)]));

  // ---------- the words (F-errors): say what to do, in the label's words ----------
  function message(el, form, checks) {
    const v = String(el.formValue ?? el.value).trim(), label = labelOf(el);
    if (el.type === "radio" || el.type === "checkbox") {
      if (el.required && !form.querySelector(`[name="${el.name}"]:checked`)) return el.dataset.errorEmpty || `Choose ${lower(label)}`;
    } else if (el.required && !v) return el.dataset.errorEmpty || (el.tagName === "SELECT" ? `Choose ${lower(label)}` : `Enter ${lower(label)}`);
    // a format's own words (field.js: phone, email, postal code, number, money), by the country it's in
    const f = v && window.BolsterField?.check(el);
    if (f) return el.dataset.errorFormat || f;
    if (v && el.type === "email" && el.validity.typeMismatch) return el.dataset.errorFormat || "Enter an email address like name@example.com";
    if (v && el.validity.patternMismatch) return el.dataset.errorFormat || `${label} isn't in the right format`;
    if (v && el.validity.rangeUnderflow) return `${label} must be ${el.min} or more`;
    if (v && el.validity.rangeOverflow) return `${label} must be ${el.max} or less`;
    return checks?.[el.id]?.(v, form) || "";
  }
  function show(el, text) {
    const id = el.getAttribute("aria-describedby")?.split(/\s+/).find((x) => x.endsWith("-error"));
    const box = (id && document.getElementById(id)) || el.closest(".field")?.querySelector(".field-error");
    const group = el.type === "radio" || el.type === "checkbox" ? el.form.querySelectorAll(`[name="${el.name}"]`) : [el];
    group.forEach((g) => (text ? g.setAttribute("aria-invalid", "true") : g.removeAttribute("aria-invalid")));
    if (box) { box.textContent = text; box.hidden = !text; }
    // the summary follows: a fixed item leaves it, and it goes when nothing's left
    const summary = el.form?.querySelector(".form-summary:not([hidden])");
    const item = summary?.querySelector(`a[href="#${CSS.escape(el.id)}"]`);
    if (item) {
      if (text) item.textContent = text; else item.closest("li").remove();
      const n = summary.querySelectorAll("li").length;
      if (!n) summary.hidden = true;
      else summary.querySelector(".form-summary-title").textContent = `${n === 1 ? "One thing" : `${n} things`} to fix before saving`;
    }
  }

  // ---------- checking and saving (F-check, F-errors, F-save-never-off) ----------
  function attach(form, { save, checks = {} } = {}) {
    form.noValidate = true;
    const touched = new Set();
    let before = null;
    form.addEventListener("focusin", (e) => { if (e.target.name) before = valueOf(form, e.target); });
    // checked when it's left after a change; never before anyone has typed
    form.addEventListener("focusout", (e) => {
      const el = e.target; if (!el.name) return;
      if (valueOf(form, el) !== before || touched.has(el.name)) { touched.add(el.name); show(el, message(el, form, checks)); }
    });
    // once in error, checked as you type: the error clears the moment it's right
    form.addEventListener("input", (e) => { const el = e.target; if (el.getAttribute("aria-invalid") === "true") show(el, message(el, form, checks)); });
    form.addEventListener("change", (e) => { const el = e.target; if (el.type === "radio" || el.type === "checkbox") show(el, message(el, form, checks)); });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const wrong = [];
      for (const el of fieldsOf(form)) { if (wrong.some((w) => w.el.name === el.name)) continue; const m = message(el, form, checks); show(el, m); if (m) wrong.push({ el, m }); }
      const summary = form.querySelector(".form-summary");
      if (wrong.length) {
        const first = wrong[0].el, r = first.getBoundingClientRect();
        const outOfSight = r.top < 0 || r.bottom > innerHeight;
        if (summary && (wrong.length > 1 || outOfSight)) {
          summary.innerHTML = `<p class="form-summary-title">${wrong.length === 1 ? "One thing to fix" : `${wrong.length} things to fix`} before saving</p><ul>${wrong.map((w) => `<li><a href="#${w.el.id}">${w.m}</a></li>`).join("")}</ul>`;
          summary.hidden = false; summary.focus(); summary.scrollIntoView({ block: "nearest" });
        } else { if (summary) summary.hidden = true; first.focus(); }
        return;
      }
      if (summary) summary.hidden = true;
      if (!save) return;
      const btn = e.submitter || form.querySelector('[type="submit"]');
      const label = btn?.textContent;
      if (btn) { btn.setAttribute("aria-busy", "true"); btn.textContent = "Saving…"; }
      try { await save(Object.fromEntries(new FormData(form)), form); form.dispatchEvent(new CustomEvent("form-saved")); }
      catch (err) { form.dispatchEvent(new CustomEvent("form-failed", { detail: err })); }
      finally { if (btn) { btn.removeAttribute("aria-busy"); btn.textContent = label; } }
    });
    // a summary's link puts focus on its field
    form.addEventListener("click", (e) => { const a = e.target.closest(".form-summary a"); if (!a) return; e.preventDefault(); document.getElementById(a.hash.slice(1))?.focus(); });
    return { touched };
  }

  // ---------- what isn't saved yet (F-leave) ----------
  const dirty = new WeakMap();
  function changes(form) { const base = dirty.get(form); const now = snapshot(form); return Object.keys(now).filter((k) => now[k] !== base[k]).length; }
  function track(form, note) {
    dirty.set(form, snapshot(form));
    const update = () => { const n = changes(form); if (note) note.textContent = !n ? "" : n === 1 ? "1 unsaved change" : `${n} unsaved changes`; };
    form.addEventListener("input", update); form.addEventListener("change", update);
    form.addEventListener("form-saved", () => { dirty.set(form, snapshot(form)); update(); });
    addEventListener("beforeunload", (e) => { if (changes(form)) { e.preventDefault(); e.returnValue = ""; } });
    update();
    return { changes: () => changes(form), discard: () => discard(form) };
  }
  function discard(form) {
    const base = dirty.get(form);
    for (const el of fieldsOf(form)) { if (el.type === "checkbox") el.checked = base[el.name]; else if (el.type === "radio") el.checked = el.value === base[el.name]; else if (el.formReset) el.formReset(base[el.name]); else el.value = base[el.name]; show(el, ""); }
    form.dispatchEvent(new Event("change")); // what counts the changes hears it
  }

  // ---------- leaving with changes asks once (F-leave) ----------
  function leave(form) {
    if (!dirty.has(form) || !changes(form)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const d = document.createElement("dialog");
      d.className = "dialog"; d.dataset.size = "sm"; d.setAttribute("aria-labelledby", "form-leave-t");
      d.innerHTML = `<header class="dialog-header"><h2 id="form-leave-t">Save your changes?</h2></header><div class="dialog-body"><p>${changes(form) === 1 ? "One change isn't saved." : `${changes(form)} changes aren't saved.`} Leaving without saving loses them.</p></div><footer class="dialog-footer"><button type="button" class="button" data-variant="ghost" data-act="keep" autofocus>Keep editing</button><button type="button" class="button" data-variant="secondary" data-act="discard">Discard</button><button type="button" class="button" data-act="save">Save</button></footer>`;
      document.body.append(d);
      d.addEventListener("click", (e) => {
        const act = e.target.closest("[data-act]")?.dataset.act; if (!act) return;
        if (act === "discard") discard(form);
        if (act === "save") form.requestSubmit();
        // Discard leaves; Save stays until it's saved (the page leaves on "form-saved"); Keep editing stays
        d.close(); d.remove(); resolve(act === "discard");
      });
      d.addEventListener("cancel", () => { d.remove(); resolve(false); });
      d.showModal();
    });
  }

  return { attach, track, leave, message };
})();


/* ── combobox.js ── */
// Combobox behaviour (D138, I26): type to find a value in a long list, in the field itself. The list narrows as you
// type, its first row ready for Enter; ↑ and ↓ move, Escape puts back what was there, leaving keeps only what was
// picked (or, where free text is allowed, what's typed). Nothing matching offers to add one, at the end (I2): its
// create form opens with what was typed. Several values sit as chips in the field. On phones the field opens the
// picker sheet, its find box on top.
//
//   BolsterCombobox.attach(input, {
//     options,                 // [{ id, label, detail, keywords }], or async (text) => [...] (a lookup service)
//     add,                     // (text) => Promise<option | null>: opens the create form, resolves with what was made
//     noun: ["client", "clients"],
//     free,                    // what's typed stands without a pick (an address's street line)
//     value,                   // what's picked to start with (an array with data-multiple)
//     onPick,                  // (option) => …, after a pick
//   })
// The pick's id goes to a hidden input inside .combobox, if there is one; with data-multiple, the ids joined by commas.
window.BolsterCombobox = (() => {
  const LIMIT = 50;
  const phone = matchMedia("(max-width: 639px)");
  const fold = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const mark = (text, q) => {
    const i = q ? fold(text).indexOf(fold(q)) : -1;
    return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
  };
  // the label's start first, then a word's start, then anywhere in it, then its detail or keywords
  const rank = (o, q) => {
    const l = fold(o.label);
    if (l.startsWith(q)) return 0;
    if (l.split(/[\s,.-]+/).some((w) => w.startsWith(q))) return 1;
    if (l.includes(q)) return 2;
    return fold(`${o.detail || ""} ${o.keywords || ""}`).includes(q) ? 3 : -1;
  };
  const filter = (all, text) => {
    const q = fold(text.trim());
    if (!q) return all;
    return all.map((o) => [o, rank(o, q)]).filter(([, r]) => r >= 0).sort((a, b) => a[1] - b[1]).map(([o]) => o);
  };
  const X = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  const PLUS = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 2.5v9M2.5 7h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  let uid = 0;

  function attach(input, opts = {}) {
    const box = input.closest(".combobox");
    const multiple = box.hasAttribute("data-multiple");
    const lookup = typeof opts.options === "function";
    const [one, many] = opts.noun || [input.dataset.noun || "option", input.dataset.nounPlural || `${input.dataset.noun || "option"}s`];
    const hidden = box.querySelector('input[type="hidden"]');
    const label = (input.labels?.[0] ? [...input.labels[0].childNodes].filter((n) => !n.classList?.contains("field-optional")).map((n) => n.textContent).join("").trim() : one);
    let list = box.querySelector(".combobox-list");
    if (!list) { list = document.createElement("div"); list.className = "combobox-list"; list.setAttribute("role", "listbox"); list.setAttribute("popover", "manual"); box.append(list); }
    if (!list.id) list.id = `combobox-${++uid}-list`;
    list.setAttribute("aria-label", many.charAt(0).toUpperCase() + many.slice(1));
    const live = document.createElement("span");
    live.className = "visually-hidden"; live.setAttribute("aria-live", "polite");
    box.append(live);

    let picked = multiple ? [...(opts.value || [])] : opts.value || null;
    let committed = multiple ? "" : picked?.label ?? input.value;
    let items = [], active = -1, adding = false, seq = 0, sheet = null, find = null;
    // several values: the order the list opened in (the picks first, as the chips run), kept while it's open, so a row
    // never moves under the pointer when it's ticked; and the row to stay on after a tick
    let order = null, hold = null;
    const known = new Map();
    const isPicked = (o) => (multiple ? picked.some((p) => p.id === o.id) : picked?.id === o.id);
    const field = () => (sheet?.open ? find : input);
    const isOpen = () => list.matches(":popover-open") || !!sheet?.open;

    // ---------- the list ----------
    function render(text, results, { loading, error, total = results.length } = {}) {
      const q = text.trim();
      items = results.slice(0, LIMIT);
      const exact = items.some((o) => fold(o.label) === fold(q));
      adding = !!opts.add && !!q && !exact;
      // the typed letters are marked where they matched: in the name, or in the detail only when the name didn't
      const inLabel = (o) => !!q && fold(o.label).includes(fold(q));
      const rows = items.map((o, i) => `<div class="combobox-option" role="option" id="${list.id}-${i}" aria-selected="${isPicked(o)}"><span>${mark(o.label, q)}</span>${o.detail ? `<span class="combobox-option-detail">${mark(o.detail, inLabel(o) ? "" : q)}</span>` : ""}</div>`);
      let status = "";
      if (loading) status = `Searching ${many}…`;
      else if (error) status = `Couldn't search ${many}. Type again to try once more.`;
      else if (q && !items.length) status = lookup && opts.free ? `Nothing found for “${esc(q)}”. Keep what you typed, or add the rest by hand.` : `No ${many} match “${esc(q)}”`;
      else if (total > items.length) status = "";
      list.innerHTML = (status ? `<p class="combobox-status" role="presentation">${status}</p>` : "") + rows.join("")
        + (total > items.length ? `<p class="combobox-status" data-more role="presentation">${items.length} of ${total} shown. Keep typing to narrow them.</p>` : "")
        + (adding ? `<div class="combobox-option combobox-add" role="option" id="${list.id}-add" aria-selected="false">${PLUS}<span>Add new ${esc(one)} “${esc(q)}”</span></div>` : "");
      // the first row is ready for Enter while typing; with nothing typed, the pick (if any) is; after a tick, the same row
      const rowsN = items.length + (adding ? 1 : 0);
      if (hold && hold.i < rowsN) setActive(hold.i, { by: hold.by });
      else setActive(q ? (rowsN ? 0 : -1) : multiple ? -1 : items.findIndex(isPicked));
      hold = null;
      if (!loading) live.textContent = error ? status : q ? `${items.length ? `${total} ${total === 1 ? one : many}` : `No ${many}`}${adding ? `, or add ${one}` : ""}` : "";
      if (list.matches(":popover-open")) place();
    }
    const rowAt = (i) => (i === items.length && adding ? list.querySelector(".combobox-add") : list.querySelector(`[id="${list.id}-${i}"]`));
    // the one highlighted row, where Enter goes, moved by the keys or the pointer alike, so two rows never light up;
    // `by` says how it got there: the keys add the focus ring, as a menu's rows do under the keyboard
    function setActive(i, { scroll = true, by = "auto" } = {}) {
      list.querySelector("[data-active]")?.removeAttribute("data-active");
      active = i;
      const row = i >= 0 ? rowAt(i) : null;
      if (row) { row.dataset.active = by; if (scroll) row.scrollIntoView({ block: "nearest" }); field().setAttribute("aria-activedescendant", row.id); }
      else field().removeAttribute("aria-activedescendant");
    }
    async function update() {
      const text = field().value, my = ++seq;
      if (!lookup) {
        let r = filter(opts.options || [], text);
        // several values, nothing typed: the picks first, in the chips' order, so the ones the field has no room to
        // show are a click away; that order holds until the list closes or something's typed
        if (multiple && !text.trim()) {
          order ||= [...picked.map((p) => r.find((o) => o.id === p.id)).filter(Boolean), ...r.filter((o) => !isPicked(o))];
          r = order;
        } else order = null;
        return render(text, r, { total: r.length });
      }
      if (!text.trim()) { list.innerHTML = ""; items = []; adding = false; active = -1; if (!sheet?.open) close(); return; }
      const slow = setTimeout(() => my === seq && render(text, [], { loading: true }), 150);
      try { const r = await opts.options(text); if (my === seq) render(text, r); }
      catch { if (my === seq) render(text, [], { error: true }); }
      finally { clearTimeout(slow); }
    }

    // ---------- open, place, close ----------
    function place() {
      const r = (multiple ? box : input).getBoundingClientRect(), gap = 4, pad = 8;
      const w = Math.min(Math.max(r.width, 256), innerWidth - 2 * pad);
      list.style.inlineSize = `${w}px`;
      list.style.left = `${Math.min(Math.max(pad, r.left), innerWidth - w - pad)}px`;
      const below = innerHeight - r.bottom, h = list.offsetHeight;
      if (below < h + gap + pad && r.top > below) { list.style.top = "auto"; list.style.bottom = `${innerHeight - r.top + gap}px`; }
      else { list.style.bottom = "auto"; list.style.top = `${r.bottom + gap}px`; }
    }
    function open() {
      if (phone.matches) return openSheet();
      if (lookup && !input.value.trim()) return;
      if (!list.matches(":popover-open")) list.showPopover();
      input.setAttribute("aria-expanded", "true");
      place();
    }
    function close() {
      if (list.matches(":popover-open")) list.hidePopover();
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1; order = null;
    }
    const replace = () => isOpen() && list.matches(":popover-open") && place();
    addEventListener("scroll", replace, { capture: true, passive: true });
    addEventListener("resize", replace);

    // ---------- picking ----------
    const sync = () => {
      if (hidden) hidden.value = multiple ? picked.map((p) => p.id).join(",") : picked?.id ?? "";
      if (multiple) known.set(picked.map((p) => p.label).join(", "), [...picked]);
    };
    async function choose(i) {
      if (i === items.length && adding) {
        const text = field().value.trim();
        if (sheet?.open) sheet.close(); else close();
        const made = await opts.add(text);
        if (made) commit(made); else input.focus();
        return;
      }
      if (items[i]) commit(items[i]);
    }
    function commit(o) {
      if (multiple) {
        picked = isPicked(o) ? picked.filter((p) => p.id !== o.id) : [...picked, o];
        live.textContent = isPicked(o) ? `${o.label} added` : `${o.label} removed`;
        if (!field().value.trim()) hold = { i: active, by: list.querySelector("[data-active]")?.dataset.active };
        chips(); field().value = ""; update();
      } else {
        picked = o; committed = o.label; input.value = o.label;
        // back to the field, but not on a phone, where focus would bring up the keyboard
        if (sheet?.open) sheet.close(); else { close(); input.focus(); }
      }
      sync();
      input.dispatchEvent(new Event("change", { bubbles: true }));
      opts.onPick?.(o);
    }
    // leaving keeps only a pick, or what's typed where free text is allowed; a typed name that's an option is picked
    function settle() {
      if (multiple) { input.value = ""; return; }
      const text = input.value.trim();
      if (text === committed) return;
      const exact = (lookup ? items : opts.options || []).find((o) => fold(o.label) === fold(text));
      if (exact && !lookup) return commit(exact);
      if (opts.free) { committed = input.value; picked = null; sync(); return; }
      if (!text) { picked = null; committed = ""; sync(); input.dispatchEvent(new Event("change", { bubbles: true })); return; }
      input.value = committed;
    }

    // ---------- chips (several values): one line, always; what doesn't fit is counted ("+2") ----------
    const more = document.createElement("button");
    more.type = "button"; more.className = "combobox-more"; more.hidden = true; more.tabIndex = -1;
    more.addEventListener("mousedown", (e) => e.preventDefault());
    more.addEventListener("click", () => { input.focus(); if (phone.matches) openSheet(); else { open(); update(); } });
    const MIN = 48; // room left to type in (3rem)
    function fit() {
      const cs = [...box.querySelectorAll(".combobox-chip")];
      cs.forEach((c) => (c.hidden = false));
      more.hidden = true;
      const room = () => input.getBoundingClientRect().width >= MIN - 0.5 && box.scrollWidth <= box.clientWidth + 1;
      let n = 0;
      while (n < cs.length && !room()) {
        cs[cs.length - 1 - n].hidden = true; n++;
        more.hidden = false; more.textContent = `+${n}`;
      }
      if (n) {
        const names = picked.slice(picked.length - n).map((p) => p.label).join(", ");
        more.setAttribute("aria-label", `${n} more: ${names}`); more.dataset.tip = names;
      }
    }
    function chips() {
      box.querySelectorAll(".combobox-chip").forEach((c) => c.remove());
      for (const p of picked) {
        const c = document.createElement("span");
        c.className = "combobox-chip";
        c.innerHTML = `<span>${esc(p.label)}</span><button type="button" aria-label="Remove ${esc(p.label)}" data-tip="Remove">${X}</button>`;
        c.querySelector("button").addEventListener("click", () => { picked = picked.filter((x) => x.id !== p.id); live.textContent = `${p.label} removed`; chips(); sync(); input.focus(); input.dispatchEvent(new Event("change", { bubbles: true })); if (isOpen()) update(); });
        box.insertBefore(c, input);
      }
      if (multiple) { box.insertBefore(more, input); fit(); }
    }
    if (multiple) {
      Object.defineProperty(input, "formValue", { get: () => picked.map((p) => p.label).join(", ") });
      input.formReset = (v) => { picked = [...(known.get(v) || [])]; chips(); sync(); };
      box.addEventListener("mousedown", (e) => { if (e.target === box) { e.preventDefault(); input.focus(); } });
      new ResizeObserver(fit).observe(box);
      chips();
    } else input.formReset = (v) => { input.value = v; committed = v; picked = (opts.options && !lookup ? opts.options.find((o) => o.label === v) : null) || (v ? picked : null); sync(); };
    sync();

    // ---------- keys ----------
    function keys(e) {
      const rowsN = items.length + (adding ? 1 : 0);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!isOpen()) { open(); update(); return; }
        if (rowsN) setActive((active + (e.key === "ArrowDown" ? 1 : -1) + rowsN) % rowsN, { by: "keys" });
      } else if (e.key === "Enter") {
        if (!isOpen()) return;
        e.preventDefault();
        if (active >= 0) choose(active); else if (!sheet?.open) close();
      } else if (e.key === "Escape") {
        if (sheet?.open) return;
        if (isOpen() || (!multiple && input.value !== committed)) { e.preventDefault(); e.stopPropagation(); if (!multiple) input.value = committed; close(); }
      } else if (e.key === "Backspace" && multiple && !e.target.value && picked.length) {
        const p = picked.at(-1); picked = picked.slice(0, -1); live.textContent = `${p.label} removed`; chips(); sync(); input.dispatchEvent(new Event("change", { bubbles: true })); if (isOpen()) update();
      }
    }
    input.addEventListener("keydown", keys);
    input.addEventListener("input", () => { open(); update(); });
    input.addEventListener("click", () => { if (phone.matches) return; if (isOpen()) close(); else { open(); update(); } });
    input.addEventListener("pointerdown", (e) => { if (phone.matches) { e.preventDefault(); openSheet(); } });
    input.addEventListener("blur", () => { if (sheet?.open) return; setTimeout(() => { if (document.activeElement !== input && !sheet?.open) { close(); settle(); } }); });
    list.addEventListener("mousedown", (e) => e.preventDefault());
    // pointing at a row makes it the active one (moving, not the list scrolling under a still pointer)
    list.addEventListener("pointermove", (e) => {
      const row = e.target.closest('[role="option"]'); if (!row || row.hasAttribute("data-active")) return;
      setActive(row.classList.contains("combobox-add") ? items.length : +row.id.slice(list.id.length + 1), { scroll: false, by: "pointer" });
    });
    list.addEventListener("click", (e) => {
      const row = e.target.closest('[role="option"]'); if (!row) return;
      choose(row.classList.contains("combobox-add") ? items.length : +row.id.slice(list.id.length + 1));
    });

    // ---------- the sheet (phones) ----------
    function openSheet() {
      if (!sheet) {
        const id = list.id.replace(/-list$/, "");
        sheet = document.createElement("dialog");
        sheet.className = "dialog combobox-sheet";
        sheet.dataset.variant = "sheet";
        sheet.setAttribute("closedby", "any");
        sheet.setAttribute("aria-labelledby", `${id}-sheet-t`);
        sheet.innerHTML = `<div class="dialog-handle" aria-hidden="true"></div><header class="dialog-header"><h2 id="${id}-sheet-t">${esc(label)}</h2><button type="button" class="button" data-variant="ghost" data-icon-only aria-label="Close" data-tip="Close" data-close>${X}</button></header>
          <div class="dialog-body"><div class="combobox-find"><label class="visually-hidden" for="${id}-find">Search ${esc(many)}</label><input class="input" type="search" id="${id}-find" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="${list.id}" autocomplete="off" placeholder="Search ${esc(many)}"></div></div>
          ${multiple ? `<footer class="dialog-footer"><button type="button" class="button" data-close>Done</button></footer>` : ""}`;
        find = sheet.querySelector("input");
        find.addEventListener("keydown", keys);
        find.addEventListener("input", update);
        sheet.addEventListener("click", (e) => { if (e.target.closest("[data-close]") || e.target === sheet) sheet.close(); });
        sheet.addEventListener("close", () => { order = null; box.append(list); list.removeAttribute("style"); input.setAttribute("aria-expanded", "false"); if (!multiple) input.value = committed; });
        box.after(sheet);
      }
      find.value = multiple ? "" : lookup ? input.value : "";
      sheet.querySelector(".dialog-body").append(list);
      sheet.showModal();
      input.setAttribute("aria-expanded", "true");
      update();
      find.focus();
    }

    return { open, close, get value() { return picked; }, set value(v) { picked = multiple ? [...v] : v; if (multiple) chips(); else { committed = v?.label ?? ""; input.value = committed; } sync(); } };
  }

  return { attach, filter };
})();


/* ── address-field.js ── */
// Address field (D139): the street line looks the address up as you type, and a pick fills the parts below it, each
// still editable. The country decides the parts' words (State and ZIP code, Province and Postal code, Region and
// Postal code), the state or province list, and the postal code's check (field.js). Without a lookup it's the same
// fields, typed by hand: nothing to wire, nothing lost, so a product can leave the lookup out and add it later.
//
//   BolsterAddress.attach(el, { lookup })       el: .address, with data-country (the company's country to start with)
//     lookup: async (text, country) => [{ id, label: "1208 Barton Springs Rd", detail: "Austin, TX 78704",
//                                         parts: { street, unit, city, region, postal, country } }]
//   BolsterAddress.line(el)                      the address on one line, as lists and records show it (D59)
window.BolsterAddress = (() => {
  const US = "AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming";
  const CA = "AB Alberta,BC British Columbia,MB Manitoba,NB New Brunswick,NL Newfoundland and Labrador,NS Nova Scotia,NT Northwest Territories,NU Nunavut,ON Ontario,PE Prince Edward Island,QC Quebec,SK Saskatchewan,YT Yukon";
  const REGIONS = { US, CA };
  const WORDS = { US: ["State", "ZIP code"], CA: ["Province", "Postal code"] };
  const OTHER = ["Region", "Postal code"];
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const part = (el, name) => el.querySelector(`[data-part="${name}"]`);

  // the region's control: a list for the US and Canada, a typed region elsewhere
  function region(el, country, value) {
    const old = part(el, "region"), field = old.closest(".field");
    const id = old.id, name = old.name, list = REGIONS[country];
    const label = field.querySelector(".field-label");
    const [r, p] = WORDS[country] || OTHER;
    label.firstChild.textContent = r + (list ? "" : " ");
    label.querySelector(".field-optional")?.remove();
    if (!list) label.insertAdjacentHTML("beforeend", '<span class="field-optional">(optional)</span>');
    const postal = part(el, "postal");
    postal.labels[0].firstChild.textContent = p;
    postal.inputMode = country === "US" ? "numeric" : "text";
    const html = list
      ? `<div class="select"><select class="input" id="${id}" name="${name}" data-part="region" autocomplete="address-level1"><option value="">Choose</option>${list.split(",").map((s) => { const [code, ...n] = s.split(" "); return `<option value="${code}"${code === value ? " selected" : ""}>${n.join(" ")}</option>`; }).join("")}</select></div>`
      : `<input class="input" id="${id}" name="${name}" data-part="region" autocomplete="address-level1" value="${esc(value)}">`;
    (old.closest(".select") || old).outerHTML = html;
    el.dataset.country = country;
  }

  function attach(el, { lookup } = {}) {
    const street = part(el, "street"), country = part(el, "country");
    country.addEventListener("change", () => region(el, country.value, ""));
    // the region's control and the parts' words follow the country from the start (markup alone: a typed region)
    region(el, country.value, part(el, "region").value);
    if (!lookup || !window.BolsterCombobox) {
      // no lookup: the street line is a plain field
      ["role", "aria-expanded", "aria-autocomplete", "aria-controls"].forEach((a) => street.removeAttribute(a));
      street.closest(".combobox")?.querySelector(".combobox-list")?.remove();
      return;
    }
    BolsterCombobox.attach(street, {
      options: (text) => lookup(text, country.value),
      free: true,
      noun: ["address", "addresses"],
      onPick: (o) => {
        const p = o.parts || {};
        if (p.country && p.country !== country.value) { country.value = p.country; region(el, p.country, p.region); }
        else part(el, "region").value = p.region || "";
        street.value = p.street || o.label;
        part(el, "unit").value = p.unit || "";
        part(el, "city").value = p.city || "";
        part(el, "postal").value = p.postal || "";
        el.querySelectorAll("[data-part]").forEach((x) => x !== street && x.dispatchEvent(new Event("input", { bubbles: true })));
        // on to what the lookup can't know: the unit
        part(el, "unit").focus();
      },
    });
  }

  function line(el) {
    const v = (n) => part(el, n)?.value.trim();
    const c = v("country"), home = el.closest("[data-home-country]")?.dataset.homeCountry || "US";
    return [v("street"), v("unit"), v("city"), [v("region"), v("postal")].filter(Boolean).join(" "), c && c !== home ? part(el, "country").selectedOptions[0]?.textContent : ""].filter(Boolean).join(", ");
  }

  return { attach, line };
})();
