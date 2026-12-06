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
