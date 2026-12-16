(() => {
  const { buildPlaylist, formatTime, startPlayer } = window.moncloudDemoPlayer;
  const get = id => document.getElementById(id);
  const { sections, videos, recipes } = JSON.parse(get("demo-catalog-data").textContent);

  const make = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const { messages: copy, chapterForms } = JSON.parse(get("demo-ui-data").textContent);
  const plural = new Intl.PluralRules(document.documentElement.lang);
  const format = (message, values) => message.replace(/\{(\w+)\}/g, (_, key) => values[key]);

  function resolveClip(entry) {
    const details = typeof entry === "string" ? { video: entry } : entry;
    const video = videos[details.video];
    return { ...video, sectionTitle: details.title, start: details.start ?? 0, end: details.end ?? video.seconds };
  }

  const topics = new Map();
  const buttons = new Map();
  for (const section of sections) {
    for (const topic of section.items) {
      for (const mode of topic.modes) mode.chapters = mode.clips.map(resolveClip);
      topics.set(topic.id, topic);
    }
  }

  function defaultModes(ids) {
    return ids.flatMap(id => {
      const mode = topics.get(id)?.modes.findLast(option => option.chapters.length);
      return mode ? [[id, mode]] : [];
    });
  }

  const allModes = defaultModes(Array.from(topics.keys()));
  const storageKey = "moncloud-video-selection-v4";
  let selection = new Map(allModes);
  const recipeButtons = new Map();
  try {
    const current = localStorage.getItem(storageKey);
    const previous = current ?? localStorage.getItem("moncloud-video-selection-v3");
    const saved = JSON.parse(previous ?? localStorage.getItem("moncloud-video-selection-v2"));
    if (Array.isArray(saved)) {
      selection = new Map(saved.flatMap(([id, modeId]) => {
        if (previous === null && modeId === "long" && (id === "tram" || id === "load-balancers")) {
          return defaultModes([id, id === "tram" ? "flow-telemetry" : "load-balancer-l7"]);
        }
        if (id === "billing" && (modeId === "short" || modeId === "long")) {
          const previousTopics = modeId === "long" ? ["billing-ui", "billing-api"] : ["billing-ui"];
          return defaultModes(previousTopics);
        }
        const mode = topics.get(id)?.modes.find(option => option.id === modeId);
        return mode?.chapters.length ? [[id, mode]] : [];
      }));
      if (current === null) {
        // Add the new demos once while keeping an explicitly cleared selection empty.
        if (saved.length) {
          for (const [id, mode] of defaultModes(["michman-kubernetes", "michman-postgresql", "mlm"])) {
            if (!selection.has(id)) selection.set(id, mode);
          }
        }
        persistSelection();
      }
    }
  } catch {
    // The catalog also works when browser storage is unavailable.
  }

  function sameSelection(entries) {
    return entries.length === selection.size &&
      entries.every(([id, mode]) => selection.get(id) === mode);
  }

  function coverage(items) {
    const modes = items.flatMap(item => item.modes);
    return {
      availableTopics: items.filter(item => item.modes.some(mode => mode.chapters.length)).length,
      availableModes: modes.filter(mode => mode.chapters.length).length,
      totalModes: modes.length
    };
  }

  function chaptersForSelection() {
    return buildPlaylist(Array.from(topics.keys()).flatMap(id => selection.get(id)?.chapters ?? []));
  }

  function renderSelection() {
    const chapters = chaptersForSelection();
    const count = chapters.length;
    const duration = chapters.reduce((total, chapter) => total + chapter.duration, 0);
    get("selection-count").textContent = count
      ? format(copy.selectionCount, { count, chapters: chapterForms[plural.select(count)], duration: formatTime(duration) })
      : copy.noneSelected;
    get("reset").disabled = get("start").disabled = !count;

    for (const [id, modes] of buttons) {
      for (const [modeId, button] of modes) {
        const chosen = selection.get(id)?.id === modeId;
        button.setAttribute("aria-pressed", String(chosen));
        if (!button.disabled) {
          button.textContent = chosen ? copy.selected : copy.add;
          button.setAttribute("aria-label", format(chosen ? copy.removeLabel : copy.addLabel, { topic: button.dataset.optionName }));
        }
      }
    }
    for (const [button, entries] of recipeButtons) {
      button.setAttribute("aria-pressed", String(sameSelection(entries)));
    }
  }

  function setMode(id, mode) {
    if (mode && selection.get(id) !== mode) selection.set(id, mode);
    else selection.delete(id);
    saveSelection();
  }

  function persistSelection() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(Array.from(selection, ([id, mode]) => [id, mode.id])));
    } catch {
      // Selection remains available for the current page.
    }
  }

  function saveSelection() {
    persistSelection();
    renderSelection();
  }

  function renderCatalog() {
    const stats = coverage(Array.from(topics.values()));
    get("coverage-summary").textContent =
      format(copy.coverageSummary, { ...stats, topics: topics.size });

    for (const section of sections) {
      const block = make("section", null, "catalog-section");
      block.id = section.id;
      const heading = make("header", null, "group-head");
      const { availableModes, totalModes } = coverage(section.items);
      block.classList.toggle("unavailable", !availableModes);
      heading.append(make("h3", section.title), make("span", format(copy.coverageCount, { available: availableModes, total: totalModes }), "group-count"));
      block.append(heading);

      for (const topic of section.items) {
        const article = make("article", null, "topic");
        const details = make("div");
        const modes = make("div", null, "modes");
        const topicButtons = new Map();
        const available = topic.modes.filter(mode => mode.chapters.length).length;
        details.append(make("h4", topic.title), make("p", topic.description));
        if (topic.videoScope) details.append(make("p", topic.videoScope, "video-scope"));
        article.classList.toggle("unavailable", !available);
        for (const mode of topic.modes) {
          const option = make("div", null, "catalog-option");
          const level = make("div", mode.label, "mode-level");
          const actions = make("div", null, "mode-actions");
          const button = make("button", null, "mode");
          const seconds = mode.chapters.reduce((sum, chapter) => sum + chapter.end - chapter.start, 0);
          button.type = "button";
          button.disabled = !mode.chapters.length;
          button.dataset.optionName = topic.modes.length > 1 ? `${topic.title} · ${mode.label}` : topic.title;
          if (available <= 1) level.dataset.coverageOnly = "";
          if (button.disabled) button.textContent = copy.noVideo;
          actions.append(button);
          if (!button.disabled) {
            button.title = mode.chapters.map(chapter => chapter.sectionTitle || chapter.title).join(" · ");
            button.addEventListener("click", () => setMode(topic.id, mode));
            for (const chapter of mode.chapters) {
              const title = chapter.sectionTitle || chapter.title;
              const label = mode.chapters.length === 1 ? copy.preview : `▶ ${title}`;
              const preview = make("button", label, "preview-video");
              preview.type = "button";
              preview.setAttribute("aria-label", format(copy.previewLabel, { title }));
              preview.append(make("span", formatTime(mode.chapters.length === 1 ? seconds : chapter.end - chapter.start)));
              preview.addEventListener("click", () => startPlayer(buildPlaylist([chapter]), preview));
              actions.append(preview);
            }
          }
          if (button.disabled) option.classList.add("unavailable");
          option.append(level, actions);
          modes.append(option);
          topicButtons.set(mode.id, button);
        }
        article.append(details, modes);
        block.append(article);
        buttons.set(topic.id, topicButtons);
      }
      get("catalog").append(block);
    }
  }

  const coverageToggle = get("coverage-toggle");
  function showCoverage(visible) {
    coverageToggle.setAttribute("aria-pressed", String(visible));
    get("coverage-summary").hidden = !visible;
    const catalog = get("catalog");
    for (const item of catalog.querySelectorAll(".unavailable, .group-count, [data-coverage-only]")) {
      item.hidden = !visible;
    }
  }
  coverageToggle.addEventListener("click", () => showCoverage(coverageToggle.getAttribute("aria-pressed") !== "true"));

  function renderRecipes() {
    const container = get("recipes");
    for (const recipe of recipes) {
      const entries = defaultModes(recipe.topics);
      if (!entries.length) continue;
      const button = make("button", null, "recipe");
      button.type = "button";
      button.append(make("strong", recipe.title), make("span", recipe.description));
      button.addEventListener("click", () => {
        selection = new Map(entries);
        saveSelection();
      });
      recipeButtons.set(button, entries);
      container.append(button);
    }

    const all = make("button", copy.selectAll, "text-button select-all");
    all.type = "button";
    all.addEventListener("click", () => {
      selection = new Map(allModes);
      saveSelection();
    });
    recipeButtons.set(all, allModes);
    container.append(all);
  }

  get("reset").addEventListener("click", () => {
    selection.clear();
    saveSelection();
    get("selection-title").focus({ preventScroll: true });
  });
  get("start").addEventListener("click", () => startPlayer(chaptersForSelection()));

  const selectionCard = get("selection");
  const selectionSlot = get("selection-slot");
  const selectionDock = get("selection-dock");
  const wideLayout = matchMedia("(width > 60rem)");

  function placeSelection() {
    const shouldDock = wideLayout.matches && selectionSlot.getBoundingClientRect().bottom <= 24;
    const target = shouldDock ? selectionDock : selectionSlot;
    if (selectionCard.parentElement === target) return;
    // Keep the catalog at the same scroll position while moving the card.
    selectionSlot.style.minHeight = shouldDock ? `${selectionSlot.getBoundingClientRect().height}px` : "";
    const focused = document.activeElement;
    target.append(selectionCard);
    if (selectionCard.contains(focused)) focused.focus({ preventScroll: true });
  }

  const selectionObserver = new IntersectionObserver(placeSelection, { rootMargin: "-24px 0px 0px 0px" });
  selectionObserver.observe(selectionSlot);
  wideLayout.addEventListener("change", placeSelection);

  renderCatalog();
  showCoverage(false);
  renderRecipes();
  renderSelection();
  get("catalog-fallback").hidden = true;
  get("catalog-builder").hidden = false;
})();
