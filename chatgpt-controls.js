// ChatGPT renders its composer controls inline, in a model popover or in the
// attachment menu. Never search transcript text for a button to press.
(function (root) {
  "use strict";

  const CONTROL = 'button, [role="button"], [role="switch"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="radio"], input[type="checkbox"], [role="slider"], input[type="range"]';
  const POPUP = '[role="menu"], [role="listbox"], [role="dialog"], [data-radix-popper-content-wrapper], [data-base-ui-portal], [popover]:popover-open, nav[aria-label="Add attachment actions"]';
  const EXCLUDED = '[data-message-author-role], [data-content-search-unit-key], [data-testid^="conversation-turn"], article, [contenteditable="true"], [disabled], [aria-disabled="true"], [data-disabled]:not([data-disabled="false"]), [inert], [hidden], a[href]';
  const SLIDER = 'input[type="range"], [role="slider"]';
  const norm = (text) => String(text || "").trim().replace(/\s+/g, " ");
  const levels = root.ShikiProviderAdapters;
  const effort = levels.chatGPTEffort;
  const toggles = levels.PROVIDERS.ChatGPT.toggles;

  function names(el) {
    const labelled = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent).join(" ");
    const label = el.closest('label, [role="menuitemcheckbox"]');
    return [el.getAttribute("aria-label"), labelled, el.getAttribute("title"), el.getAttribute("data-tooltip"),
      el.innerText?.split("\n")[0] || el.textContent, label?.innerText?.split("\n")[0]]
      .map(norm).filter(Boolean);
  }

  function switchName(el, picker) {
    const labels = names(el);
    if (el.matches(SLIDER) || el.getAttribute("type") === "submit") return "";
    for (const label of labels) {
      const name = label.replace(/^(?:toggle|enable|disable|turn (?:on|off))\s+/i, "").replace(/(?:,? (?:on|off|enabled|disabled)| \(.*\))$/i, "");
      if (/^persistent(?: mode)?$/i.test(name)) return "Persistent mode";
      if (/^web search$/i.test(name)) return "Web search";
      if (/^think harder$/i.test(name)) return "Think harder";
      if (/^(?:open |start )?skydive$/i.test(name)) return "Skydive";
    }
    // An unlabeled infinity glyph only has this meaning next to reasoning.
    if (picker && (labels.includes("∞") || /^(?:toggle-)?persistent(?:-mode)?(?:-button|-toggle)?$/i.test(el.getAttribute("data-testid") || ""))) return "Persistent mode";
    return "";
  }

  function switchValue(el, readState) {
    const value = readState(el);
    if (typeof value === "boolean") return value;
    if (el.type === "checkbox") return el.checked;
    for (const label of names(el)) {
      if (/^(?:disable|turn off) | (?:on|enabled)$/i.test(label)) return true;
      if (/^(?:enable|turn on) | (?:off|disabled)$/i.test(label)) return false;
    }
    return null;
  }

  // A numeric position alone does not identify a level. Prefer a labelled
  // datalist. For the six-stop Chat layout require a matching live value and
  // range before using the known order. Other slider layouts stay untouched.
  function sliderInfo(el, model) {
    const native = el.type === "range";
    const value = Number(native ? el.value : el.getAttribute("aria-valuenow"));
    const min = Number(native ? el.min : el.getAttribute("aria-valuemin"));
    const max = Number(native ? el.max : el.getAttribute("aria-valuemax"));
    const current = effort(el.getAttribute("aria-valuetext"));
    const choices = Array.from(el.list?.options || []).filter((option) => !option.disabled).map((option) => ({
      value: Number(option.value), label: effort(option.label || option.textContent)
    })).filter((item) => item.label && Number.isFinite(item.value)).sort((a, b) => a.value - b.value);
    if (!choices.length && current && max - min === 5 && /^GPT-6\.3(?: Astra| Pro)?$/.test(model)) {
      const order = levels.PROVIDERS.ChatGPT.models.find((item) => item.label === "GPT-6.3").efforts.map((v) => v.label || v);
      if (order[value - min] === current) order.forEach((label, index) => choices.push({ label, value: min + index }));
    }
    const selected = choices.find((item) => item.value === value)?.label || "";
    if (current && selected !== current) return { current, choices: [] };
    return { current: current || selected, choices };
  }

  function create({ composer, modelPicker, activeModel, activeEffort, visible, readState, wait, hover, optionLabel }) {
    const usable = (el) => !!el && el.isConnected && !(el.form && el.type === "submit")
      && !el.closest(EXCLUDED) && visible(el);
    const controls = (roots) => [...new Set(roots.flatMap((el) => Array.from(el.querySelectorAll(CONTROL))))].filter(usable);
    const composerRoot = () => composer()?.closest('form, [data-testid="composer"], [data-testid="composer-container"], #composer-background');
    const inline = () => {
      const form = composerRoot();
      return form ? controls([form]).filter((el) => !el.closest(POPUP)) : [];
    };
    const toolsButton = () => inline().find((el) => (el.hasAttribute("aria-controls") || /^(menu|dialog|true)$/.test(el.getAttribute("aria-haspopup")))
      && names(el).some((s) => /^(?:add files and more|add attachments|open tools|more tools|tools)$/i.test(s)));
    const pillPersistent = () => {
      const pill = modelPicker();
      return !!pill && names(pill).some((name) => /^(?:(?:(?:GPT[- ]?)?\d+(?:\.\d+)*(?: Astra| Pro)?|Default)[\s·,]*)?persistent(?: mode)?$/i.test(name));
    };

    function read(elements, picker = false) {
      const states = {};
      const efforts = [];
      let selected = "";
      for (const el of elements) {
        if (!el.matches(CONTROL) || !usable(el)) continue;
        const name = switchName(el, picker);
        if (name) {
          const value = switchValue(el, readState);
          if (toggles.includes(name) && value !== null) states[name] = value;
          continue;
        }
        if (!picker) continue;
        if (el.matches(SLIDER)) {
          const info = sliderInfo(el, activeModel());
          efforts.push(...info.choices.map((item) => item.label));
          if (info.current) selected = info.current;
        } else {
          const level = effort(optionLabel(el));
          if (level) {
            efforts.push(level);
            if (readState(el) === true) selected = level;
          }
        }
      }
      if (pillPersistent()) states["Persistent mode"] = true;
      return { states, efforts: [...new Set(efforts)], selected };
    }

    // Only inspect a popup directly controlled by this button or one which
    // appeared because of this activation. Leave pre-existing menus alone.
    async function visit(button, active, callback) {
      if (!usable(button) || !active() || button.getAttribute("aria-expanded") === "true") return null;
      const popups = () => Array.from(document.querySelectorAll(POPUP)).filter(usable);
      const before = new Set(popups());
      const roots = () => {
        const id = button.getAttribute("aria-controls");
        const controlled = id && document.getElementById(id);
        if (usable(controlled) && !before.has(controlled)) return [controlled];
        return popups().filter((el) => !before.has(el) && !el.closest('[aria-modal="true"][aria-label*="settings" i]'));
      };
      const entries = () => controls(roots());
      let handedOff = false;
      try {
        button.click();
        for (let i = 0; i < 16 && active(); i++) {
          await wait(i === 0 ? 16 : i === 1 ? 49 : 65);
          if (!active()) break;
          const items = entries();
          if (items.length && !items.some((el) => el.closest('[aria-busy="true"]'))) {
            await wait(16);
            if (!active()) break;
            let result = await callback(entries);
            // Null means the requested control hasn't appeared. Give a
            // partially populated menu time to finish rendering. A press
            // always returns a result, including when the host rejected it.
            if (result == null) {
              await wait(100);
              if (!active()) break;
              result = await callback(entries);
            }
            handedOff = !!result?.handoff;
            return result;
          }
          if (i === 4 && !roots().length && button.getAttribute("aria-expanded") !== "true") hover(button);
        }
        return null;
      } finally {
        if (!handedOff && active() && (roots().length || button.getAttribute("aria-expanded") === "true")) {
          const popup = roots()[0];
          if (popup) popup.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
          if (button.getAttribute("aria-expanded") === "true" || usable(popup)) await wait(55);
          if (active() && usable(button) && (button.getAttribute("aria-expanded") === "true" || (popup && usable(popup) && button.getAttribute("aria-expanded") !== "false"))) {
            button.click();
            await wait(60);
          }
        }
      }
    }

    async function scanTools(active) {
      const button = toolsButton();
      if (!button) return {};
      return await visit(button, active, (entries) => {
        const states = read(entries()).states;
        return Object.keys(states).length ? states : null;
      }) || {};
    }

    async function setSlider(slider, label, active) {
      const info = sliderInfo(slider, activeModel());
      const target = info.choices.find((item) => item.label === label);
      if (!target || !info.current || !active()) return false;
      if (info.current === label) return true;
      if (slider.type === "range") {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(slider, String(target.value));
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        slider.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }
      const start = info.choices.findIndex((item) => item.label === info.current);
      const end = info.choices.indexOf(target);
      const step = end > start ? 1 : -1;
      const key = step > 0 ? "ArrowRight" : "ArrowLeft";
      for (let i = start; i !== end; i += step) {
        if (!active() || !usable(slider)) return false;
        slider.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
        slider.dispatchEvent(new KeyboardEvent("keyup", { key, code: key, bubbles: true }));
        const expected = info.choices[i + step].label;
        let advanced = false;
        for (const delay of [16, 32, 65, 105]) {
          await wait(delay);
          if (!active() || !usable(slider)) return false;
          const current = sliderInfo(slider, activeModel()).current;
          if (current === expected) {
            advanced = true;
            break;
          }
          if (current && current !== info.choices[i].label) return false;
        }
        if (!advanced) return false;
      }
      return true;
    }

    async function select(name, desired, active) {
      const toggle = toggles.includes(name);
      const skydive = name === "Skydive";
      if (!toggle && !skydive && !effort(name)) return { ok: false };
      const attempt = async (entries, picker) => {
        const items = entries();
        if (!active()) return null;
        if (!toggle && !skydive && (pillPersistent() || read(items, picker).states["Persistent mode"])) return { ok: false, locked: true };
        const find = () => entries().find((el) => toggle || skydive
          ? switchName(el, picker) === name
          : !el.matches(SLIDER) && !el.hasAttribute("aria-haspopup") && effort(optionLabel(el)) === name);
        const target = find();
        const slider = !target && !toggle && !skydive && items.find((el) => el.matches(SLIDER) && sliderInfo(el, activeModel()).choices.some((item) => item.label === name));
        if (!target && !slider) return null;
        if (skydive) return { handoff: target };
        const wasPersistent = name === "Persistent mode" && pillPersistent();
        const previous = toggle ? switchValue(target, readState) ?? (wasPersistent ? true : null) : null;
        const wanted = toggle ? (typeof desired === "boolean" ? desired : previous !== true) : true;
        if (previous === wanted) return { ok: true, on: wanted };
        if (slider) {
          if (!await setSlider(slider, name, active)) return { ok: false };
        } else {
          // This is the only click on a leaf. Never retry a toggle since a
          // second press could undo a successful but delayed state change.
          target.click();
        }
        const confirmed = () => {
          if (toggle) {
            const current = find() || inline().find((el) => switchName(el, false) === name);
            const value = current && switchValue(current, readState);
            if (typeof value === "boolean") return value === wanted;
            if (name === "Persistent mode") return wanted ? pillPersistent() : wasPersistent && !!activeEffort() && !pillPersistent();
            return false;
          }
          const selected = read(entries(), picker).selected;
          return selected ? selected === name : activeEffort() === name;
        };
        for (const delay of [16, 34, 50, 150, 300, 500]) {
          await wait(delay);
          if (!active()) return { ok: false };
          if (confirmed()) return { ok: true, on: wanted };
          if (delay >= 50 && toggle && !entries().length) break;
        }
        return { ok: false, on: previous, checkAgain: !entries().length, wanted };
      };

      if (toggle || skydive) {
        const direct = await attempt(inline, false);
        if (direct) return direct;
      }
      const toolsFirst = name === "Web search" || name === "Think harder" || skydive;
      const sources = toolsFirst ? [toolsButton, modelPicker] : toggle ? [modelPicker, toolsButton] : [modelPicker];
      for (const source of sources) {
        if (!active()) break;
        const picker = source === modelPicker;
        const result = await visit(source(), active, async (entries) => {
          const direct = await attempt(entries, picker);
          if (direct) return direct;
          const nested = entries().find((el) => /^(?:listbox|menu|true)$/.test(el.getAttribute("aria-haspopup"))
            && names(el).some((label) => /^(?:reasoning(?: level| effort)?|thinking level|effort|more tools|more)$/i.test(label)));
          return nested ? visit(nested, active, (child) => attempt(child, picker)) : null;
        });
        if (!result) continue;
        // A closing popover may be the only place the host exposes its state.
        // Reopen it read-only, without pressing the option a second time.
        if (result.checkAgain && active()) {
          const readBack = () => visit(source(), active, (entries) => {
            const snapshot = read(entries(), picker);
            return (toggle ? snapshot.states[name] === result.wanted : snapshot.selected === name) ? true : null;
          });
          if (await readBack()) return { ok: true, on: result.wanted };
          // Some hosts snapshot the switch only when the menu opens. A slow
          // update can miss the early read. Recheck once without pressing it.
          if (toggle && active()) {
            await wait(180);
            if (active() && await readBack()) return { ok: true, on: result.wanted };
          }
        }
        return result;
      }
      return { ok: false, missing: true };
    }

    return { read, inline, select, scanTools };
  }

  root.ShikiChatGPTControls = Object.freeze({ create, sliderInfo, switchName, switchValue });
})(globalThis);
