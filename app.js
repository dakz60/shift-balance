
"use strict";

const STORAGE_KEY = "shift-balance-v1";
const $ = id => document.getElementById(id);
const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
const yen = v => "¥" + Math.round(v).toLocaleString("ja-JP");

const now = new Date();

let year = now.getFullYear();
let month = now.getMonth();
let editingDate = "";
let toastTimer;

const weekdays = ["日", "月", "火", "水", "木", "金", "土"];

function initialData() {
  return {
    settings: {
      workplace: "",
      weekdayRate: 0,
      weekendRate: 0,
      closing: "end",
      payOffset: 1,
      payDay: 15,
      weekStart: 1,
      overtime: 25,
      overtimeEnabled: false,
      goal: 0,
      annualLimit: 0,
      monthlyLimit: 0,
      weeklyLimit: 0,
      averageWarning: true,
      consecutiveWarning: true
    },
    shifts: {},
    templates: [],
    payroll: {},
    leave: []
  };
}

let db = initialData();

try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));

  if (saved) {
    db = {
      ...initialData(),
      ...saved,
      settings: {
        ...initialData().settings,
        ...saved.settings
      }
    };
  }
} catch (e) {
  console.error(e);
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    return true;
  } catch (e) {
    alert("保存できませんでした。バックアップしてください。");
    return false;
  }
}

function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    $("toast").classList.remove("show");
  }, 2500);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function dateKey(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function parseDate(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function monthKey(y, m) {
  return y + "-" + String(m + 1).padStart(2, "0");
}

function daysInMonth(y, m) {
  return new Date(y, m + 1, 0).getDate();
}

function formatMinutes(minutes) {
  minutes = Math.round(minutes);

  return Math.floor(minutes / 60) + "時間" +
    (minutes % 60 ? minutes % 60 + "分" : "");
}

function eachDate(start, end, callback) {
  let d = parseDate(start);
  const last = parseDate(end);

  while (d <= last) {
    callback(dateKey(d));
    d.setDate(d.getDate() + 1);
  }
}

function validRange(start, end) {
  return start && end &&
    start <= end &&
    (parseDate(end) - parseDate(start)) / 86400000 <= 3660;
}

function defaultRate(key) {
  const day = parseDate(key).getDay();

  return [0, 6].includes(day)
    ? db.settings.weekendRate
    : db.settings.weekdayRate;
}

function blankShift(key) {
  return {
    type: "off",
    minutes: 0,
    early: 0,
    late: 0,
    rate: defaultRate(key),
    travel: 0,
    extra: 0,
    leaveDays: 1,
    memo: "",
    actual: false
  };
}

function getTemplateShift(key) {
  const day = parseDate(key).getDay();

  const template = [...db.templates].reverse().find(t =>
    key >= t.start && key <= t.end
  );

  if (!template) return blankShift(key);

  const rule = template.days[day];

  if (!rule || !rule.enabled) return blankShift(key);

  return {
    ...blankShift(key),
    type: "work",
    minutes: rule.minutes,
    rate: rule.rate,
    travel: rule.travel
  };
}

function getShift(key) {
  return db.shifts[key] || getTemplateShift(key);
}

function calculateShift(s) {
  if (!s || s.type === "off") {
    return {
      salary: 0,
      travel: 0,
      total: 0,
      minutes: 0,
      paidMinutes: 0,
      days: 0
    };
  }

  const paid = s.type === "paid";

  const minutes = Math.max(
    0,
    num(s.minutes) +
      (paid ? 0 : num(s.early) + num(s.late))
  );

  let salary = minutes / 60 * num(s.rate);

  if (
    !paid &&
    db.settings.overtimeEnabled &&
    minutes > 480
  ) {
    salary += (minutes - 480) / 60 *
      num(s.rate) *
      db.settings.overtime / 100;
  }

  salary = Math.round(salary + num(s.extra));

  const travel = paid ? 0 : num(s.travel);

  return {
    salary,
    travel,
    total: salary + travel,
    minutes: paid ? 0 : minutes,
    paidMinutes: minutes,
    days: paid ? 0 : 1
  };
}

function emptyTotals() {
  return {
    salary: 0,
    travel: 0,
    total: 0,
    minutes: 0,
    paidMinutes: 0,
    days: 0
  };
}

function addTotals(a, b) {
  for (const k of Object.keys(a)) {
    a[k] += num(b[k]);
  }
  return a;
}

function calendarMonth(y, m) {
  const result = emptyTotals();

  for (let d = 1; d <= daysInMonth(y, m); d++) {
    const key = dateKey(new Date(y, m, d));
    addTotals(result, calculateShift(getShift(key)));
  }

  return result;
}

/*
  締め月単位の給与計算期間。
  月末締め：当月1日〜末日。
  15日締め：前月16日〜当月15日。
*/

function closingDate(y, m) {
  const day = db.settings.closing === "end"
    ? daysInMonth(y, m)
    : Math.min(
        num(db.settings.closing),
        daysInMonth(y, m)
      );

  return new Date(y, m, day);
}

function payrollPeriod(y, m) {
  const end = closingDate(y, m);
  const start = closingDate(y, m - 1);

  start.setDate(start.getDate() + 1);

  return {
    start: dateKey(start),
    end: dateKey(end)
  };
}

function payrollForecast(y, m) {
  const period = payrollPeriod(y, m);
  const result = emptyTotals();

  eachDate(period.start, period.end, key => {
    addTotals(result, calculateShift(getShift(key)));
  });

  return result;
}

function expectedPayDate(y, m) {
  const base = new Date(
    y,
    m + num(db.settings.payOffset),
    1
  );

  const day = Math.min(
    Math.max(1, num(db.settings.payDay)),
    daysInMonth(base.getFullYear(), base.getMonth())
  );

  base.setDate(day);

  return dateKey(base);
}

function effectiveMonth(y, m) {
  const forecast = payrollForecast(y, m);
  const actual = db.payroll[monthKey(y, m)];

  if (!actual) {
    return {
      ...forecast,
      taxable: forecast.salary,
      net: null,
      confirmed: false,
      payDate: expectedPayDate(y, m),
      forecast: forecast.total
    };
  }

  const salary = num(actual.salary) + num(actual.extra);
  const travel = num(actual.travel);
  const total = salary + travel;

  return {
    ...forecast,
    salary,
    travel,
    total,
    taxable: actual.taxable === null ||
      actual.taxable === undefined
      ? salary
      : num(actual.taxable),
    net: total - num(actual.deduction),
    confirmed: true,
    payDate: actual.date,
    forecast: forecast.total
  };
}

function annualData() {
  return Array.from(
    { length: 12 },
    (_, m) => effectiveMonth(year, m)
  );
}

function annualTotals() {
  return annualData().reduce(
    (a, b) => addTotals(a, b),
    emptyTotals()
  );
}

function rollingAverage(y, m) {
  let total = 0;

  for (let i = 0; i < 3; i++) {
    const date = new Date(y, m - i, 1);

    total += effectiveMonth(
      date.getFullYear(),
      date.getMonth()
    ).total;
  }

  return total / 3;
}

function taxableIncome() {
  let total = 0;

  for (let y = year - 1; y <= year + 1; y++) {
    for (let m = 0; m < 12; m++) {
      const item = effectiveMonth(y, m);

      if (item.payDate.startsWith(String(year) + "-")) {
        total += item.taxable;
      }
    }
  }

  return total;
}

function remaining(limit, amount) {
  return limit > 0 ? yen(limit - amount) : "未設定";
}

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

function renderHome() {
  const data = annualData();
  const total = annualTotals();
  const s = db.settings;

  setText("workplaceName", s.workplace || "勤務先未設定");

  $("setupNotice").hidden = db.templates.length > 0;

  setText("annualIncome", yen(total.total));
  setText("annualSalary", yen(total.salary));
  setText("annualTravel", yen(total.travel));
  setText("annualHours", formatMinutes(total.minutes));

  setText("goalRemaining", remaining(s.goal, total.total));

  setText(
    "limitRemaining",
    remaining(s.annualLimit, total.total)
  );

  setText(
    "confirmedMonths",
    data.filter(v => v.confirmed).length + " / 12"
  );

  const maxAverage = Math.max(
    ...data.map((_, m) => rollingAverage(year, m))
  );

  setText("maxAverage", yen(maxAverage));

  const limit = s.annualLimit || s.goal;
  const ratio = limit ? total.total / limit * 100 : 0;

  $("annualProgress").style.width =
    Math.min(100, ratio) + "%";

  $("annualProgress").style.background =
    s.annualLimit && total.total >= s.annualLimit
      ? "#dc4545"
      : "#16866d";

  setText(
    "annualProgressText",
    limit
      ? "設定基準の " + ratio.toFixed(1) + "%"
      : "年間目標・上限を設定できます"
  );

  const max = Math.max(
    1,
    s.monthlyLimit,
    ...data.map(v => v.total)
  );

  $("homeChart").innerHTML = data.map((v, m) => `
    <div class="chart-row">
      <span>${m + 1}月</span>
      <div class="chart-track">
        <div class="chart-bar" style="
          width:${Math.max(0, v.total / max * 100)}%;
          background:${
            s.monthlyLimit && v.total >= s.monthlyLimit
              ? "#dc4545" : "#16866d"
          }">
        </div>
      </div>
      <span class="chart-value">${yen(v.total)}</span>
    </div>
  `).join("");

  renderWarnings(data, total);
}

function renderWarnings(data, total) {
  const s = db.settings;
  const warnings = [];

  if (s.annualLimit && total.total >= s.annualLimit) {
    warnings.push("年間収入が設定上限に達しています。");
  }

  data.forEach((v, m) => {
    if (s.monthlyLimit && v.total >= s.monthlyLimit) {
      warnings.push(
        `${m + 1}月：月間収入が設定上限に達しています。`
      );
    }

    if (
      s.monthlyLimit &&
      s.averageWarning &&
      rollingAverage(year, m) >= s.monthlyLimit
    ) {
      warnings.push(
        `${m + 1}月までの3か月平均が設定上限に達しています。`
      );
    }

    if (s.monthlyLimit && s.consecutiveWarning) {
      const exceeded = [0, 1, 2].every(i => {
        const d = new Date(year, m - i, 1);

        return effectiveMonth(
          d.getFullYear(),
          d.getMonth()
        ).total >= s.monthlyLimit;
      });

      if (exceeded) {
        warnings.push(
          `${m + 1}月まで3か月連続で設定上限に達しています。`
        );
      }
    }
  });

  $("warnings").innerHTML = warnings.length
    ? warnings.map(w =>
        `<div class="warning-item">${escapeHTML(w)}</div>`
      ).join("")
    : '<p class="good">収入上限に関する警告はありません。</p>';
}

function renderCalendar() {
  const grid = $("calendarGrid");
  grid.innerHTML = "";

  setText("calendarTitle", `${year}年 ${month + 1}月`);

  const totals = calendarMonth(year, month);

  setText("calendarIncome", yen(totals.total));
  setText("calendarHours", formatMinutes(totals.minutes));
  setText("calendarDays", totals.days + "日");

  setText(
    "calendarRemaining",
    remaining(db.settings.monthlyLimit, totals.total)
  );

  const startDay = db.settings.weekStart;

  for (let i = 0; i < 7; i++) {
    const el = document.createElement("div");
    el.className = "weekday";
    el.textContent = weekdays[(i + startDay) % 7];
    grid.appendChild(el);
  }

  const first = new Date(year, month, 1).getDay();
  const blanks = (first - startDay + 7) % 7;

  for (let i = 0; i < blanks; i++) {
    grid.appendChild(document.createElement("div"));
  }

  for (let d = 1; d <= daysInMonth(year, month); d++) {
    const date = new Date(year, month, d);
    const key = dateKey(date);
    const shift = getShift(key);
    const result = calculateShift(shift);

    const el = document.createElement("button");

    el.className = "day " +
      (shift.type === "off" && !db.shifts[key]
        ? "" : shift.type);

    if (key === dateKey(now)) {
      el.classList.add("today");
    }

    const dayColor = date.getDay() === 0
      ? "sunday"
      : date.getDay() === 6 ? "saturday" : "";

    let info = "";

    if (shift.type === "paid") {
      info = "有給";
    } else if (shift.type !== "off") {
      info = formatMinutes(result.minutes);
    } else if (db.shifts[key]) {
      info = "休み";
    }

    el.innerHTML = `
      <div class="day-number ${dayColor}">
        ${d}${shift.actual ? " ✓" : ""}
      </div>
      <div class="day-info">${info}</div>
      <div class="day-money">
        ${result.total ? yen(result.total) : ""}
      </div>
    `;

    el.title = shift.memo || "";
    el.onclick = () => openShift(key);

    grid.appendChild(el);
  }

  renderWeekly();
}

function weekStart(date) {
  const d = new Date(date);

  d.setDate(
    d.getDate() -
    (d.getDay() - db.settings.weekStart + 7) % 7
  );

  return d;
}

function renderWeekly() {
  const start = weekStart(new Date(year, month, 1));
  const last = new Date(year, month + 1, 0);
  const rows = [];

  for (let d = new Date(start); d <= last;
    d.setDate(d.getDate() + 7)) {

    const end = new Date(d);
    end.setDate(end.getDate() + 6);

    let minutes = 0;

    eachDate(dateKey(d), dateKey(end), key => {
      minutes += calculateShift(getShift(key)).minutes;
    });

    const exceeded = db.settings.weeklyLimit > 0 &&
      minutes > db.settings.weeklyLimit * 60;

    rows.push(`
      <tr>
        <td>${dateKey(d)} 〜 ${dateKey(end)}</td>
        <td class="${exceeded ? "warning" : ""}">
          ${formatMinutes(minutes)}
        </td>
        <td>${exceeded ? "超過" : "—"}</td>
      </tr>
    `);
  }

  $("weeklyTable").innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>期間</th><th>勤務時間</th><th>警告</th></tr>
        </thead>
        <tbody>${rows.join("")}</tbody>
      </table>
    </div>
  `;
}

function openShift(key) {
  editingDate = key;
  const s = getShift(key);

  setText("shiftTitle", key + " の勤務");

  $("shiftType").value = s.type;
  $("shiftHours").value = Math.floor(s.minutes / 60);
  $("shiftMinutes").value = s.minutes % 60;
  $("shiftEarly").value = s.early;
  $("shiftLate").value = s.late;
  $("shiftRate").value = s.rate;
  $("shiftTravel").value = s.travel;
  $("shiftExtra").value = s.extra;
  $("shiftLeaveDays").value = s.leaveDays ?? 1;
  $("shiftMemo").value = s.memo;
  $("shiftActual").checked = s.actual;

  previewShift();
  $("shiftDialog").showModal();
}

function readShift() {
  const type = $("shiftType").value;
  const off = type === "off";
  const paid = type === "paid";

  return {
    type,
    minutes: off ? 0 : Math.round(
      num($("shiftHours").value) * 60 +
      num($("shiftMinutes").value)
    ),
    early: off || paid ? 0 : num($("shiftEarly").value),
    late: off || paid ? 0 : num($("shiftLate").value),
    rate: num($("shiftRate").value),
    travel: off || paid ? 0 : num($("shiftTravel").value),
    extra: off ? 0 : num($("shiftExtra").value),
    leaveDays: paid ? num($("shiftLeaveDays").value) : 0,
    memo: $("shiftMemo").value,
    actual: $("shiftActual").checked
  };
}

function previewShift() {
  const result = calculateShift(readShift());

  setText(
    "shiftPreviewHours",
    formatMinutes(result.paidMinutes)
  );

  setText("shiftPreviewIncome", yen(result.total));
}

function saveShift() {
  const s = readShift();

  if (
    s.minutes < 0 ||
    s.early < 0 || s.early > 10 ||
    s.late < 0 ||
    s.minutes + s.early + s.late > 1440 ||
    s.rate < 0 || s.travel < 0 ||
    s.leaveDays < 0 || s.leaveDays > 1
  ) {
    alert("勤務時間・時給などの入力を確認してください。");
    return;
  }

  db.shifts[editingDate] = s;
  save();
  $("shiftDialog").close();
  renderAll();
  toast("勤務内容を保存しました");
}

function loadPayroll() {
  const key = $("payrollMonth").value;
  if (!key) return;

  const [y, m] = key.split("-").map(Number);
  const actual = db.payroll[key];
  const forecast = payrollForecast(y, m - 1);

  $("payrollDate").value =
    actual?.date || expectedPayDate(y, m - 1);

  $("payrollSalary").value =
    actual?.salary ?? forecast.salary;

  $("payrollTravel").value =
    actual?.travel ?? forecast.travel;

  $("payrollExtra").value = actual?.extra ?? 0;
  $("payrollDeduction").value = actual?.deduction ?? 0;
  $("payrollTaxable").value = actual?.taxable ?? "";
  $("payrollMemo").value = actual?.memo ?? "";

  previewPayroll();
}

function readPayroll() {
  return {
    date: $("payrollDate").value,
    salary: num($("payrollSalary").value),
    travel: num($("payrollTravel").value),
    extra: num($("payrollExtra").value),
    deduction: num($("payrollDeduction").value),
    taxable: $("payrollTaxable").value === ""
      ? null : num($("payrollTaxable").value),
    memo: $("payrollMemo").value
  };
}

function previewPayroll() {
  const p = readPayroll();
  const total = p.salary + p.travel + p.extra;

  setText("payrollTotal", yen(total));
  setText("payrollNet", yen(total - p.deduction));
}

function savePayroll() {
  const key = $("payrollMonth").value;
  const p = readPayroll();

  if (
    !key || !p.date ||
    p.salary < 0 || p.travel < 0 ||
    p.deduction < 0 ||
    (p.taxable !== null && p.taxable < 0)
  ) {
    alert("給与明細の入力を確認してください。");
    return;
  }

  db.payroll[key] = p;

  save();
  renderAll();
  toast("給与明細を確定しました");
}

function renderPayrollList() {
  const rows = annualData().map((v, m) => `
    <tr>
      <td>${m + 1}月</td>
      <td>${escapeHTML(v.payDate)}</td>
      <td>${yen(v.forecast)}</td>
      <td>${v.confirmed ? yen(v.total) : "—"}</td>
      <td>${v.confirmed ? yen(v.net) : "—"}</td>
      <td>
        <span class="badge ${v.confirmed ? "confirmed" : ""}">
          ${v.confirmed ? "確定" : "未確定"}
        </span>
      </td>
      <td>
        <button data-payroll="${monthKey(year, m)}">編集</button>
      </td>
    </tr>
  `);

  $("payrollList").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>締め月</th>
          <th>支給日</th>
          <th>予定額</th>
          <th>確定額</th>
          <th>手取り</th>
          <th>状態</th>
          <th></th>
        </tr>
      </thead>
      <tbody>${rows.join("")}</tbody>
    </table>
  `;

  document.querySelectorAll("[data-payroll]").forEach(el => {
    el.onclick = () => {
      $("payrollMonth").value = el.dataset.payroll;
      loadPayroll();
      window.scrollTo(0, 0);
    };
  });
}

function renderAnalysis() {
  const data = annualData();
  const total = annualTotals();

  setText("analysisWorkIncome", yen(total.total));
  setText("analysisTaxIncome", yen(taxableIncome()));

  const confirmed = data
    .filter(v => v.confirmed)
    .reduce((a, b) => a + b.total, 0);

  setText("analysisConfirmed", yen(confirmed));
  setText("analysisForecast", yen(total.total - confirmed));

  $("analysisTable").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>締め月</th>
          <th>勤務時間</th>
          <th>給与</th>
          <th>交通費</th>
          <th>総支給額</th>
          <th>状態</th>
        </tr>
      </thead>
      <tbody>
        ${data.map((v, m) => `
          <tr>
            <td>${m + 1}月</td>
            <td>${formatMinutes(v.minutes)}</td>
            <td>${yen(v.salary)}</td>
            <td>${yen(v.travel)}</td>
            <td>${yen(v.total)}</td>
            <td>${v.confirmed ? "確定" : "予測"}</td>
          </tr>
        `).join("")}
        <tr>
          <td><strong>合計</strong></td>
          <td>${formatMinutes(total.minutes)}</td>
          <td>${yen(total.salary)}</td>
          <td>${yen(total.travel)}</td>
          <td><strong>${yen(total.total)}</strong></td>
          <td>—</td>
        </tr>
      </tbody>
    </table>
  `;

  $("averageTable").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>対象期間</th>
          <th>3か月合計</th>
          <th>平均</th>
        </tr>
      </thead>
      <tbody>
        ${data.map((_, m) => {
          const start = new Date(year, m - 2, 1);
          const avg = rollingAverage(year, m);

          return `
            <tr>
              <td>
                ${start.getFullYear()}/${start.getMonth() + 1}
                〜 ${year}/${m + 1}
              </td>
              <td>${yen(avg * 3)}</td>
              <td class="${
                db.settings.monthlyLimit &&
                avg >= db.settings.monthlyLimit
                  ? "warning" : ""
              }">${yen(avg)}</td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>
    <p class="muted">
      未登録の過去年月は0円として集計されるため、
      過去の給与明細も登録してください。
    </p>
  `;

  renderSimulation();
}

function renderSimulation() {
  const rate = Math.max(0, num($("simRate").value));
  const hours = Math.max(0, num($("simHours").value));
  const travel = Math.max(0, num($("simTravel").value));
  const count = Math.max(0, Math.floor(num($("simCount").value)));

  const perShift = Math.round(rate * hours) + travel;
  const extra = perShift * count;
  const current = annualTotals().total;
  const total = current + extra;
  const limit = db.settings.annualLimit;

  setText("simIncome", yen(extra));
  setText("simAnnual", yen(total));

  let message = "年間上限が未設定です。";

  if (limit > 0) {
    const remainingAmount = limit - current;

    const maxCount = perShift > 0
      ? Math.max(0, Math.floor((remainingAmount - 1) / perShift))
      : 0;

    message =
      `年間上限未満までの追加勤務目安：${maxCount}回。` +
      `追加後の差額：${yen(limit - total)}。` +
      "月間・週間制限は別途確認してください。";
  }

  setText("simResult", message);
}

function leaveUsage() {
  return Object.entries(db.shifts)
    .filter(([key, s]) => s.type === "paid")
    .map(([key, s]) => ({
      date: key,
      days: num(s.leaveDays ?? 1)
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/*
  有給は有効期限の早い付与分から消費する。
  残日数は本日基準。
  将来の有給予定は使用履歴に表示するが、
  本日時点の使用済み日数には含めない。
*/

function leaveBalance(asOf = dateKey(now)) {
  const grants = db.leave
    .filter(g => g.date <= asOf)
    .map(g => ({ ...g, remaining: num(g.days) }))
    .sort((a, b) => a.expiry.localeCompare(b.expiry));

  let used = 0;
  let unallocated = 0;

  for (const u of leaveUsage()) {
    if (u.date > asOf) continue;

    let amount = u.days;
    used += amount;

    for (const g of grants) {
      if (g.date > u.date || g.expiry < u.date) continue;

      const take = Math.min(g.remaining, amount);

      g.remaining -= take;
      amount -= take;

      if (amount <= 0) break;
    }

    unallocated += amount;
  }

  const active = grants.filter(g => g.expiry >= asOf);

  return {
    granted: active.reduce((a, g) => a + num(g.days), 0),
    remaining: active.reduce((a, g) => a + g.remaining, 0),
    used,
    unallocated
  };
}

function renderLeave() {
  const b = leaveBalance();

  setText("leaveGranted", b.granted + "日");
  setText("leaveUsed", b.used + "日");
  setText("leaveRemaining", b.remaining + "日");
  setText("homeLeave", b.remaining + "日");

  $("leaveHistory").innerHTML = db.leave.length
    ? db.leave.map((g, i) => `
        <div class="section-header">
          <div>
            <strong>${escapeHTML(g.date)}：${num(g.days)}日</strong>
            <p class="muted">期限：${escapeHTML(g.expiry)}</p>
          </div>
          <button class="danger" data-delete-leave="${i}">削除</button>
        </div>
      `).join("")
    : '<p class="muted">付与履歴はありません。</p>';

  document.querySelectorAll("[data-delete-leave]").forEach(el => {
    el.onclick = () => {
      if (!confirm("この付与履歴を削除しますか？")) return;

      db.leave.splice(Number(el.dataset.deleteLeave), 1);
      save();
      renderAll();
    };
  });

  const usage = leaveUsage();

  $("leaveUsage").innerHTML = usage.length
    ? usage.map(u => `
        <p>
          ${escapeHTML(u.date)}：${u.days}日
          ${u.date > dateKey(now) ? "（予定）" : ""}
        </p>
      `).join("")
    : '<p class="muted">使用履歴はありません。</p>';

  if (b.unallocated > 0) {
    $("leaveUsage").insertAdjacentHTML(
      "beforeend",
      `<p class="warning">付与履歴で賄えない使用：${b.unallocated}日</p>`
    );
  }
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
            <input type="checkbox" id="templateEnabled${day}"
              ${rule?.enabled ? "checked" : ""}>
          </td>
          <td>
            <input type="number" id="templateHours${day}"
              min="0" max="24" step="0.25"
              value="${rule ? rule.minutes / 60 : 0}">
          </td>
          <td>
            <input type="number" id="templateRate${day}"
              min="0" value="${rate}">
          </td>
          <td>
            <input type="number" id="templateTravel${day}"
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
