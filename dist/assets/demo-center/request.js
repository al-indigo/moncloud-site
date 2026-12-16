(() => {
  const get = id => document.getElementById(id);
  const make = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (className) node.className = className;
    return node;
  };

  function hitsBackdrop(dialog, event) {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
  }

  function initRequestForm() {
    const requestForm = get("request-form");
    const copy = JSON.parse(requestForm.dataset.messages);
    const russian = document.documentElement.lang === "ru";
    const withValue = (template, value) => template.replace("{value}", value);
    const captcha = get("request-captcha");
    const windows = get("windows");
    const addWindow = get("add-window");
    const maxWindows = 5;
    const startTimes = Array.from({ length: 13 }, (_, index) => clockLabel(12 * 60 + index * 30));
    const touched = new WeakSet();
    const fieldErrors = new WeakMap();
    let fieldSerial = 0;
    let previousRequest;

    function clockLabel(minutes) {
      const hour = Math.floor(minutes / 60);
      return `${String(hour).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    }

    const moscowClock = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    });
    function moscowNow() {
      return moscowClock.format(new Date()).split(" ");
    }

    function fieldError(field, message, force = false) {
      let error = fieldErrors.get(field);
      if (!force && !touched.has(field) && !error?.textContent) return;
      if (!error) {
        if (!message) return;
        error = make("span", null, "field-error");
        error.id = `request-field-error-${++fieldSerial}`;
        error.setAttribute("aria-live", "polite");
        field.parentElement.append(error);
        field.setAttribute("aria-describedby", [field.getAttribute("aria-describedby"), error.id].filter(Boolean).join(" "));
        fieldErrors.set(field, error);
      }
      field.setAttribute("aria-invalid", String(Boolean(message)));
      if (error.textContent !== message) error.textContent = message;
    }

    const contactMessages = {
      name: copy.name,
      surname: copy.surname,
      organization: copy.organization,
    };
    const contacts = Array.from(requestForm.querySelectorAll(".contact-fields input"));
    const contactChannels = contacts.filter(field => !field.required);
    const contactHint = get("contact-hint");

    function showContactChannelError(invalid) {
      const message = invalid ? copy.missingContact : copy.contactHint;
      contactHint.classList.toggle("error", invalid);
      if (contactHint.textContent !== message) contactHint.textContent = message;
    }

    function validateContactChannels(force = false) {
      const missing = contactChannels.every(field => !field.value.trim());
      const show = force || contactHint.classList.contains("error") || contactChannels.some(field => touched.has(field));
      showContactChannelError(missing && show);
      return missing ? contactChannels[0] : null;
    }

    function validateContact(field, force = false) {
      const value = field.value.trim();
      let message = "";
      if (!value) {
        message = contactMessages[field.name] || "";
      } else if (field.validity.typeMismatch) {
        message = copy.invalidEmail;
      } else if (field.name === "phone") {
        const digits = value.replace(/\D/g, "");
        if (!/^\+?[\d\s().‑–—-]+$/.test(value) || digits.length < 5 || digits.length > 15) {
          message = copy.invalidPhone;
        }
      }
      fieldError(field, message, force);
      return message ? field : null;
    }
    function touchContact(event) {
      const field = event.target;
      if (!contacts.includes(field)) return;
      if (field.name !== "phone" || event.type === "focusout" || touched.has(field)) {
        touched.add(field);
        validateContact(field);
      }
      if (contactChannels.includes(field)) validateContactChannels();
    }
    requestForm.addEventListener("input", touchContact);
    requestForm.addEventListener("focusout", touchContact);

    const calendar = get("request-calendar");
    const calendarMonth = get("calendar-month");
    const calendarDays = get("calendar-days");
    const calendarPrev = get("calendar-prev");
    const locale = russian ? "ru-RU" : "en-GB";
    const monthFormat = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
    const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });
    const selectedDateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
    const chooseDate = get("window-template").content.querySelector(".calendar-trigger").textContent;
    let calendarRow;
    let shownMonth;

    function isWeekend(date) {
      return date.getUTCDay() === 0 || date.getUTCDay() === 6;
    }

    function renderCalendar(first = false) {
      const [today] = moscowNow();
      calendarMonth.textContent = monthFormat.format(shownMonth);
      calendarPrev.disabled = shownMonth.toISOString().slice(0, 7) <= today.slice(0, 7);
      const year = shownMonth.getUTCFullYear();
      const month = shownMonth.getUTCMonth();
      const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const selected = calendarRow.querySelector('[name="date"]').value;
      const leadingDays = (shownMonth.getUTCDay() + 6) % 7;
      calendarDays.replaceChildren(...Array.from({ length: leadingDays }, () => make("span")));
      for (let day = 1; day <= count; day++) {
        const dayAt = new Date(Date.UTC(year, month, day));
        const value = dayAt.toISOString().slice(0, 10);
        const button = make("button", String(day));
        button.type = "button";
        button.dataset.date = value;
        button.disabled = value < today || isWeekend(dayAt);
        button.setAttribute("aria-label", dayFormat.format(dayAt));
        button.setAttribute("aria-pressed", String(value === selected));
        if (value === today) button.setAttribute("aria-current", "date");
        calendarDays.append(button);
      }
      if (first) {
        const day = calendarDays.querySelector('[aria-pressed="true"]:enabled') ||
          calendarDays.querySelector('[aria-current="date"]:enabled, button:enabled');
        day?.focus();
      }
    }

    function stepCalendar(delta) {
      const previousFocused = document.activeElement === calendarPrev;
      shownMonth.setUTCMonth(shownMonth.getUTCMonth() + delta);
      renderCalendar();
      if (calendarPrev.disabled && previousFocused) get("calendar-next").focus();
    }
    calendarPrev.addEventListener("click", () => stepCalendar(-1));
    get("calendar-next").addEventListener("click", () => stepCalendar(1));
    calendarDays.addEventListener("click", event => {
      const value = event.target.dataset.date;
      if (!value) return;
      calendarRow.querySelector('[name="date"]').value = value;
      touched.add(calendarRow.querySelector(".calendar-trigger"));
      calendar.close();
    });

    let pressedBackdrop = false;
    calendar.addEventListener("pointerdown", event => {
      pressedBackdrop = hitsBackdrop(calendar, event);
    });
    calendar.addEventListener("click", event => {
      if (pressedBackdrop && hitsBackdrop(calendar, event)) calendar.close();
      pressedBackdrop = false;
    });
    calendar.addEventListener("close", () => {
      const trigger = calendarRow.querySelector(".calendar-trigger");
      pressedBackdrop = false;
      validateWindow(calendarRow);
      trigger.focus();
      calendarRow = null;
    });

    function validateWindow(row, force = false) {
      const isoDate = row.querySelector('[name="date"]').value;
      const trigger = row.querySelector(".calendar-trigger");
      const from = row.querySelector('[name="from"]');
      const duration = row.querySelector('[name="duration"]');
      const [today, time] = moscowNow();
      const dateText = !isoDate ? chooseDate : russian ? isoDate.split("-").reverse().join(".") :
        selectedDateFormat.format(new Date(`${isoDate}T00:00:00Z`));
      trigger.textContent = dateText;
      trigger.setAttribute("aria-label", isoDate ? withValue(copy.changeDate, dateText) : dateText);

      const dateError = !isoDate ? copy.dateRequired :
        isoDate < today ? copy.datePast :
        isWeekend(new Date(`${isoDate}T00:00:00Z`)) ? copy.weekdayRequired : "";
      const start = from.value;
      for (const option of from.options) {
        option.disabled = !option.value || (isoDate === today && option.value <= time);
      }
      const noTimes = isoDate === today && time >= startTimes.at(-1);
      const startError = noTimes ? copy.noTimes :
        !start ? copy.startRequired :
        from.selectedOptions[0]?.disabled ? copy.startPast : "";
      const durationError = duration.value ? "" : copy.durationRequired;
      fieldError(trigger, dateError, force);
      fieldError(from, startError, force || noTimes);
      fieldError(duration, durationError, force);

      const [hour, minute] = start.split(":").map(Number);
      const end = start && !startError && duration.value ? clockLabel(hour * 60 + minute + Number(duration.value)) : "";
      const endDisplay = row.querySelector(".window-end");
      endDisplay.hidden = !end;
      endDisplay.textContent = end ? withValue(copy.endTime, end) : "";
      return {
        value: { date: isoDate, from: start, to: end },
        invalid: dateError ? trigger : startError ? from : durationError ? duration : null,
      };
    }

    function refreshWindowButtons() {
      const rows = windows.querySelectorAll(".time-window");
      addWindow.disabled = rows.length >= maxWindows;
      rows.forEach(row => { row.querySelector(".remove-window").hidden = rows.length === 1; });
    }

    function appendWindow(focus = false) {
      const row = get("window-template").content.firstElementChild.cloneNode(true);
      const date = row.querySelector('[name="date"]');
      const trigger = row.querySelector(".calendar-trigger");
      const from = row.querySelector('[name="from"]');
      from.append(...startTimes.map(time => new Option(time, time)));
      trigger.addEventListener("click", () => {
        calendarRow = row;
        const [today] = moscowNow();
        shownMonth = new Date(`${(date.value || today).slice(0, 7)}-01T00:00:00Z`);
        calendar.showModal();
        renderCalendar(true);
      });
      const refreshTime = event => {
        if (!event.target.matches("select")) return;
        touched.add(event.target);
        validateWindow(row);
      };
      row.addEventListener("change", refreshTime);
      row.addEventListener("focusout", refreshTime);
      from.addEventListener("focus", () => validateWindow(row));
      row.querySelector(".remove-window").addEventListener("click", () => {
        row.remove();
        refreshWindowButtons();
        addWindow.focus();
      });
      windows.append(row);
      validateWindow(row);
      refreshWindowButtons();
      if (focus) trigger.focus();
    }

    addWindow.addEventListener("click", () => appendWindow(true));

    function requestStatus(message, error = false) {
      const status = get("request-status");
      status.textContent = message;
      status.classList.toggle("error", error);
    }

    const notice = get("request-notice");
    const noticeTitle = get("request-notice-title");
    const noticeMessage = get("request-notice-message");
    const noticeTitles = {
      pending: copy.pendingTitle,
      success: copy.successTitle,
      error: copy.errorTitle
    };
    let noticeTimeout;
    let pointerStartedOutside = false;

    function closeNotice() {
      window.clearTimeout(noticeTimeout);
      pointerStartedOutside = false;
      if (notice.open) notice.close();
    }

    get("close-request-notice").addEventListener("click", closeNotice);
    notice.addEventListener("cancel", event => {
      event.preventDefault();
      closeNotice();
    });
    notice.addEventListener("pointerdown", event => {
      pointerStartedOutside = hitsBackdrop(notice, event);
    });
    notice.addEventListener("click", event => {
      if (pointerStartedOutside && hitsBackdrop(notice, event)) closeNotice();
      pointerStartedOutside = false;
    });

    function showRequestNotice(state, message) {
      if (typeof notice.showModal === "function") {
        notice.dataset.state = state;
        noticeTitle.textContent = noticeTitles[state];
        noticeMessage.textContent = message;
        if (!notice.open) notice.showModal();
        window.clearTimeout(noticeTimeout);
        noticeTimeout = window.setTimeout(closeNotice, 5000);
      }
      // Keep the result available near the form after the dialog is dismissed.
      requestStatus(state === "success" ? withValue(copy.successInline, message) : message, state === "error");
    }

    const submit = get("submit-request");
    const captchaError = copy.captchaFailed;
    const captchaUnavailable = copy.captchaUnavailable;
    const canSubmit = location.protocol !== "file:" && window.isSecureContext;
    if (canSubmit) {
      const api = new URL(requestForm.dataset.api, location.href);
      requestForm.action = new URL("requests", api);
      captcha.setAttribute("challenge", new URL("challenge", api).href);
      customElements.whenDefined("altcha-widget").then(() => {
        captcha.configure({ formatError: () => captchaError });
        submit.disabled = false;
        requestStatus("");
      });
    } else {
      captcha.hidden = true;
      requestStatus(captchaUnavailable);
    }

    requestForm.addEventListener("submit", async event => {
      event.preventDefault();
      if (!canSubmit || submit.disabled) return;
      const rows = Array.from(windows.querySelectorAll(".time-window"));
      const missingContact = contacts.map(field => validateContact(field, true)).find(Boolean);
      const missingChannel = validateContactChannels(true);
      const availability = rows.map(row => validateWindow(row, true));
      const invalid = missingContact || missingChannel || availability.find(window => window.invalid)?.invalid;
      if (invalid) {
        invalid.focus();
        return;
      }

      const formData = new FormData(requestForm);
      const contact = Object.fromEntries(formData);
      if (!contact.altcha) {
        showRequestNotice("error", copy.captchaRequired);
        return;
      }
      const payload = {
        name: contact.name.trim(),
        surname: contact.surname.trim(),
        phone: contact.phone.trim(),
        email: contact.email.trim(),
        telegram: contact.telegram.trim(),
        max_contact: contact.max_contact.trim(),
        organization: contact.organization.trim(),
        message: contact.message.trim(),
        website: contact.website,
        windows: availability.map(window => window.value),
        topics: formData.getAll("topics"),
      };
      const content = JSON.stringify(payload);
      if (content !== previousRequest?.content) {
        previousRequest = { content, id: crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("") };
      }

      showRequestNotice("pending", copy.sending);
      submit.disabled = true;
      try {
        const response = await fetch(requestForm.action, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, id: previousRequest.id, captcha: contact.altcha })
        });
        const result = await response.json();
        if (!response.ok || !result.ok) {
          if (result.code === "captcha") captcha.reset();
          const error = russian && typeof result.error === "string" && /[а-яё]/i.test(result.error) ? result.error :
            result.code === "captcha" ? copy.captchaRetry : copy.sendFailed;
          showRequestNotice("error", error);
          return;
        }
        requestForm.reset();
        for (const field of contacts) {
          touched.delete(field);
          fieldError(field, "", true);
        }
        showContactChannelError(false);
        captcha.reset();
        windows.replaceChildren();
        appendWindow();
        previousRequest = null;
        showRequestNotice("success", copy.callback);
      } catch {
        showRequestNotice("error", copy.networkFailed);
      } finally {
        submit.disabled = false;
      }
    });

    appendWindow();
  }

  initRequestForm();
})();
