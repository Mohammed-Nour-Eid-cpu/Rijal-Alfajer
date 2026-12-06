(() => {
  "use strict";

  const STORAGE_KEY = "rijal-alfajr-data-v1";
  const LETTERS = ["ا", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر", "ز", "س", "ش", "ص", "ض", "ط", "ظ", "ع", "غ", "ف", "ق", "ك", "ل", "م", "ن", "ه", "و", "ي"];
  const ARABIC_DIGITS = new Intl.NumberFormat("ar");
  const DATE_DIGITS = new Intl.NumberFormat("ar", { useGrouping: false });
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const today = localDateString(new Date());
  let state = loadState();
  let selectedDate = today;
  let pickerMode = "gregorian";
  let pickerSelectedDate = today;
  let calendarAnchorDate = today;
  let draftPresent = new Set();
  let editingStudentId = null;
  let pendingDelete = null;
  const expandedLetters = new Set();
  let studentLetterGroupId = 0;
  let toastTimer;
  let deferredInstallPrompt = null;
  let activeView = "attendance";
  const searchByView = { attendance: "", records: "", statistics: "" };

  function localDateString(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function cleanState(raw) {
    const students = Array.isArray(raw.students) ? raw.students
      .filter(item => item && typeof item.id === "string" && typeof item.name === "string" && item.name.trim())
      .map(item => ({ id: item.id, name: item.name.trim() })) : [];
    const attendance = {};
    if (raw.attendance && typeof raw.attendance === "object" && !Array.isArray(raw.attendance)) {
      for (const [date, record] of Object.entries(raw.attendance)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !record || !Array.isArray(record.present)) continue;
        attendance[date] = { present: [...new Set(record.present.filter(id => students.some(student => student.id === id)))] };
      }
    }
    return { students, attendance };
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? cleanState(JSON.parse(saved)) : { students: [], attendance: {} };
    } catch (error) {
      console.error("تعذر تحميل بيانات رجال الفجر:", error);
      return { students: [], attendance: {} };
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      console.error("تعذر حفظ البيانات محليًا:", error);
      showToast("تعذر الحفظ. تحقق من مساحة التخزين في المتصفح.");
      return false;
    }
  }

  // توحيد الحروف هنا يجعل البحث ومنع التكرار والتجميع متسقة في كل الأقسام.
  function normalize(value) {
    return String(value).normalize("NFD")
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/[ىئ]/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/[ـ]/g, "")
      .trim()
      .toLocaleLowerCase("ar");
  }

  function firstLetter(name) {
    const first = normalize(name).replace(/^[^\p{L}\p{N}]+/u, "").charAt(0);
    if (first === "ء") return "ا";
    return LETTERS.includes(first) ? first : "#";
  }

  function sortStudents(list) {
    return [...list].sort((a, b) => a.name.localeCompare(b.name, "ar", { sensitivity: "base" }));
  }

  function groupStudents(list) {
    const groups = new Map(LETTERS.map(letter => [letter, []]));
    groups.set("#", []);
    for (const student of sortStudents(list)) groups.get(firstLetter(student.name)).push(student);
    return [...groups.entries()].filter(([, members]) => members.length);
  }

  function renderStudentLetterGroups(students, buttonClass, interactive = true) {
    return groupStudents(students).map(([letter, members]) => {
      const contentId = `student-letter-content-${studentLetterGroupId++}`;
      const entries = members.map(student => {
        const name = escapeHTML(student.name);
        return interactive
          ? `<button class="${buttonClass}" type="button" data-student-stat="${escapeHTML(student.id)}">${name}</button>`
          : `<span class="${buttonClass}">${name}</span>`;
      }).join("");
      return `
      <div class="student-letter-group">
        <button class="student-letter-heading" type="button" aria-expanded="false" aria-controls="${contentId}">
          <span class="student-letter-symbol">${escapeHTML(letter === "#" ? "؟" : letter)}</span>
          <span class="student-letter-count">${digits(members.length)} ${members.length === 1 ? "اسم" : "أسماء"}</span>
        </button>
        <div class="student-letter-content" id="${contentId}"><div class="student-letter-content-inner">
          ${entries}
        </div></div>
      </div>`;
    }).join("");
  }

  function toggleStudentLetterGroup(button) {
    const group = button.closest(".student-letter-group");
    const expanded = button.getAttribute("aria-expanded") === "true";
    group.classList.toggle("open", !expanded);
    button.setAttribute("aria-expanded", String(!expanded));
  }

  function digits(number) {
    return ARABIC_DIGITS.format(number);
  }

  function displayDate(date, withWeekday = true) {
    const parsed = new Date(`${date}T12:00:00`);
    return new Intl.DateTimeFormat("ar", {
      weekday: withWeekday ? "long" : undefined, year: "numeric", month: "long", day: "numeric"
    }).format(parsed);
  }

  function weekdayName(date) {
    return new Intl.DateTimeFormat("ar", { weekday: "long" }).format(new Date(`${date}T12:00:00`));
  }

  function hijriDate(date) {
    try {
      return new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura", {
        weekday: "long", year: "numeric", month: "long", day: "numeric"
      }).format(new Date(`${date}T12:00:00`));
    } catch (error) {
      console.warn("التقويم الهجري غير متاح في هذا المتصفح:", error);
      return "التاريخ الهجري غير متاح في هذا المتصفح";
    }
  }

  function compactDate(date, calendar) {
    const locale = calendar === "hijri" ? "en-u-ca-islamic-umalqura-nu-latn" : "en-u-nu-latn";
    const parts = new Intl.DateTimeFormat(locale, {
      year: "numeric", month: "numeric", day: "numeric"
    }).formatToParts(new Date(`${date}T12:00:00`));
    const part = type => DATE_DIGITS.format(Number(parts.find(item => item.type === type).value));
    return `${part("day")}/${part("month")}/${part("year")}`;
  }

  function dateFromString(value) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day, 12);
  }

  function addCalendarDays(date, amount) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount, 12);
  }

  function hijriNumericParts(date) {
    const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
      day: "numeric", month: "numeric", year: "numeric"
    }).formatToParts(date);
    return {
      day: Number(parts.find(part => part.type === "day").value),
      month: Number(parts.find(part => part.type === "month").value),
      year: Number(parts.find(part => part.type === "year").value)
    };
  }

  function hijriMonthKey(date) {
    const parts = hijriNumericParts(date);
    return `${parts.year}-${parts.month}`;
  }

  function hijriMonthDates(anchor) {
    const targetMonth = hijriMonthKey(dateFromString(anchor));
    let first = dateFromString(anchor);
    for (let count = 0; count < 31; count += 1) {
      const previous = addCalendarDays(first, -1);
      if (hijriMonthKey(previous) !== targetMonth) break;
      first = previous;
    }
    const dates = [];
    for (let count = 0; count < 31; count += 1) {
      const date = addCalendarDays(first, count);
      if (hijriMonthKey(date) !== targetMonth) break;
      dates.push(date);
    }
    return dates;
  }

  function updateDateDisplays() {
    $("#gregorianDateValue").textContent = compactDate(selectedDate, "gregorian");
    $("#hijriDateValue").textContent = compactDate(selectedDate, "hijri");
    $("#selectedWeekday").textContent = weekdayName(selectedDate);
    $("#gregorianDateButton").setAttribute("aria-label", `اختيار التاريخ الميلادي: ${displayDate(selectedDate, false)}`);
    $("#hijriDateButton").setAttribute("aria-label", `اختيار التاريخ الهجري: ${hijriDate(selectedDate)}`);
  }

  function updatePickerPreview() {
    $("#pickerGregorianPreview").textContent = displayDate(pickerSelectedDate, false);
    $("#pickerHijriPreview").textContent = hijriDate(pickerSelectedDate);
  }

  function renderCalendar() {
    const anchor = dateFromString(calendarAnchorDate);
    let dates;
    let title;
    if (pickerMode === "gregorian") {
      const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12);
      const length = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
      dates = Array.from({ length }, (_, index) => addCalendarDays(first, index));
      title = new Intl.DateTimeFormat("ar", { month: "long", year: "numeric" }).format(anchor);
    } else {
      dates = hijriMonthDates(calendarAnchorDate);
      title = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura", {
        month: "long", year: "numeric"
      }).format(anchor);
    }
    const cells = Array(dates[0].getDay()).fill(null).concat(dates);
    while (cells.length % 7) cells.push(null);
    const weekdayStart = new Date(2023, 0, 1, 12);
    $("#calendarWeekdays").innerHTML = Array.from({ length: 7 }, (_, index) => {
      const date = addCalendarDays(weekdayStart, index);
      return `<span>${escapeHTML(new Intl.DateTimeFormat("ar", { weekday: "short" }).format(date))}</span>`;
    }).join("");
    $("#calendarTitle").textContent = title;
    $("#calendarGrid").setAttribute("aria-label", title);
    $("#calendarGrid").innerHTML = cells.map(date => {
      if (!date) return '<span class="calendar-empty" aria-hidden="true"></span>';
      const value = localDateString(date);
      const day = pickerMode === "hijri" ? hijriNumericParts(date).day : date.getDate();
      const selected = value === pickerSelectedDate;
      const currentDay = value === today;
      return `<button class="calendar-day${selected ? " selected" : ""}${currentDay ? " today" : ""}" type="button" data-calendar-date="${value}" aria-pressed="${selected}" aria-label="${escapeHTML(displayDate(value, false))}، ${escapeHTML(hijriDate(value))}">${digits(day)}</button>`;
    }).join("");
    $$("[data-calendar-mode]", $("#datePickerDialog")).forEach(button => {
      button.setAttribute("aria-selected", String(button.dataset.calendarMode === pickerMode));
    });
    updatePickerPreview();
  }

  function openDatePicker(mode) {
    pickerMode = mode;
    pickerSelectedDate = selectedDate;
    calendarAnchorDate = selectedDate;
    renderCalendar();
    $("#datePickerDialog").showModal();
  }

  function shiftCalendarMonth(amount) {
    if (pickerMode === "gregorian") {
      const anchor = dateFromString(calendarAnchorDate);
      calendarAnchorDate = localDateString(new Date(anchor.getFullYear(), anchor.getMonth() + amount, 1, 12));
    } else {
      const dates = hijriMonthDates(calendarAnchorDate);
      const adjacent = addCalendarDays(amount < 0 ? dates[0] : dates[dates.length - 1], amount < 0 ? -1 : 1);
      calendarAnchorDate = localDateString(adjacent);
    }
    renderCalendar();
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
  }

  function positionDesktopSearch() {
    const panel = $("#headerSearchPanel");
    if (!window.matchMedia("(min-width: 768px)").matches) {
      panel.style.removeProperty("left");
      panel.style.removeProperty("top");
      return;
    }
    const hero = $(".hero").getBoundingClientRect();
    const toggle = $("#searchToggle").getBoundingClientRect();
    panel.style.left = `${toggle.right - hero.left + 8}px`;
    panel.style.top = `${toggle.top - hero.top + toggle.height / 2}px`;
  }

  function emptyState(title, message) {
    return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">۞</span><strong>${escapeHTML(title)}</strong><p>${escapeHTML(message)}</p></div>`;
  }

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function icon(name) {
    if (name === "edit") return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.5-1 10.8-10.8a2.1 2.1 0 0 0-3-3L5.5 16 4 20Z"/></svg>';
    if (name === "save") return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
    if (name === "cancel") return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg>';
  }

  function activeIds() {
    return new Set(draftPresent);
  }

  function checkMarkup(student, checked) {
    const id = `attendance-${student.id}`;
    return `<label class="check-wrap" for="${escapeHTML(id)}" aria-label="تسجيل حضور ${escapeHTML(student.name)}"><input id="${escapeHTML(id)}" type="checkbox" data-student-id="${escapeHTML(student.id)}" ${checked ? "checked" : ""}><span class="custom-check"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8"/></svg></span></label>`;
  }

  function renderAttendance() {
    const query = normalize($("#headerSearch").value);
    const matches = state.students.filter(student => normalize(student.name).includes(query));
    const selected = activeIds();
    const groups = groupStudents(matches);
    $("#attendanceList").innerHTML = groups.length ? groups.map(([letter, students]) => {
      const checkedCount = students.filter(student => selected.has(student.id)).length;
      const isAll = checkedCount === students.length && students.length > 0;
      const isPartial = checkedCount > 0 && !isAll;
      const contentId = `attendance-letter-content-${studentLetterGroupId++}`;
      const isExpanded = expandedLetters.has(letter);
      return `<div class="letter-group${isExpanded ? " open" : ""}" data-group="${escapeHTML(letter)}">
        <button class="group-heading" type="button" aria-expanded="${isExpanded}" aria-controls="${contentId}"><span class="group-title"><span class="letter-symbol">${escapeHTML(letter === "#" ? "؟" : letter)}</span></span><span class="group-count">${digits(students.length)} ${students.length === 1 ? "اسم" : "أسماء"}</span></button>
        <button class="secondary-button group-toggle${isPartial ? " partial" : ""}" type="button" data-letter="${escapeHTML(letter)}" aria-pressed="${isAll ? "true" : isPartial ? "mixed" : "false"}">${isAll ? "إلغاء الكل" : isPartial ? "محدد جزئيًا" : "تحديد الكل"}</button>
        <div class="group-rows" id="${contentId}"><div class="group-rows-inner">${students.map(student => {
          const isEditing = editingStudentId === student.id;
          const identity = isEditing
            ? `<form class="inline-edit-form" data-edit-form="${escapeHTML(student.id)}">
                <input class="inline-edit-input" data-edit-input type="text" maxlength="60" value="${escapeHTML(student.name)}" aria-label="تعديل اسم ${escapeHTML(student.name)}">
                <button class="tiny-action edit-save" type="submit" aria-label="حفظ الاسم" title="حفظ">${icon("save")}</button>
                <button class="tiny-action edit-cancel" type="button" data-cancel-edit aria-label="إلغاء تعديل الاسم" title="إلغاء">${icon("cancel")}</button>
              </form>`
            : `<label class="student-name" for="attendance-${escapeHTML(student.id)}">${escapeHTML(student.name)}</label><div class="row-actions">
                <button class="tiny-action" type="button" data-edit-student="${escapeHTML(student.id)}" aria-label="تعديل ${escapeHTML(student.name)}" title="تعديل">${icon("edit")}</button>
                <button class="tiny-action delete" type="button" data-delete-student="${escapeHTML(student.id)}" aria-label="حذف ${escapeHTML(student.name)}" title="حذف">${icon("delete")}</button>
              </div>`;
          return `<div class="student-row attendance-row">${identity}${checkMarkup(student, selected.has(student.id))}</div>`;
        }).join("")}</div></div>
      </div>`;
    }).join("") : emptyState(query ? "لا توجد نتائج" : "لا توجد أسماء بعد", query ? "جرّب البحث بكلمات أخرى." : "أضف أول طالب من زر «إضافة طالب» أعلاه.");
    $("#presentCount").textContent = digits(selected.size);
    $("#totalCount").textContent = digits(state.students.length);
    const allPresent = state.students.length > 0 && state.students.every(student => selected.has(student.id));
    const partiallyPresent = selected.size > 0 && !allPresent;
    $("#toggleAll").textContent = allPresent ? "إلغاء تحديد الكل" : partiallyPresent ? "محدد جزئيًا" : "تحديد الكل";
    $("#toggleAll").setAttribute("aria-pressed", allPresent ? "true" : partiallyPresent ? "mixed" : "false");
    $("#toggleAll").classList.toggle("partial", partiallyPresent);
  }

  function setAttendanceDate(date) {
    selectedDate = date || today;
    draftPresent = new Set(state.attendance[selectedDate]?.present || []);
    updateDateDisplays();
    renderAttendance();
  }

  function renderStats() {
    const dates = Object.keys(state.attendance);
    const totalOpportunities = dates.length * state.students.length;
    const totalPresent = dates.reduce((sum, date) => sum + state.attendance[date].present.length, 0);
    const overallPercent = totalOpportunities ? Math.round(totalPresent / totalOpportunities * 100) : 0;
    const daysLabel = dates.length === 1 ? "يوم مسجل" : "أيام مسجلة";
    $("#statistics").innerHTML = `
      <div class="stat-card"><span class="stat-icon">☾</span><div><strong>${digits(dates.length)}</strong><span>${daysLabel}</span></div></div>
      <div class="stat-card"><span class="stat-icon">♙</span><div><strong>${digits(state.students.length)}</strong><span>إجمالي الطلاب</span></div></div>
      <div class="stat-card"><span class="stat-icon">٪</span><div><strong>${digits(overallPercent)}٪</strong><span>نسبة حضور جميع الطلاب</span><small class="stat-detail">${digits(totalPresent)} من ${digits(totalOpportunities)} فرصة حضور</small></div></div>`;
    const query = normalize($("#headerSearch").value);
    const students = state.students.filter(student => normalize(student.name).includes(query));
    const list = students.length
      ? `<div class="student-letter-list">${renderStudentLetterGroups(students, "student-stat-trigger")}</div>`
      : emptyState(query ? "لا توجد نتائج" : "لا توجد أسماء بعد", query ? "جرّب البحث باسم آخر." : "أضف أول طالب من قسم الحضور.");
    $("#studentStats").innerHTML = `<div class="student-stats card"><h3>نسبة حضور كل طالب</h3>${list}</div>`;
  }

  function openStudentStats(studentId) {
    const student = state.students.find(item => item.id === studentId);
    if (!student) return;
    const dates = Object.keys(state.attendance).sort();
    const attended = dates.filter(date => state.attendance[date].present.includes(student.id)).length;
    const total = dates.length;
    const percent = total ? Math.round(attended / total * 100) : 0;
    $("#studentStatsTitle").textContent = student.name;
    $("#studentStatsPercent").textContent = `${digits(percent)}٪`;
    $("#studentStatsCount").textContent = `${digits(attended)} من ${digits(total)} ${total === 1 ? "يوم مسجل" : "أيام مسجلة"}`;
    $("#studentStatsPeriod").textContent = dates.length
      ? `يُحتسب من أقدم يوم مسجل: ${displayDate(dates[0], false)}.`
      : "لا توجد أيام حضور مسجلة بعد.";
    $("#studentStatsProgress").style.width = `${percent}%`;
    $("#studentStatsDialog").showModal();
  }

  function renderRecords() {
    renderStats();
    const query = normalize($("#headerSearch").value);
    const exactStudent = query ? state.students.find(student => normalize(student.name) === query) : null;
    const matchingStudents = exactStudent ? [exactStudent]
      : query ? state.students.filter(student => normalize(student.name).includes(query)) : [];
    const records = Object.entries(state.attendance).sort(([a], [b]) => b.localeCompare(a));
    const matchingIds = new Set(matchingStudents.map(student => student.id));
    const matchedDates = matchingStudents.length
      ? records.filter(([, record]) => record.present.some(id => matchingIds.has(id))) : [];
    let filtered = records;
    if (query) {
      if (matchingStudents.length) filtered = matchedDates;
      else filtered = records.filter(([date]) => normalize(displayDate(date)).includes(query) || normalize(date).includes(query));
    }
    const statsNote = matchingStudents.length
      ? `<p class="search-result-note">${matchingStudents.length === 1 ? escapeHTML(matchingStudents[0].name) : `نتائج الأسماء: ${matchingStudents.map(student => escapeHTML(student.name)).join("، ")}`} حضر ${digits(matchedDates.length)} ${matchedDates.length === 1 ? "يوم" : "أيام"}.</p>` : "";
    $("#recordsList").innerHTML = statsNote + (filtered.length ? filtered.map(([date, record]) => {
      const names = record.present.map(id => state.students.find(student => student.id === id)).filter(Boolean);
      const attendees = sortStudents(names);
      return `<article class="record-card" data-record-date="${escapeHTML(date)}">
        <button class="record-head" type="button" aria-expanded="false">
          <span class="record-date-icon" aria-hidden="true">☼</span>
          <span class="record-main"><strong>${escapeHTML(displayDate(date))}</strong><small>${escapeHTML(hijriDate(date))}</small></span>
          <span class="record-count">${digits(attendees.length)} حاضر</span>
          <svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <div class="record-details"><div class="record-details-inner">
          <div class="attendee-list">${attendees.length ? renderStudentLetterGroups(attendees, "attendee-name", false) : '<span class="group-count">لا يوجد حضور مسجل لهذا اليوم.</span>'}</div>
          <div class="record-actions"><button class="secondary-button" type="button" data-edit-date="${escapeHTML(date)}">تعديل الحضور</button><button class="secondary-button" type="button" data-delete-date="${escapeHTML(date)}">حذف اليوم</button></div>
        </div></div>
      </article>`;
    }).join("") : emptyState(query ? "لا توجد نتائج" : "لا توجد سجلات بعد", query ? "لم نعثر على أيام تطابق البحث." : "احفظ أول حضور من قسم تسجيل الحضور."));
  }

  function refreshVisible() {
    if (activeView === "attendance") renderAttendance();
    if (activeView === "records") renderRecords();
    if (activeView === "statistics") renderStats();
  }

  function switchView(name) {
    searchByView[activeView] = $("#headerSearch").value;
    activeView = name;
    const search = $("#headerSearch");
    search.value = searchByView[name];
    search.placeholder = name === "records" ? "ابحث بتاريخ أو باسم طالب..." : name === "statistics" ? "ابحث عن اسم طالب..." : "ابحث عن اسم...";
    search.setAttribute("aria-label", name === "records" ? "البحث في سجل الحضور" : name === "statistics" ? "البحث في إحصاءات الطلاب" : "البحث عن اسم");
    $(".clear-search", $("#headerSearchPanel")).hidden = !search.value;
    $("#attendanceSaveBar").hidden = name !== "attendance";
    $$(".view").forEach(view => {
      const active = view.id === `view-${name}`;
      view.hidden = !active;
      view.classList.toggle("active", active);
    });
    $$(".nav-item").forEach(button => {
      const active = button.dataset.view === name;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (name === "attendance") renderAttendance();
    if (name === "records") renderRecords();
    if (name === "statistics") renderStats();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function addStudent(name) {
    const trimmed = name.trim();
    if (!trimmed) return showToast("اكتب اسم الطالب أولًا.");
    if (state.students.some(student => normalize(student.name) === normalize(trimmed))) return showToast("هذا الاسم مُضاف مسبقًا.");
    state.students.push({ id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`, name: trimmed });
    if (!persist()) {
      state.students.pop();
      return;
    }
    searchByView.attendance = "";
    $("#headerSearch").value = "";
    $(".clear-search", $("#headerSearchPanel")).hidden = true;
    $("#studentName").value = "";
    $("#addStudentForm").hidden = true;
    $("#toggleAddStudent").setAttribute("aria-expanded", "false");
    $("#toggleAddStudent").textContent = "إضافة طالب";
    renderAttendance();
    renderRecords();
    showToast("أُضيف الاسم بنجاح.");
  }

  function editStudent(id) {
    const student = state.students.find(item => item.id === id);
    if (!student) return;
    editingStudentId = id;
    renderAttendance();
    const input = $('[data-edit-input]', $("#attendanceList"));
    input.focus();
    input.select();
  }

  function saveStudentEdit(id, value) {
    const student = state.students.find(item => item.id === id);
    if (!student) return;
    const name = value.trim();
    if (!name) return showToast("لا يمكن أن يكون الاسم فارغًا.");
    if (state.students.some(item => item.id !== id && normalize(item.name) === normalize(name))) return showToast("يوجد طالب بهذا الاسم بالفعل.");
    const previous = student.name;
    if (previous === name) {
      editingStudentId = null;
      renderAttendance();
      return;
    }
    student.name = name;
    if (!persist()) {
      student.name = previous;
      return;
    }
    editingStudentId = null;
    renderAttendance();
    renderRecords();
    showToast("تم تعديل الاسم.");
  }

  function requestDeleteStudent(id) {
    const student = state.students.find(item => item.id === id);
    if (!student) return;
    pendingDelete = { type: "student", id };
    $("#confirmDeleteTitle").textContent = "تأكيد حذف الطالب";
    $("#confirmDeleteMessage").textContent = `هل تريد حذف "${student.name}"؟ سيُحذف الاسم من سجلات الحضور السابقة أيضًا.`;
    $("#confirmDelete").textContent = "حذف الطالب";
    $("#confirmDeleteDialog").showModal();
  }

  function requestDeleteRecord(date) {
    if (!state.attendance[date]) return;
    pendingDelete = { type: "record", id: date };
    $("#confirmDeleteTitle").textContent = "تأكيد حذف السجل";
    $("#confirmDeleteMessage").textContent = `هل تريد حذف سجل يوم ${displayDate(date, false)}؟`;
    $("#confirmDelete").textContent = "حذف السجل";
    $("#confirmDeleteDialog").showModal();
  }

  function deleteStudent(id) {
    const student = state.students.find(item => item.id === id);
    if (!student) return;
    const previousStudents = state.students;
    const previousAttendance = state.attendance;
    const previousDraft = draftPresent;
    state.students = state.students.filter(item => item.id !== id);
    state.attendance = Object.fromEntries(Object.entries(state.attendance).map(([date, record]) => [
      date, { present: record.present.filter(studentId => studentId !== id) }
    ]));
    draftPresent = new Set(draftPresent);
    draftPresent.delete(id);
    if (!persist()) {
      state.students = previousStudents;
      state.attendance = previousAttendance;
      draftPresent = previousDraft;
      return;
    }
    editingStudentId = null;
    renderAttendance();
    renderRecords();
    showToast("تم حذف الطالب.");
  }

  function updateGroupChecks(section) {
    const checkboxes = $$('input[type="checkbox"][data-student-id]', section);
    const groups = $$(".letter-group", section);
    for (const group of groups) {
      const boxes = $$('input[type="checkbox"]', group);
      const checked = boxes.filter(box => box.checked).length;
      const button = $(".group-toggle", group);
      if (button) {
        const all = boxes.length > 0 && checked === boxes.length;
        const partial = checked > 0 && !all;
        button.textContent = all ? "إلغاء الكل" : partial ? "محدد جزئيًا" : "تحديد الكل";
        button.setAttribute("aria-pressed", all ? "true" : partial ? "mixed" : "false");
        button.classList.toggle("partial", checked > 0 && !all);
      }
    }
    const selected = activeIds();
    $("#presentCount").textContent = digits(selected.size);
    const all = state.students.length > 0 && state.students.every(student => selected.has(student.id));
    const partial = selected.size > 0 && !all;
    $("#toggleAll").textContent = all ? "إلغاء تحديد الكل" : partial ? "محدد جزئيًا" : "تحديد الكل";
    $("#toggleAll").setAttribute("aria-pressed", all ? "true" : partial ? "mixed" : "false");
    $("#toggleAll").classList.toggle("partial", partial);
    checkboxes.forEach(box => {
      box.indeterminate = false;
    });
  }

  function saveAttendance() {
    if (!state.students.length) {
      showToast("لا يوجد طلاب لحفظ حضورهم.");
      return;
    }
    const present = [...activeIds()];
    if (!present.length) {
      showToast("حدد طالبًا واحدًا على الأقل قبل الحفظ.");
      return;
    }
    const previous = state.attendance[selectedDate];
    state.attendance[selectedDate] = { present };
    if (!persist()) {
      if (previous) state.attendance[selectedDate] = previous;
      else delete state.attendance[selectedDate];
      return;
    }
    showToast("حُفظ حضور هذا اليوم بنجاح.");
  }

  function deleteRecord(date) {
    const previous = state.attendance[date];
    delete state.attendance[date];
    if (!persist()) {
      state.attendance[date] = previous;
      return;
    }
    renderRecords();
    showToast("تم حذف سجل اليوم.");
  }

  $("#addStudentForm").addEventListener("submit", event => {
    event.preventDefault();
    addStudent($("#studentName").value);
  });
  $("#toggleAddStudent").addEventListener("click", event => {
    const form = $("#addStudentForm");
    form.hidden = !form.hidden;
    const expanded = !form.hidden;
    event.currentTarget.setAttribute("aria-expanded", String(expanded));
    event.currentTarget.textContent = expanded ? "إلغاء" : "إضافة طالب";
    if (expanded) $("#studentName").focus();
    else $("#studentName").value = "";
  });
  $("#headerSearch").addEventListener("input", () => {
    searchByView[activeView] = $("#headerSearch").value;
    if (activeView === "attendance") renderAttendance();
    else if (activeView === "records") renderRecords();
    else renderStats();
  });
  $("#searchToggle").addEventListener("click", () => {
    const panel = $("#headerSearchPanel");
    const opening = panel.hidden;
    if (opening) positionDesktopSearch();
    panel.hidden = !opening;
    $("#searchToggle").setAttribute("aria-expanded", String(opening));
    $("#searchToggle").setAttribute("aria-label", opening ? "إغلاق البحث" : "فتح البحث");
    if (opening) $("#headerSearch").focus();
    else {
      $("#headerSearch").value = "";
      searchByView[activeView] = "";
      $(".clear-search", panel).hidden = true;
      refreshVisible();
    }
  });
  window.addEventListener("resize", () => {
    if (!$("#headerSearchPanel").hidden) positionDesktopSearch();
  });
  $("#gregorianDateButton").addEventListener("click", () => openDatePicker("gregorian"));
  $("#hijriDateButton").addEventListener("click", () => openDatePicker("hijri"));
  $$("[data-calendar-mode]", $("#datePickerDialog")).forEach(button => button.addEventListener("click", () => {
    pickerMode = button.dataset.calendarMode;
    calendarAnchorDate = pickerSelectedDate;
    renderCalendar();
  }));
  $("#calendarPrevious").addEventListener("click", () => shiftCalendarMonth(-1));
  $("#calendarNext").addEventListener("click", () => shiftCalendarMonth(1));
  $("#calendarGrid").addEventListener("click", event => {
    const button = event.target.closest("[data-calendar-date]");
    if (!button) return;
    pickerSelectedDate = button.dataset.calendarDate;
    calendarAnchorDate = pickerSelectedDate;
    renderCalendar();
  });
  $("#applyDatePicker").addEventListener("click", () => {
    const date = pickerSelectedDate;
    $("#datePickerDialog").close();
    setAttendanceDate(date);
  });
  $("#cancelDatePicker").addEventListener("click", () => $("#datePickerDialog").close());
  $("#closeDatePicker").addEventListener("click", () => $("#datePickerDialog").close());
  $("#attendanceList").addEventListener("change", event => {
    const box = event.target.closest('input[type="checkbox"][data-student-id]');
    if (!box) return;
    const current = activeIds();
    if (box.checked) current.add(box.dataset.studentId);
    else current.delete(box.dataset.studentId);
    draftPresent = current;
    updateGroupChecks($("#attendanceList"));
  });
  $("#attendanceList").addEventListener("click", event => {
    const heading = event.target.closest(".group-heading");
    if (heading) {
      const group = heading.closest(".letter-group");
      const isExpanded = group.classList.toggle("open");
      heading.setAttribute("aria-expanded", String(isExpanded));
      if (isExpanded) expandedLetters.add(group.dataset.group);
      else expandedLetters.delete(group.dataset.group);
      return;
    }
    const cancelEdit = event.target.closest("[data-cancel-edit]");
    if (cancelEdit) {
      editingStudentId = null;
      renderAttendance();
      return;
    }
    const edit = event.target.closest("[data-edit-student]");
    const remove = event.target.closest("[data-delete-student]");
    if (edit) {
      editStudent(edit.dataset.editStudent);
      return;
    }
    if (remove) {
      requestDeleteStudent(remove.dataset.deleteStudent);
      return;
    }
    const button = event.target.closest(".group-toggle");
    if (!button) return;
    const group = button.closest(".letter-group");
    const boxes = $$('input[type="checkbox"][data-student-id]', group);
    const makeChecked = boxes.some(box => !box.checked);
    const current = activeIds();
    boxes.forEach(box => {
      box.checked = makeChecked;
      if (makeChecked) current.add(box.dataset.studentId);
      else current.delete(box.dataset.studentId);
    });
    draftPresent = current;
    updateGroupChecks($("#attendanceList"));
  });
  $("#attendanceList").addEventListener("submit", event => {
    const form = event.target.closest("[data-edit-form]");
    if (!form) return;
    event.preventDefault();
    saveStudentEdit(form.dataset.editForm, $("[data-edit-input]", form).value);
  });
  $("#cancelDelete").addEventListener("click", () => $("#confirmDeleteDialog").close());
  $("#confirmDelete").addEventListener("click", () => {
    const action = pendingDelete;
    $("#confirmDeleteDialog").close();
    pendingDelete = null;
    if (!action) return;
    if (action.type === "student") deleteStudent(action.id);
    else deleteRecord(action.id);
  });
  $("#confirmDeleteDialog").addEventListener("close", () => {
    pendingDelete = null;
  });
  $("#closeStudentStatsDialog").addEventListener("click", () => $("#studentStatsDialog").close());
  $("#studentStats").addEventListener("click", event => {
    const letterHeading = event.target.closest(".student-letter-heading");
    if (letterHeading) {
      toggleStudentLetterGroup(letterHeading);
      return;
    }
    const button = event.target.closest("[data-student-stat]");
    if (button) openStudentStats(button.dataset.studentStat);
  });
  $("#toggleAll").addEventListener("click", () => {
    const current = activeIds();
    const all = state.students.length > 0 && state.students.every(student => current.has(student.id));
    draftPresent = new Set(all ? [] : state.students.map(student => student.id));
    renderAttendance();
  });
  $("#saveAttendance").addEventListener("click", saveAttendance);
  $("#recordsList").addEventListener("click", event => {
    const letterHeading = event.target.closest(".student-letter-heading");
    if (letterHeading) {
      toggleStudentLetterGroup(letterHeading);
      return;
    }
    const editButton = event.target.closest("[data-edit-date]");
    const deleteButton = event.target.closest("[data-delete-date]");
    if (editButton) {
      setAttendanceDate(editButton.dataset.editDate);
      switchView("attendance");
    } else if (deleteButton) requestDeleteRecord(deleteButton.dataset.deleteDate);
    else {
      const head = event.target.closest(".record-head");
      if (head) {
        const card = head.closest(".record-card");
        card.classList.toggle("open");
        head.setAttribute("aria-expanded", String(card.classList.contains("open")));
      }
    }
  });
  $$(".nav-item").forEach(button => button.addEventListener("click", () => switchView(button.dataset.view)));
  $$(".clear-search").forEach(button => {
    const input = button.parentElement.querySelector("input");
    input.addEventListener("input", () => { button.hidden = !input.value; });
    button.addEventListener("click", () => { input.value = ""; button.hidden = true; input.dispatchEvent(new Event("input")); input.focus(); });
  });

  setAttendanceDate(today);
  renderRecords();
  $(".clear-search", $("#headerSearchPanel")).hidden = true;
  $("#attendanceSaveBar").hidden = false;
  setTimeout(() => $("#welcome").classList.add("hidden"), 2700);

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (isIOS && !isStandalone && !sessionStorage.getItem("ios-hint-shown")) {
    setTimeout(() => {
      $("#iosDialog").showModal();
      sessionStorage.setItem("ios-hint-shown", "1");
    }, 3100);
  }
  $("#closeIosDialog").addEventListener("click", () => $("#iosDialog").close());

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    $("#installButton").hidden = false;
  });
  $("#installButton").addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $("#installButton").hidden = true;
  });
  window.addEventListener("appinstalled", () => {
    $("#installButton").hidden = true;
    showToast("تم تثبيت رجال الفجر.");
  });

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(error => {
        console.error("تعذر تسجيل Service Worker:", error);
      });
    });
  }
})();
