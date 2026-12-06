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
