
"use strict";

(() => {
  const firstRate = $("simRate");
  const firstHours = $("simHours");
  const firstTravel = $("simTravel");
  const firstCount = $("simCount");
  const firstGrid = firstRate.closest(".form-grid");

  let patternId = 0;

  const patterns = document.createElement("div");
  patterns.id = "simulationPatterns";
  firstGrid.after(patterns);

  const firstTitle = document.createElement("h3");
  firstTitle.textContent = "勤務パターン 1";
  firstGrid.before(firstTitle);

  const addButton = document.createElement("button");
  addButton.type = "button";
  addButton.textContent = "＋ 勤務パターンを追加";
  addButton.style.width = "100%";
  addButton.style.marginTop = "12px";
  patterns.after(addButton);

  const summary = document.createElement("div");
  summary.className = "stats-grid compact";
  summary.style.marginTop = "20px";

  summary.innerHTML = `
    <div class="stat">
      <span>追加勤務時間</span>
      <strong id="simTotalHours">0時間</strong>
    </div>
    <div class="stat">
      <span>追加勤務日数</span>
      <strong id="simTotalDays">0日</strong>
    </div>
    <div class="stat">
      <span>追加給与</span>
      <strong id="simTotalSalary">¥0</strong>
    </div>
    <div class="stat">
      <span>追加交通費</span>
      <strong id="simTotalTravel">¥0</strong>
    </div>
  `;

  addButton.after(summary);

  const firstIncome = document.createElement("p");
  firstIncome.className = "muted";
  firstIncome.id = "simFirstIncome";
  firstGrid.after(firstIncome);

  function updateNumbers() {
    patterns.querySelectorAll(".simulation-pattern")
      .forEach((element, index) => {
        element.querySelector("h3").textContent =
          "勤務パターン " + (index + 2);
      });
  }

  function addPattern() {
    patternId++;
    const id = patternId;
    const element = document.createElement("div");

    element.className = "simulation-pattern";
    element.style.borderTop = "1px solid rgba(255,255,255,.22)";
    element.style.paddingTop = "18px";
    element.style.marginTop = "18px";

    element.innerHTML = `
      <div class="section-header">
        <h3>勤務パターン</h3>
        <button type="button" class="danger sim-remove">
          削除
        </button>
      </div>
      <div class="form-grid">
        <div>
          <label for="simRate${id}">時給</label>
          <input type="number" id="simRate${id}"
            data-field="rate" min="0" step="1">
        </div>
        <div>
          <label for="simHours${id}">1回の勤務時間</label>
          <input type="number" id="simHours${id}"
            data-field="hours" min="0" max="24" step="0.25">
        </div>
        <div>
          <label for="simTravel${id}">1回の交通費</label>
          <input type="number" id="simTravel${id}"
            data-field="travel" min="0" step="1">
        </div>
        <div>
          <label for="simCount${id}">追加勤務回数</label>
          <input type="number" id="simCount${id}"
            data-field="count" min="0" step="1">
        </div>
      </div>
      <p class="muted sim-pattern-income">追加収入：¥0</p>
    `;

    element.querySelector('[data-field="rate"]').value =
      firstRate.value;

    element.querySelector('[data-field="hours"]').value =
      firstHours.value;

    element.querySelector('[data-field="travel"]').value =
      firstTravel.value;

    element.querySelector('[data-field="count"]').value = 1;

    element.addEventListener("input", calculateSimulation);

    element.querySelector(".sim-remove").onclick = () => {
      element.remove();
      updateNumbers();
      calculateSimulation();
    };

    patterns.appendChild(element);
    updateNumbers();
    calculateSimulation();
  }

  function positive(value) {
    return Math.max(0, num(value));
  }

  function calculatePattern(rate, hours, travel, count) {
    rate = positive(rate);
    hours = Math.min(24, positive(hours));
    travel = positive(travel);
    count = Math.floor(positive(count));

    const minutes = Math.round(hours * 60);
    let salaryPerShift = rate * minutes / 60;

    if (db.settings.overtimeEnabled && minutes > 480) {
      const overtimeMinutes = minutes - 480;
      const premium = positive(db.settings.overtime) / 100;

      salaryPerShift +=
        overtimeMinutes / 60 * rate * premium;
    }

    salaryPerShift = Math.round(salaryPerShift);

    const salary = salaryPerShift * count;
    const travelTotal = Math.round(travel) * count;

    return {
      salary,
      travel: travelTotal,
      income: salary + travelTotal,
      minutes: minutes * count,
      count
    };
  }

  function calculateSimulation() {
    const first = calculatePattern(
      firstRate.value,
      firstHours.value,
      firstTravel.value,
      firstCount.value
    );

    const totals = {
      salary: first.salary,
      travel: first.travel,
      income: first.income,
      minutes: first.minutes,
      count: first.count
    };

    firstIncome.textContent =
      "追加収入：" + yen(first.income);

    patterns.querySelectorAll(".simulation-pattern")
      .forEach(element => {
        const result = calculatePattern(
          element.querySelector('[data-field="rate"]').value,
          element.querySelector('[data-field="hours"]').value,
          element.querySelector('[data-field="travel"]').value,
          element.querySelector('[data-field="count"]').value
        );

        totals.salary += result.salary;
        totals.travel += result.travel;
        totals.income += result.income;
        totals.minutes += result.minutes;
        totals.count += result.count;

        element.querySelector(".sim-pattern-income").textContent =
          "追加収入：" + yen(result.income);
      });

    const currentIncome = annualTotals().total;
    const newAnnualIncome = currentIncome + totals.income;

    $("simIncome").textContent = yen(totals.income);
    $("simAnnual").textContent = yen(newAnnualIncome);
    $("simTotalHours").textContent = formatMinutes(totals.minutes);
    $("simTotalDays").textContent = totals.count + "日";
    $("simTotalSalary").textContent = yen(totals.salary);
    $("simTotalTravel").textContent = yen(totals.travel);

    const messages = [];
    const goal = positive(db.settings.goal);
    const limit = positive(db.settings.annualLimit);

    let exceeded = false;

    if (goal > 0) {
      const difference = goal - newAnnualIncome;

      if (difference > 0) {
        messages.push("年間目標まで：" + yen(difference));
      } else {
        messages.push(
          "年間目標達成：" +
          yen(Math.abs(difference)) +
          "上回る"
        );
      }
    }

    if (limit > 0) {
      const difference = limit - newAnnualIncome;

      if (difference > 0) {
        messages.push("年間上限まで：" + yen(difference));
      } else if (difference === 0) {
        exceeded = true;
        messages.push("年間上限に到達します");
      } else {
        exceeded = true;
        messages.push(
          "年間上限を" +
          yen(Math.abs(difference)) +
          "超過します"
        );
      }
    }

    if (messages.length === 0) {
      messages.push("年間目標・上限は未設定です");
    }

    const resultElement = $("simResult");

    resultElement.textContent = messages.join(" ／ ");
    resultElement.classList.toggle("warning", exceeded);
    resultElement.classList.toggle("good", limit > 0 && !exceeded);
  }

  addButton.onclick = addPattern;

  [
    firstRate,
    firstHours,
    firstTravel,
    firstCount
  ].forEach(element => {
    element.addEventListener("input", calculateSimulation);
    element.addEventListener("change", calculateSimulation);
  });

  renderSimulation = calculateSimulation;

  calculateSimulation();
})();
