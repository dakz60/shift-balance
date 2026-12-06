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
