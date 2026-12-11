import { Router } from "express";
import {
  listInstallations,
  createInstallation,
  getInstallation,
  saveInstallation,
  listAggregationUnits,
  createAggregationUnit,
  getAggregationUnit,
  saveAggregationUnit,
  listAggregatorBusinessTypes,
  saveAggregatorBusinessTypes,
} from "../services/installation.service.js";

import { generateXML } from "../services/xml.service.js";
import { pool } from "../db.js";

const router = Router();

/* ================= HELPERS ================= */

function safeFileName(name) {
  return String(name)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9а-яёіїє_-]/gi, "");
}

function formatDateUA(dateValue) {
  if (!dateValue) return "no-date";

  const d = dateValue instanceof Date ? dateValue : new Date(dateValue);

  if (isNaN(d.getTime())) return "no-date";

  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();

  return `${day}.${month}.${year}`;
}

/* ================= AGGREGATOR XML DATA ================= */

async function loadAggregationUnitsForXML(aggregatorId) {
  const [unitsRes, seriesRes, typesRes] = await Promise.all([
    pool.query(
      `
      SELECT
        id,
        name,
        registered_resource AS "registeredResource",
        connecting_domain AS "connectingDomain"
      FROM prs_aggregation_units
      WHERE aggregator_id = $1
      ORDER BY id
      `,
      [aggregatorId],
    ),

    pool.query(
      `
      SELECT
        aggregation_unit_id,
        business_type,
        flow_direction,
        enabled,
        hours
      FROM prs_series
      WHERE installation_id = $1
        AND aggregation_unit_id IS NOT NULL
      ORDER BY id
      `,
      [aggregatorId],
    ),

    pool.query(
      `
      SELECT business_type
      FROM prs_aggregator_business_types
      WHERE aggregator_id = $1
        AND enabled = TRUE
      `,
      [aggregatorId],
    ),
  ]);

  const enabledTypes = new Set(typesRes.rows.map((row) => row.business_type));

  return unitsRes.rows.map((unit) => {
    const unitSeries = {};

    for (const row of seriesRes.rows) {
      if (row.aggregation_unit_id !== unit.id) continue;
      if (!row.enabled) continue;
      if (!enabledTypes.has(row.business_type)) continue;

      const key =
        row.business_type === "A61"
          ? `A61_${row.flow_direction || "A01"}`
          : row.business_type;

      unitSeries[key] = {
        enabled: true,
        hours: row.hours,
        businessType: row.business_type,
        flowDirection: row.flow_direction || "A01",
      };
    }

    return {
      ...unit,
      series: unitSeries,
    };
  });
}

/* ================= ROUTES ================= */

router.get("/:id/aggregation-units", listAggregationUnits);
router.post("/:id/aggregation-units", createAggregationUnit);

router.get("/:id/business-types", listAggregatorBusinessTypes);
router.post("/:id/business-types", saveAggregatorBusinessTypes);

router.get("/:id/aggregation-units/:unitId", getAggregationUnit);
router.post("/:id/aggregation-units/:unitId", saveAggregationUnit);

// Видалити окрему установку агрегування
router.delete("/:id/aggregation-units/:unitId", async (req, res) => {
  const { id, unitId } = req.params;

  try {
    const result = await pool.query(
      `
      DELETE FROM prs_aggregation_units
      WHERE id = $1 AND aggregator_id = $2
      `,
      [unitId, id],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: "Aggregation unit not found",
      });
    }

    res.json({ status: "deleted" });
  } catch (err) {
    console.error("DELETE AGGREGATION UNIT ERROR:", err);
    res.status(500).json({
      error: "Delete aggregation unit failed",
    });
  }
});

// Список установок
router.get("/", listInstallations);

// Створити установку
router.post("/", createInstallation);

// Отримати одну установку
router.get("/:id", getInstallation);

// Зберегти зміни
router.post("/:id", saveInstallation);

// Видалити установку
router.delete("/:id", async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      "DELETE FROM prs_installations WHERE id = $1",
      [id],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: "Installation not found",
      });
    }

    res.json({ status: "deleted" });
  } catch (err) {
    console.error("DELETE INSTALLATION ERROR:", err);
    res.status(500).json({
      error: "Delete failed",
    });
  }
});

/* ================= POST XML GENERATION ================= */

// Генерація XML з поточного стану форми
router.post("/:id/xml", async (req, res) => {
  const { id } = req.params;

  try {
    const instRes = await pool.query(
      `
      SELECT
        id AS "installationId",
        name,
        mrid AS "mRID",
        registered_resource AS "registeredResource",
        installation_type AS "installationType"
      FROM prs_installations
      WHERE id = $1
      `,
      [id],
    );

    if (instRes.rowCount === 0) {
      return res.status(404).send("Installation not found");
    }

    const installation = instRes.rows[0];

    const data = {
      ...installation,
      ...req.body,

      // mRID відправника завжди беремо з БД
      mRID: installation.mRID,

      // Для клієнта зберігаємо його registeredResource
      registeredResource: installation.registeredResource,

      // Тип установки також беремо з БД
      installationType: installation.installationType,
    };

    // Якщо це агрегатор — завантажуємо всі його установки та серії
    if (installation.installationType === "aggregator") {
      data.aggregationUnits = await loadAggregationUnitsForXML(id);

      if (data.aggregationUnits.length === 0) {
        return res.status(400).json({
          error: "В агрегатора немає установок агрегації",
        });
      }
    }

    const xml = generateXML(data);

    const docDate = formatDateUA(data.documentDate);

    const fileName = safeFileName(
      `${data.name || data.mRID}--V${data.revisionNumber}-${docDate}`,
    );

    res.setHeader("Content-Type", "application/xml; charset=utf-8");

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${fileName}.xml"`,
    );

    res.send(xml);
  } catch (err) {
    console.error("XML GENERATION ERROR:", err);

    res.status(500).send("XML generation failed");
  }
});

/* ================= GET XML DOWNLOAD ================= */

// Старий GET endpoint залишено для сумісності
router.get("/:id/xml", async (req, res) => {
  const { id } = req.params;

  try {
    const instRes = await pool.query(
      `
      SELECT
        id AS "installationId",
        name,
        mrid AS "mRID",
        registered_resource AS "registeredResource",
        revision_number AS "revisionNumber",
        process_type AS "processType",
        coding_scheme AS "codingScheme",
        document_date AS "documentDate",
        installation_type AS "installationType"
      FROM prs_installations
      WHERE id = $1
      `,
      [id],
    );

    if (instRes.rowCount === 0) {
      return res.status(404).send("Installation not found");
    }

    const installation = instRes.rows[0];

    // Агрегатор
    if (installation.installationType === "aggregator") {
      installation.aggregationUnits = await loadAggregationUnitsForXML(id);

      if (installation.aggregationUnits.length === 0) {
        return res.status(400).send("Aggregator has no aggregation units");
      }
    } else {
      // Звичайна клієнтська установка
      const seriesRes = await pool.query(
        `
        SELECT
          business_type,
          flow_direction,
          enabled,
          hours
        FROM prs_series
        WHERE installation_id = $1
          AND aggregation_unit_id IS NULL
        `,
        [id],
      );

      installation.series = {};

      for (const row of seriesRes.rows) {
        const key =
          row.business_type === "A61"
            ? `A61_${row.flow_direction || "A01"}`
            : row.business_type;

        installation.series[key] = {
          enabled: row.enabled,
          hours: row.hours,
          businessType: row.business_type,
          flowDirection: row.flow_direction || "A01",
        };
      }
    }

    const xml = generateXML(installation);

    const docDate = formatDateUA(installation.documentDate);

    const fileName = safeFileName(
      `${installation.name || installation.mRID}--V${installation.revisionNumber}-${docDate}`,
    );

    res.setHeader("Content-Type", "application/xml; charset=utf-8");

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${fileName}.xml"`,
    );

    res.send(xml);
  } catch (err) {
    console.error("XML DOWNLOAD ERROR:", err);

    res.status(500).send("XML generation failed");
  }
});

export default router;
