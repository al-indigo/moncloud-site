(() => {
  const assetBase = new URL(".", document.currentScript.src);
  const get = id => document.getElementById(id);
  const offlineCaptions = location.protocol === "file:" ? JSON.parse(get("demo-captions-data").textContent) : null;
  const player = get("player");
  const video = get("video");
  const chapterList = get("chapter-list");
  const playback = get("playback");
  const plyr = new window.Plyr(video, {
    iconUrl: "",
    loadSprite: false,
    controls: ["play", "progress", "current-time", "mute", "volume", "captions", "settings", "fullscreen"],
    settings: ["speed"],
    hideControls: false,
    invertTime: false,
    speed: { selected: 1, options: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] },
    captions: { active: true, language: "ru", update: true },
    storage: { enabled: true, key: "moncloud-plyr-v1" },
    i18n: {
      play: "Воспроизвести",
      pause: "Пауза",
      seek: "Перемотка",
      seekLabel: "{currentTime} из {duration}",
      played: "Воспроизведено",
      buffered: "Загружено",
      currentTime: "Текущее время",
      duration: "Длительность",
      volume: "Громкость",
      mute: "Выключить звук",
      unmute: "Включить звук",
      enableCaptions: "Включить субтитры",
      disableCaptions: "Выключить субтитры",
      captions: "Субтитры",
      enterFullscreen: "На весь экран",
      exitFullscreen: "Выйти из полноэкранного режима",
      settings: "Настройки",
      menuBack: "Назад",
      speed: "Скорость",
      normal: "Обычная",
      disabled: "Выкл.",
      enabled: "Вкл.",
    },
  });

  let queue = [];
  let index = -1;
  let range;
  let seekOnLoad;
  let activeButton;
  let playbackTrigger;
  let trackElement;
  let captionObjectUrl;
  let ready = false;
  let finished = false;

  function formatTime(seconds) {
    const total = Math.round(Math.max(0, seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    const remainder = String(total % 60).padStart(2, "0");
    return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}` : `${minutes}:${remainder}`;
  }

  function buildPlaylist(clips) {
    const chapters = new Map();
    for (const clip of clips) {
      if (!chapters.has(clip.file)) {
        chapters.set(clip.file, { ...clip, parts: [], ranges: [] });
      }
      const chapter = chapters.get(clip.file);
      chapter.ranges.push({ start: clip.start, end: clip.end });
      if (clip.sectionTitle && !chapter.parts.some(part => part.start === clip.start && part.end === clip.end)) {
        chapter.parts.push({ title: clip.sectionTitle, start: clip.start, end: clip.end });
      }
    }
    for (const chapter of chapters.values()) {
      // Play shared or adjacent portions of the same source only once.
      const ranges = chapter.ranges.sort((a, b) => a.start - b.start);
      chapter.ranges = [];
      for (const next of ranges) {
        const previous = chapter.ranges.at(-1);
        if (previous && next.start <= previous.end) previous.end = Math.max(previous.end, next.end);
        else chapter.ranges.push(next);
      }
      if (chapter.chapters?.length) {
        const spans = chapter.chapters.map((marker, i) => ({
          ...marker,
          end: chapter.chapters[i + 1]?.start ?? chapter.seconds,
        }));
        chapter.parts = chapter.ranges.flatMap(range => spans
          .filter(part => part.start < range.end && part.end > range.start)
          .map(part => ({ ...part, start: Math.max(part.start, range.start), end: Math.min(part.end, range.end) })));
      } else {
        chapter.parts.sort((a, b) => a.start - b.start);
      }
      chapter.duration = chapter.ranges.reduce((total, item) => total + item.end - item.start, 0);
    }
    return Array.from(chapters.values());
  }

  function feedback(message = "") {
    get("player-feedback").textContent = message;
  }

  function clearCaptions() {
    trackElement = undefined;
    video.replaceChildren();
    if (captionObjectUrl) URL.revokeObjectURL(captionObjectUrl);
    captionObjectUrl = undefined;
  }

  function playVideo(chapter) {
    video.play().catch(error => {
      if (chapter === queue[index] && error.name === "NotAllowedError") {
        feedback("Нажмите кнопку воспроизведения в плеере.");
      }
    });
  }

  function updateCurrent(time) {
    const chapter = queue[index];
    const row = chapterList.children[index];
    if (!chapter || !row) return;
    const partIndex = chapter.parts.findIndex(part => time >= part.start && time < part.end);
    const button = partIndex < 0 ? row.firstElementChild : row.lastElementChild.children[partIndex].firstElementChild;
    if (button === activeButton) return;
    activeButton?.removeAttribute("aria-current");
    button.setAttribute("aria-current", "true");
    activeButton = button;
    if (button.offsetTop < chapterList.scrollTop ||
        button.offsetTop + button.offsetHeight > chapterList.scrollTop + chapterList.clientHeight) {
      chapterList.scrollTop = button.offsetTop;
    }
  }

  function setChapterOpen(row, open) {
    if (!row) return;
    row.classList.toggle("chapter-playing", open);
    const parent = row.firstElementChild;
    const parts = row.querySelector(".chapter-parts");
    if (!parts) return;
    parent.setAttribute("aria-expanded", String(open));
    parts.hidden = !open;
  }

  function loadChapter(next, at) {
    const chapter = queue[next];
    const start = at ?? chapter.ranges[0].start;
    const selectedRange = chapter.ranges.find(item => start >= item.start && start < item.end);
    if (next === index && selectedRange === range && ready) {
      finished = false;
      video.currentTime = start;
      updateCurrent(start);
      playVideo(chapter);
      return;
    }

    const previousRow = chapterList.children[index];
    const focusedPart = next !== index && previousRow?.querySelector(".chapter-parts")?.contains(document.activeElement);
    if (next !== index) setChapterOpen(previousRow, false);
    index = next;
    range = selectedRange;
    seekOnLoad = start;
    ready = false;
    finished = false;

    video.defaultPlaybackRate = video.playbackRate;
    video.pause();
    clearCaptions();
    playback.querySelector(".plyr__captions")?.replaceChildren();

    const media = new URL(chapter.file, document.querySelector(".demo-center").dataset.mediaBase);
    if (range.start || range.end < chapter.seconds) {
      media.hash = `t=${range.start},${range.end}`;
    }
    video.src = media.href;

    if (chapter.captions) {
      trackElement = document.createElement("track");
      trackElement.kind = "subtitles";
      trackElement.srclang = "ru";
      trackElement.label = "Русский";
      if (offlineCaptions) {
        captionObjectUrl = URL.createObjectURL(new Blob([offlineCaptions[chapter.captions]], {type: "text/vtt"}));
      }
      trackElement.src = captionObjectUrl ?? new URL(`media/${chapter.captions}`, assetBase).href;
      trackElement.addEventListener("error", event => {
        if (event.target === trackElement) feedback("Субтитры этой главы не загрузились.");
      });
      video.append(trackElement);
      // Load the new track without drawing it in the video; Plyr renders its active cues.
      if (plyr.supported.ui) trackElement.track.mode = "hidden";
    }
    feedback(chapter.captions ? "" : "В этой главе нет субтитров.");
    video.setAttribute("aria-label", chapter.title);
    get("player-title").textContent = chapter.title;
    get("chapter-position").textContent = `Глава ${index + 1} из ${queue.length}`;

    const row = chapterList.children[index];
    setChapterOpen(row, true);
    if (focusedPart) row.firstElementChild.focus({ preventScroll: true });
    updateCurrent(start);
    playVideo(chapter);
  }

  function finishChapter() {
    if (!ready || finished || player.hidden) return;
    finished = true;
    const chapter = queue[index];
    const nextRange = chapter.ranges[chapter.ranges.indexOf(range) + 1];
    if (nextRange) {
      loadChapter(index, nextRange.start);
    } else if (index + 1 < queue.length) {
      loadChapter(index + 1);
    } else {
      video.pause();
      feedback("Подборка закончилась.");
    }
  }

  video.addEventListener("loadedmetadata", () => {
    if (!queue[index] || player.hidden) return;
    if (seekOnLoad !== undefined) {
      if (Math.abs(video.currentTime - seekOnLoad) > 0.05) video.currentTime = seekOnLoad;
      seekOnLoad = undefined;
    }
    ready = true;
  });

  video.addEventListener("seeking", () => {
    if (!ready || !range || finished) return;
    if (video.currentTime < range.start) video.currentTime = range.start;
    if (video.currentTime > range.end) video.currentTime = range.end;
    updateCurrent(video.currentTime);
  });

  function checkEnd() {
    if (!ready || !range || finished) return;
    if (video.currentTime >= range.end - 0.05) finishChapter();
    else updateCurrent(video.currentTime);
  }

  video.addEventListener("timeupdate", checkEnd);
  video.addEventListener("pause", checkEnd);
  video.addEventListener("ended", finishChapter);
  video.addEventListener("play", () => {
    if (finished) {
      finished = false;
      video.currentTime = range.start;
    }
    if (get("player-feedback").textContent === "Нажмите кнопку воспроизведения в плеере.") {
      feedback(queue[index]?.captions ? "" : "В этой главе нет субтитров.");
    }
  });
  video.addEventListener("error", () => {
    ready = false;
    if (!player.hidden) feedback("Видео не загрузилось. Выберите главу ещё раз или попробуйте другую.");
  });

  get("close-player").addEventListener("click", () => {
    ready = false;
    index = -1;
    activeButton = undefined;
    video.defaultPlaybackRate = video.playbackRate;
    video.pause();
    video.removeAttribute("src");
    clearCaptions();
    video.load();
    player.hidden = true;
    playbackTrigger?.focus();
  });

  function chapterButton(title, timing, onClick, className = "chapter") {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const name = document.createElement("span");
    const time = document.createElement("small");
    button.type = "button";
    button.className = className;
    name.textContent = title;
    time.textContent = formatTime(timing);
    button.append(name, time);
    button.addEventListener("click", onClick);
    item.append(button);
    return item;
  }

  function startPlayer(chapters, trigger = get("start")) {
    if (!chapters.length) return;
    queue = chapters;
    playbackTrigger = trigger;
    index = -1;
    activeButton = undefined;
    chapterList.replaceChildren();
    for (const [chapterIndex, chapter] of chapters.entries()) {
      const item = chapterButton(chapter.title, chapter.duration, () => loadChapter(chapterIndex));
      if (chapter.parts.length) {
        const parts = document.createElement("ol");
        parts.className = "chapter-parts";
        parts.id = `chapter-parts-${chapterIndex}`;
        parts.hidden = true;
        item.firstElementChild.setAttribute("aria-controls", parts.id);
        item.firstElementChild.setAttribute("aria-expanded", "false");
        for (const part of chapter.parts) {
          parts.append(chapterButton(part.title, part.start, () => loadChapter(chapterIndex, part.start), "chapter chapter-part"));
        }
        item.append(parts);
      }
      chapterList.append(item);
    }
    player.hidden = false;
    loadChapter(0);
    player.scrollIntoView();
    get("player-title").focus({ preventScroll: true });
  }

  window.moncloudDemoPlayer = { buildPlaylist, formatTime, startPlayer };
})();
