function setText(id, value) {
  $(id).textContent = value;
}

function renderYearSelect() {
  const years = new Set();

  for (let y = now.getFullYear() - 5;
    y <= now.getFullYear() + 10; y++) {
    years.add(y);
  }

  Object.keys(db.shifts).forEach(k =>
    years.add(Number(k.slice(0, 4)))
  );

  Object.keys(db.payroll).forEach(k =>
    years.add(Number(k.slice(0, 4)))
  );

  years.add(year);

  $("yearSelect").innerHTML = [...years]
    .sort((a, b) => a - b)
    .map(y => `<option value="${y}">${y}年</option>`)
    .join("");

  $("yearSelect").value = year;
}

function showPage(page) {
  document.querySelectorAll(".page").forEach(el => {
    el.classList.toggle("active", el.id === page);
  });

  document.querySelectorAll(".nav").forEach(el => {
    el.classList.toggle("active", el.dataset.page === page);
  });

  const titles = {
    home: "ホーム",
    calendar: "カレンダー",
    payroll: "給与明細",
    analysis: "収入分析",
    leave: "有給管理",
    settings: "設定"
  };

  setText("pageTitle", titles[page]);
  window.scrollTo(0, 0);
}

function loadSettings() {
  const s = db.settings;

  const fields = {
    settingWorkplace: s.workplace,
    settingWeekdayRate: s.weekdayRate,
    settingWeekendRate: s.weekendRate,
    settingClosing: s.closing,
    settingPayOffset: s.payOffset,
    settingPayDay: s.payDay,
    settingWeekStart: s.weekStart,
    settingOvertime: s.overtime,
    settingGoal: s.goal || "",
    settingAnnualLimit: s.annualLimit || "",
    settingMonthlyLimit: s.monthlyLimit || "",
    settingWeeklyLimit: s.weeklyLimit || ""
  };

  Object.entries(fields).forEach(([id, value]) => {
    $(id).value = value;
  });

  $("settingOvertimeEnabled").checked = s.overtimeEnabled;
  $("settingAverageWarning").checked = s.averageWarning;
  $("settingConsecutiveWarning").checked = s.consecutiveWarning;
}

function renderTemplateEditor() {
  const last = db.templates.at(-1);

  $("templateTable").innerHTML =
    [1, 2, 3, 4, 5, 6, 0].map(day => {
      const rule = last?.days[day];

      const rate = rule?.rate ??
        ([0, 6].includes(day)
          ? db.settings.weekendRate
          : db.settings.weekdayRate);

      return `
        <tr>
          <td>${weekdays[day]}</td>
          <td>
            <input type="checkbox" aria-label="${weekdays[day]}曜日 勤務" id="templateEnabled${day}"
              ${rule?.enabled ? "checked" : ""}>
          </td>
          <td>
            <input type="number" aria-label="${weekdays[day]}曜日 実働時間" id="templateHours${day}"
              min="0" max="24" step="0.25"
              value="${rule ? rule.minutes / 60 : 0}">
          </td>
          <td>
            <input type="number" aria-label="${weekdays[day]}曜日 時給" id="templateRate${day}"
              min="0" value="${rate}">
          </td>
          <td>
            <input type="number" aria-label="${weekdays[day]}曜日 交通費" id="templateTravel${day}"
              min="0" value="${rule?.travel ?? 0}">
          </td>
        </tr>
      `;
    }).join("");
}

function applyTemplate() {
  const start = $("templateStart").value;
  const end = $("templateEnd").value;

  if (!validRange(start, end)) {
    alert("適用期間を確認してください。");
    return;
  }

  const days = [];

  for (let i = 0; i < 7; i++) {
    const rule = {
      enabled: $("templateEnabled" + i).checked,
      minutes: Math.round(num($("templateHours" + i).value) * 60),
      rate: num($("templateRate" + i).value),
      travel: num($("templateTravel" + i).value)
    };

    if (
      rule.minutes < 0 || rule.minutes > 1440 ||
      rule.rate < 0 || rule.travel < 0
    ) {
      alert("基本シフトの入力を確認してください。");
      return;
    }

    days.push(rule);
  }

  db.templates.push({ start, end, days });

  save();
  renderAll();
  toast("基本シフトを適用しました");
}

function renderAll() {
  renderHome();
  renderCalendar();
  renderPayrollList();
  renderAnalysis();
  renderLeave();
}

function bindEvents() {
  document.querySelectorAll("[data-page]").forEach(el => {
    el.onclick = () => showPage(el.dataset.page);
  });

  document.querySelectorAll("[data-go]").forEach(el => {
    el.onclick = () => showPage(el.dataset.go);
  });

  document.querySelectorAll("[data-close]").forEach(el => {
    el.onclick = () => $(el.dataset.close).close();
  });

  $("yearSelect").onchange = () => {
    year = num($("yearSelect").value);

    $("templateStart").value = year + "-01-01";
    $("templateEnd").value = year + "-12-31";
    $("payrollMonth").value = monthKey(year, month);

    loadPayroll();
    renderAll();
  };

  function changeMonth(delta) {
    const date = new Date(year, month + delta, 1);

    year = date.getFullYear();
    month = date.getMonth();

    renderYearSelect();
    renderAll();
  }

  $("prevMonth").onclick = () => changeMonth(-1);
  $("nextMonth").onclick = () => changeMonth(1);

  $("todayButton").onclick = () => {
    year = now.getFullYear();
    month = now.getMonth();

    renderYearSelect();
    renderAll();
  };

  $("shiftDialog").addEventListener("input", previewShift);
  $("saveShift").onclick = saveShift;

  $("setShiftOff").onclick = () => {
    db.shifts[editingDate] = {
      ...blankShift(editingDate),
      memo: $("shiftMemo").value || "休み"
    };

    save();
    $("shiftDialog").close();
    renderAll();
    toast("休みを登録しました");
  };

  $("restoreShift").onclick = () => {
    delete db.shifts[editingDate];

    save();
    $("shiftDialog").close();
    renderAll();
    toast("基本シフトに戻しました");
  };

  $("rangeOffButton").onclick = () => {
    $("rangeStart").value = dateKey(new Date(year, month, 1));
    $("rangeEnd").value = dateKey(new Date(year, month + 1, 0));
    $("rangeDialog").showModal();
  };

  $("saveRangeOff").onclick = () => {
    const start = $("rangeStart").value;
    const end = $("rangeEnd").value;

    if (!validRange(start, end)) {
      alert("期間を確認してください。");
      return;
    }

    if (!confirm("指定期間の勤務を休みに変更しますか？")) {
      return;
    }

    eachDate(start, end, key => {
      db.shifts[key] = {
        ...blankShift(key),
        memo: $("rangeMemo").value || "期間指定休み"
      };
    });

    save();
    $("rangeDialog").close();
    renderAll();
    toast("休みを登録しました");
  };

  $("payrollMonth").onchange = loadPayroll;

  [
    "payrollSalary",
    "payrollTravel",
    "payrollExtra",
    "payrollDeduction"
  ].forEach(id => $(id).oninput = previewPayroll);

  $("savePayroll").onclick = savePayroll;

  $("deletePayroll").onclick = () => {
    if (!confirm("給与明細の確定を取り消しますか？")) return;

    delete db.payroll[$("payrollMonth").value];

    save();
    loadPayroll();
    renderAll();
    toast("確定を取り消しました");
  };

  [
    "simRate", "simHours", "simTravel", "simCount"
  ].forEach(id => $(id).oninput = renderSimulation);

  $("addLeave").onclick = () => {
    const date = $("leaveDate").value;
    const expiry = $("leaveExpiry").value;
    const days = num($("leaveDays").value);

    if (!date || !expiry || expiry < date || days <= 0) {
      alert("有給付与情報を確認してください。");
      return;
    }

    db.leave.push({ date, expiry, days });

    save();
    renderAll();
    toast("有給付与を登録しました");
  };

  $("saveBasicSettings").onclick = () => {
    const s = db.settings;

    s.workplace = $("settingWorkplace").value;
    s.weekdayRate = Math.max(0, num($("settingWeekdayRate").value));
    s.weekendRate = Math.max(0, num($("settingWeekendRate").value));
    s.closing = $("settingClosing").value;
    s.payOffset = num($("settingPayOffset").value);
    s.payDay = Math.min(31, Math.max(1, num($("settingPayDay").value)));
    s.weekStart = num($("settingWeekStart").value);
    s.overtime = Math.max(0, num($("settingOvertime").value));
    s.overtimeEnabled = $("settingOvertimeEnabled").checked;

    save();
    renderTemplateEditor();
    renderAll();
    toast("基本設定を保存しました");
  };

  $("saveLimitSettings").onclick = () => {
    const s = db.settings;

    s.goal = Math.max(0, num($("settingGoal").value));
    s.annualLimit = Math.max(0, num($("settingAnnualLimit").value));
    s.monthlyLimit = Math.max(0, num($("settingMonthlyLimit").value));
    s.weeklyLimit = Math.max(0, num($("settingWeeklyLimit").value));

    s.averageWarning = $("settingAverageWarning").checked;
    s.consecutiveWarning = $("settingConsecutiveWarning").checked;

    save();
    renderAll();
    toast("目標・上限を保存しました");
  };

  $("applyTemplate").onclick = applyTemplate;

  $("exportButton").onclick = () => {
    const blob = new Blob(
      [JSON.stringify(db, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");

    a.href = url;
    a.download = "shift-balance-" + dateKey(now) + ".json";
    a.click();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  $("importButton").onclick = () => $("importFile").click();

  $("importFile").onchange = async event => {
    const file = event.target.files[0];

    if (!file) return;

    try {
      const data = JSON.parse(await file.text());

      if (
        !data.settings ||
        !data.shifts ||
        !data.payroll ||
        !Array.isArray(data.templates) ||
        !Array.isArray(data.leave)
      ) {
        throw new Error("Invalid backup");
      }

      if (!confirm("現在のデータをバックアップで置き換えますか？")) {
        return;
      }

      db = {
        ...initialData(),
        ...data,
        settings: {
          ...initialData().settings,
          ...data.settings
        }
      };

      save();
      initialize();
      toast("データを復元しました");

    } catch (e) {
      alert("バックアップファイルを確認してください。");
    } finally {
      event.target.value = "";
    }
  };

  $("resetButton").onclick = () => {
    if (!confirm("すべての勤務・給与・設定を削除しますか？")) {
      return;
    }

    db = initialData();

    save();
    initialize();
    toast("データを初期化しました");
  };
}

function initialize() {
  renderYearSelect();
  loadSettings();
  renderTemplateEditor();

  $("templateStart").value = year + "-01-01";
  $("templateEnd").value = year + "-12-31";

  $("payrollMonth").value = monthKey(year, month);

  $("leaveDate").value = dateKey(now);

  const expiry = new Date(now);
  expiry.setFullYear(expiry.getFullYear() + 2);
  expiry.setDate(expiry.getDate() - 1);

  $("leaveExpiry").value = dateKey(expiry);

  $("simRate").value = db.settings.weekdayRate;
  $("simHours").value = 0;
  $("simTravel").value = 0;
  $("simCount").value = 0;

  loadPayroll();
  renderAll();
}

bindEvents();
initialize();
