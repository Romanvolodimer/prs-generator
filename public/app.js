const installationSelect = document.getElementById("installationSelect");
const addInstallationBtn = document.getElementById("addInstallationBtn");
const formContainer = document.getElementById("formContainer");
const currentMRID = document.getElementById("currentMRID");

const downloadXmlBtn = document.getElementById("downloadXmlBtn");
const documentDateInput = document.getElementById("documentDate");

const revisionNumberInput = document.getElementById("revisionNumber");
const processTypeInput = document.getElementById("processType");
const codingSchemeInput = document.getElementById("codingScheme");
const yearInput = document.getElementById("year");
const documentTypeInput = document.getElementById("documentType");
const senderRoleInput = document.getElementById("senderRole");
const receiverMRIDInput = document.getElementById("receiverMRID");
const receiverCodingSchemeInput = document.getElementById(
  "receiverCodingScheme",
);
const receiverRoleInput = document.getElementById("receiverRole");

const seriesContainer = document.getElementById("seriesContainer");
const aggregatorContainer = document.getElementById("aggregatorContainer");
const clientBusinessTypesTitle = document.getElementById(
  "clientBusinessTypesTitle",
);
const aggregationUnitsContainer = document.getElementById(
  "aggregationUnitsContainer",
);
const aggregatorBusinessTypesContainer = document.getElementById(
  "aggregatorBusinessTypes",
);

const saveAggregatorBusinessTypesBtn = document.getElementById(
  "saveAggregatorBusinessTypesBtn",
);
const addAggregationUnitBtn = document.getElementById("addAggregationUnitBtn");
const aggregationUnitEditor = document.getElementById("aggregationUnitEditor");
const unitNameInput = document.getElementById("unitName");
const unitRegionInput = document.getElementById("unitRegion");
const unitRegisteredResourceInput = document.getElementById(
  "unitRegisteredResource",
);
const unitConnectingDomainInput = document.getElementById(
  "unitConnectingDomain",
);
const unitSeriesContainer = document.getElementById("unitSeriesContainer");
const saveAggregationUnitBtn = document.getElementById(
  "saveAggregationUnitBtn",
);
const cancelAggregationUnitBtn = document.getElementById(
  "cancelAggregationUnitBtn",
);

let currentAggregationUnitId = null;
// Дані імпортованого XML тримаємо в пам'яті до ручного збереження одиниць.
let importedAggregatorSeries = {};

const saveBtn = document.getElementById("saveBtn");
const previewBtn = document.getElementById("previewBtn");

const deleteBtn = document.getElementById("deleteBtn");
const importXmlFile = document.getElementById("importXmlFile");

let installationsCache = [];

const BUSINESS_TYPES = {
  A01: "Плановий відпуск",
  A04: "Споживання",
  A60: "Тех мін",
  A61_A01: "Тех макс (A01)",
  A61_A02: "Тех макс (A02)",
  A96: "АРВЧ",
};

let currentInstallation = null;

/* ================= API ================= */

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.status === 204 ? null : res.json();
}

/* ================= INSTALLATIONS ================= */

async function loadInstallations() {
  installationSelect.innerHTML =
    '<option value="">— Оберіть установку —</option>';

  const installations = await api("/api/installations");
  installationsCache = installations;
  installations.forEach((inst) => {
    const option = document.createElement("option");
    option.value = inst.installationId;
    const typeLabel =
      inst.installationType === "aggregator" ? "АГРЕГАТОР" : "КЛІЄНТ";

    option.textContent = `[${typeLabel}] ${inst.name}`;
    installationSelect.appendChild(option);
  });
}

addInstallationBtn.onclick = async () => {
  const typeChoice = prompt(
    "Оберіть тип установки:\n\n1 — КЛІЄНТ\n2 — АГРЕГАТОР",
    "1",
  );

  if (typeChoice === null) return;

  const installationType =
    typeChoice.trim() === "1"
      ? "client"
      : typeChoice.trim() === "2"
        ? "aggregator"
        : null;

  if (!installationType) {
    alert("Оберіть 1 або 2");
    return;
  }

  const name = prompt("Введіть назву установки:");
  if (!name) return;

  const mRID = prompt("Введіть mRID установки:");
  if (!mRID) return;

  const registeredResource = prompt("Введіть registeredResource.mRID:");
  if (!registeredResource) return;

  const inst = await api("/api/installations", {
    method: "POST",
    body: JSON.stringify({
      name,
      mRID,
      registeredResource,
      installationType,
    }),
  });

  await loadInstallations();

  installationSelect.value = inst.installationId;

  await loadInstallation(inst.installationId);
};

installationSelect.onchange = async () => {
  if (!installationSelect.value) {
    formContainer.classList.add("hidden");
    return;
  }
  await loadInstallation(installationSelect.value);
};

async function loadInstallation(id) {
  currentInstallation = await api(`/api/installations/${id}`);
  const isAggregator = currentInstallation.installationType === "aggregator";

  aggregatorContainer.classList.toggle("hidden", !isAggregator);
  clientBusinessTypesTitle.classList.toggle("hidden", isAggregator);
  seriesContainer.classList.toggle("hidden", isAggregator);
  if (isAggregator) {
    await loadAggregatorBusinessTypes(id);
    await loadAggregationUnits(id);
  }

  if (!currentInstallation.documentDate) {
    // сьогоднішня дата за замовчуванням
    documentDateInput.value = new Date().toISOString().split("T")[0];
  } else {
    documentDateInput.value = currentInstallation.documentDate;
  }

  currentMRID.textContent = currentInstallation.mRID;
  revisionNumberInput.value = currentInstallation.revisionNumber;
  processTypeInput.value = currentInstallation.processType;
  codingSchemeInput.value = currentInstallation.codingScheme;
  yearInput.value = currentInstallation.year;
  documentTypeInput.value = currentInstallation.documentType || "A14";
  senderRoleInput.value = currentInstallation.senderRole || "A27";
  receiverMRIDInput.value =
    currentInstallation.receiverMRID || "10X1001C--00001X";
  receiverCodingSchemeInput.value =
    currentInstallation.receiverCodingScheme || "A01";
  receiverRoleInput.value = currentInstallation.receiverRole || "A04";

  renderSeries(currentInstallation.series || {});
  formContainer.classList.remove("hidden");
}

async function loadAggregatorBusinessTypes(id) {
  const selected = await api(`/api/installations/${id}/business-types`);

  const types = {
    A01: "Плановий відпуск",
    A04: "Споживання",
    A60: "Тех мін",
    A61: "Тех макс",
    A96: "АРВЧ",
  };

  aggregatorBusinessTypesContainer.innerHTML = "";

  Object.entries(types).forEach(([code, label]) => {
    const item = selected.find((x) => x.businessType === code);

    const row = document.createElement("label");
    row.className = "box";

    row.innerHTML = `
      <input type="checkbox"
        data-business-type="${code}"
        ${item?.enabled ? "checked" : ""}>
      ${code} — ${label}
    `;

    aggregatorBusinessTypesContainer.appendChild(row);
  });
}

async function loadAggregationUnits(id) {
  const units = await api(`/api/installations/${id}/aggregation-units`);

  aggregationUnitsContainer.innerHTML = "";

  if (!units.length) {
    aggregationUnitsContainer.textContent = "Установок поки немає";
    return;
  }

  units.forEach((unit) => {
    const item = document.createElement("div");
    item.className = "box";

    item.innerHTML = `
  <strong>${unit.name}</strong>
  <div>Регіон: ${unit.region}</div>
  <div>Resource: ${unit.registeredResource}</div>
  <div>Domain: ${unit.connectingDomain}</div>
  <button class="edit-unit-btn">Редагувати</button>
`;

    item.querySelector(".edit-unit-btn").onclick = () => {
      openAggregationUnit(unit.id);
    };

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "Видалити";

    deleteBtn.onclick = async () => {
      if (!confirm(`Видалити установку "${unit.name}"?`)) return;

      await api(
        `/api/installations/${currentInstallation.installationId}/aggregation-units/${unit.id}`,
        { method: "DELETE" },
      );

      aggregationUnitEditor.classList.add("hidden");
      currentAggregationUnitId = null;

      await loadAggregationUnits(currentInstallation.installationId);
    };

    item.appendChild(deleteBtn);

    aggregationUnitsContainer.appendChild(item);
  });
}

async function openAggregationUnit(unitId) {
  const unit = await api(
    `/api/installations/${currentInstallation.installationId}/aggregation-units/${unitId}`,
  );

  currentAggregationUnitId = unit.id;

  const importedSeries = importedAggregatorSeries[String(unit.id)];
  const unitSeries = importedSeries
    ? { ...(unit.series || {}), ...importedSeries }
    : unit.series || {};

  unitNameInput.value = unit.name;
  unitRegionInput.value = unit.region;
  unitRegisteredResourceInput.value = unit.registeredResource;
  unitConnectingDomainInput.value = unit.connectingDomain;

  renderAggregationUnitSeries(unitSeries);

  aggregationUnitEditor.classList.remove("hidden");
}

function renderAggregationUnitSeries(seriesData) {
  unitSeriesContainer.innerHTML = "";

  const enabledTypes = [
    ...aggregatorBusinessTypesContainer.querySelectorAll(
      "input[data-business-type]:checked",
    ),
  ].map((input) => input.dataset.businessType);

  const codes = enabledTypes.flatMap((type) =>
    type === "A61" ? ["A61_A01", "A61_A02"] : [type],
  );

  codes.forEach((code) => {
    const label = BUSINESS_TYPES[code] || code;

    const series = seriesData[code] || {
      enabled: false,
      hours: [],
      businessType: code.startsWith("A61_") ? "A61" : code,
      flowDirection: code === "A61_A02" ? "A02" : "A01",
    };

    const box = document.createElement("div");
    box.className = "box";

    box.innerHTML = `
      <label>
        <input type="checkbox" data-code="${code}"
          ${series.enabled ? "checked" : ""}>
        ${code} — ${label}
      </label>
      <div class="hours ${series.enabled ? "" : "hidden"}">
        ${Array.from(
          { length: 24 },
          (_, i) => `
          <div class="hour">
            <span class="hour-label">${i + 1}</span>
            <input type="number" step="0.01"
              value="${series.hours[i] ?? ""}">
          </div>
        `,
        ).join("")}
      </div>
    `;

    const checkbox = box.querySelector('input[type="checkbox"]');
    const hours = box.querySelector(".hours");

    checkbox.onchange = () => {
      hours.classList.toggle("hidden", !checkbox.checked);
    };

    unitSeriesContainer.appendChild(box);
  });
}

saveAggregationUnitBtn.onclick = async () => {
  if (!currentAggregationUnitId || !currentInstallation) return;

  const series = {};

  unitSeriesContainer.querySelectorAll(".box").forEach((box) => {
    const checkbox = box.querySelector('input[type="checkbox"]');
    if (!checkbox.checked) return;

    const code = checkbox.dataset.code;
    const hours = [...box.querySelectorAll(".hours input")].map((input) =>
      Number(input.value || 0),
    );

    series[code] = {
      enabled: true,
      hours,
      businessType: code.startsWith("A61_") ? "A61" : code,
      flowDirection: code === "A61_A02" ? "A02" : "A01",
    };
  });

  await api(
    `/api/installations/${currentInstallation.installationId}/aggregation-units/${currentAggregationUnitId}`,
    {
      method: "POST",
      body: JSON.stringify({
        name: unitNameInput.value,
        region: unitRegionInput.value,
        registeredResource: unitRegisteredResourceInput.value,
        connectingDomain: unitConnectingDomainInput.value,
        codingScheme: "A01",
        series,
      }),
    },
  );

  aggregationUnitEditor.classList.add("hidden");
  await loadAggregationUnits(currentInstallation.installationId);

  alert("Установку збережено");
};

cancelAggregationUnitBtn.onclick = () => {
  aggregationUnitEditor.classList.add("hidden");
  currentAggregationUnitId = null;
};

addAggregationUnitBtn.onclick = async () => {
  if (!currentInstallation) return;

  const name = prompt("Назва установки:");
  if (!name) return;

  const region = prompt("Область:");
  if (!region) return;

  const registeredResource = prompt("registeredResource.mRID:");
  if (!registeredResource) return;

  const connectingDomain = prompt("connectingDomain.mRID:");
  if (!connectingDomain) return;

  try {
    await api(
      `/api/installations/${currentInstallation.installationId}/aggregation-units`,
      {
        method: "POST",
        body: JSON.stringify({
          name,
          region,
          registeredResource,
          connectingDomain,
          codingScheme: "A01",
        }),
      },
    );

    await loadAggregationUnits(currentInstallation.installationId);
    alert("Установку додано");
  } catch (error) {
    alert(error.message || "Помилка додавання установки");
  }
};

saveAggregatorBusinessTypesBtn.onclick = async () => {
  if (!currentInstallation) return;

  const businessTypes = [
    ...aggregatorBusinessTypesContainer.querySelectorAll(
      "input[data-business-type]",
    ),
  ].map((input) => ({
    businessType: input.dataset.businessType,
    enabled: input.checked,
  }));

  await api(
    `/api/installations/${currentInstallation.installationId}/business-types`,
    {
      method: "POST",
      body: JSON.stringify({ businessTypes }),
    },
  );

  alert("BusinessType збережено");
};

/* ================= SERIES ================= */

function renderSeries(seriesData) {
  seriesContainer.innerHTML = "";

  Object.entries(BUSINESS_TYPES).forEach(([code, label]) => {
    const series = seriesData[code] || {
      enabled: false,
      hours: [],
      businessType: code.startsWith("A61_") ? "A61" : code,
      flowDirection: code === "A61_A02" ? "A02" : "A01",
    };

    const box = document.createElement("div");
    box.className = "box";

    box.innerHTML = `
      <label>
        <input type="checkbox" data-code="${code}" ${
          series.enabled ? "checked" : ""
        }>
        ${code} – ${label}
      </label>

      <div class="hours hidden" id="hours-${code}">
        ${Array.from(
          { length: 24 },
          (_, i) => `
            <div class="hour">
              <span class="hour-label">${i + 1}</span>
              <input
                type="number"
                step="0.01"
                value="${series.hours[i] ?? ""}"
              >
            </div>
          `,
        ).join("")}
      </div>
    `;

    const checkbox = box.querySelector("input[type=checkbox]");
    const hoursDiv = box.querySelector(".hours");

    if (series.enabled) hoursDiv.classList.remove("hidden");

    checkbox.onchange = () => {
      hoursDiv.classList.toggle("hidden", !checkbox.checked);
    };

    seriesContainer.appendChild(box);
  });
}

/* ================= SAVE / PREVIEW ================= */

function collectData() {
  const data = {
    ...currentInstallation,

    documentDate: documentDateInput.value, // ← ВАЖЛИВО

    revisionNumber: Number(revisionNumberInput.value),
    processType: processTypeInput.value,
    codingScheme: codingSchemeInput.value,
    year: Number(yearInput.value),
    documentType: documentTypeInput.value,
    senderRole: senderRoleInput.value,
    receiverMRID: receiverMRIDInput.value,
    receiverCodingScheme: receiverCodingSchemeInput.value,
    receiverRole: receiverRoleInput.value,
    series: {},
  };

  document.querySelectorAll("#seriesContainer .box").forEach((box) => {
    const checkbox = box.querySelector("input[type=checkbox]");
    const code = checkbox.dataset.code;

    if (!checkbox.checked) return;

    const hours = [...box.querySelectorAll(".hours input")].map((i) =>
      Number(i.value || 0),
    );

    data.series[code] = {
      enabled: true,
      hours,
      businessType: code.startsWith("A61_") ? "A61" : code,
      flowDirection: code === "A61_A02" ? "A02" : "A01",
    };
  });

  return data;
}

saveBtn.onclick = async () => {
  if (!currentInstallation) return;

  const data = collectData();
  await api(`/api/installations/${data.installationId}`, {
    method: "POST",
    body: JSON.stringify(data),
  });

  alert("✅ Дані збережено");
};

previewBtn.onclick = () => {
  console.log(collectData());
  alert("JSON виведено в console.log()");
};

/* ================= XML IMPORT ================= */

if (importXmlFile) {
  importXmlFile.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      if (!file.name.toLowerCase().endsWith(".xml")) {
        throw new Error("Оберіть XML-файл.");
      }

      const xmlText = await file.text();
      const imported = window.PRSXmlParser.parse(xmlText);

      if (!imported.documentDate) {
        throw new Error("У XML не вдалося визначити дату графіка.");
      }
      // if (!imported.mRID) {
      //   throw new Error("У XML відсутній mRID відправника.");
      // }

      // Визначаємо установку за mRID відправника.
      const matched = installationsCache.find(
        (item) => String(item.mRID).trim() === String(imported.mRID).trim(),
      );

      if (!matched) {
        throw new Error(
          `Установку з mRID "${imported.mRID}" не знайдено. Спочатку додайте її або перевірте mRID у налаштуваннях установок.`,
        );
      }

      installationSelect.value = String(matched.installationId);
      await loadInstallation(matched.installationId);

      // Переносимо параметри саме з імпортованого документа.
      documentDateInput.value = imported.documentDate;
      revisionNumberInput.value = imported.revisionNumber;
      processTypeInput.value = imported.processType;
      codingSchemeInput.value = imported.senderCodingScheme || "A01";
      yearInput.value = Number(imported.documentDate.slice(0, 4));
      documentTypeInput.value = imported.documentType || "A14";
      senderRoleInput.value = imported.senderRole || "A27";
      receiverMRIDInput.value = imported.receiverMRID || "10X1001C--00001X";
      receiverCodingSchemeInput.value = imported.receiverCodingScheme || "A01";
      receiverRoleInput.value = imported.receiverRole || "A04";

      if (matched.installationType === "aggregator") {
        if (!imported.aggregationUnits?.length) {
          throw new Error(
            "У XML не знайдено часових рядів з registeredResource.mRID та connecting_Domain.mRID. Перевірте структуру файлу.",
          );
        }

        const existingUnits = await api(
          `/api/installations/${matched.installationId}/aggregation-units`,
        );
        importedAggregatorSeries = {};
        const unmatched = [];

        for (const xmlUnit of imported.aggregationUnits) {
          const existing = existingUnits.find(
            (unit) =>
              String(unit.registeredResource).trim() ===
                String(xmlUnit.registeredResource).trim() &&
              String(unit.connectingDomain).trim() ===
                String(xmlUnit.connectingDomain).trim(),
          );

          if (!existing) {
            unmatched.push(
              `${xmlUnit.registeredResource} / ${xmlUnit.connectingDomain}`,
            );
            continue;
          }

          importedAggregatorSeries[String(existing.id)] = xmlUnit.series;
        }

        if (!Object.keys(importedAggregatorSeries).length) {
          throw new Error(
            "Не вдалося зіставити жодну одиницю агрегації з XML. Перевір registeredResource та connectingDomain у налаштуваннях агрегатора.",
          );
        }

        // Вмикаємо в налаштуваннях агрегатора всі типи, які присутні у файлі.
        const importedTypes = new Set();
        Object.values(importedAggregatorSeries).forEach((unitSeries) => {
          Object.values(unitSeries).forEach((item) =>
            importedTypes.add(item.businessType),
          );
        });
        aggregatorBusinessTypesContainer
          .querySelectorAll("input[data-business-type]")
          .forEach((input) => {
            input.checked = importedTypes.has(input.dataset.businessType);
          });

        // Відкриваємо першу зіставлену одиницю — її значення вже підставлені.
        const firstUnitId = Number(Object.keys(importedAggregatorSeries)[0]);
        await openAggregationUnit(firstUnitId);

        const matchedCount = Object.keys(importedAggregatorSeries).length;
        const warning = unmatched.length
          ? `\nНе зіставлено одиниць: ${unmatched.length}. Перевірте їхні Resource/Domain.`
          : "";

        alert(
          `XML завантажено для редагування агрегатора.\n` +
            `Агрегатор: ${matched.name}\n` +
            `Дата: ${imported.documentDate}\n` +
            `Одиниць зчитано: ${matchedCount}\n` +
            `Часових рядів: ${imported.seriesCount}${warning}\n\n` +
            `Дані ще не збережені в базі. Відкрийте потрібні одиниці та натисніть «Зберегти установку».`,
        );
        return;
      }

      importedAggregatorSeries = {};

      // Не губимо бізнес-типи, навіть якщо їх ще немає у стандартному переліку.
      const importedSeries = { ...imported.series };
      Object.keys(importedSeries).forEach((code) => {
        if (!Object.prototype.hasOwnProperty.call(BUSINESS_TYPES, code)) {
          BUSINESS_TYPES[code] = "Імпортований бізнес-тип";
        }
      });

      renderSeries(importedSeries);

      alert(
        `XML успішно завантажено для редагування.\n` +
          `Установка: ${matched.name}\n` +
          `Дата: ${imported.documentDate}\n` +
          `Revision: ${imported.revisionNumber}\n` +
          `Бізнес-типів: ${imported.seriesCount}\n\n` +
          `revisionNumber залишено без змін.`,
      );
    } catch (error) {
      console.error("PRS XML IMPORT ERROR:", error);
      alert(error.message || "Не вдалося імпортувати XML.");
    } finally {
      // Дозволяє повторно вибрати той самий файл.
      importXmlFile.value = "";
    }
  });
}

/* ================= INIT ================= */

yearInput.value = new Date().getFullYear();
loadInstallations();

downloadXmlBtn.onclick = async () => {
  if (!currentInstallation) {
    alert("Оберіть установку");
    return;
  }

  try {
    const data = collectData();
    const response = await fetch(
      `/api/installations/${currentInstallation.installationId}/xml`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      },
    );

    if (!response.ok) throw new Error(await response.text());

    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] || "PRS.xml";
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error("XML DOWNLOAD ERROR:", error);
    alert(error.message || "Не вдалося згенерувати XML.");
  }
};
/* ================= DOWNLOAD XML ================= */

deleteBtn.onclick = async () => {
  if (!currentInstallation) return;

  const ok = confirm(
    `Видалити установку "${currentInstallation.name}"? Це неможливо скасувати.`,
  );

  if (!ok) return;

  await fetch(`/api/installations/${currentInstallation.installationId}`, {
    method: "DELETE",
  });

  alert("Установку видалено");

  location.reload(); // простий варіант
};
/* ================= DOWNLOAD XML ================= */
