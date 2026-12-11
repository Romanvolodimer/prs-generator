import { pool } from "../db.js";

/* ================= LIST INSTALLATIONS ================= */
/**
 * Повертає список установок (без серій)
 */
export async function listInstallations(req, res) {
  const { rows } = await pool.query(`
    SELECT
      id AS "installationId",
      name,
      installation_type AS "installationType",
      mrid AS "mRID",
      registered_resource AS "registeredResource",
      revision_number AS "revisionNumber",
      process_type AS "processType",
      coding_scheme AS "codingScheme",
      document_date AS "documentDate",
      EXTRACT(YEAR FROM COALESCE(document_date, NOW()))::int AS year
    FROM prs_installations
    ORDER BY created_at DESC
  `);

  res.json(rows);
}

/* ================= CREATE INSTALLATION ================= */
/**
 * Створює нову установку
 */

export async function createInstallation(req, res) {
  const {
    name,
    mRID,
    registeredResource,
    installationType = "client",
  } = req.body;

  if (!name || !mRID || !registeredResource) {
    return res.status(400).json({
      error: "name, mRID, registeredResource — обовʼязкові",
    });
  }

  if (!["client", "aggregator"].includes(installationType)) {
    return res.status(400).json({
      error: "Невідомий тип установки",
    });
  }

  const { rows } = await pool.query(
    `
    INSERT INTO prs_installations
      (name, mrid, registered_resource, installation_type)
    VALUES ($1, $2, $3, $4)
    RETURNING
      id AS "installationId",
      name,
      mrid AS "mRID",
      registered_resource AS "registeredResource",
      installation_type AS "installationType",
      revision_number AS "revisionNumber",
      process_type AS "processType",
      coding_scheme AS "codingScheme",
      document_date AS "documentDate"
    `,
    [name, mRID, registeredResource, installationType],
  );

  res.status(201).json(rows[0]);
}

/* ================= GET INSTALLATION ================= */
/**
 * Повертає установку + її серії
 */
export async function getInstallation(req, res) {
  const { id } = req.params;

  const client = await pool.connect();
  try {
    const instRes = await client.query(
      `
      SELECT
        id AS "installationId",
        name,
        installation_type AS "installationType",
        mrid AS "mRID",
        registered_resource AS "registeredResource",
        revision_number AS "revisionNumber",
        process_type AS "processType",
        coding_scheme AS "codingScheme",
        document_date AS "documentDate"
      FROM prs_installations
      WHERE id = $1
      `,
      [id],
    );

    if (instRes.rowCount === 0) {
      return res.status(404).json({ error: "Installation not found" });
    }

    const installation = instRes.rows[0];

    const seriesRes = await client.query(
      `
      SELECT business_type, flow_direction, enabled, hours
      FROM prs_series
      WHERE installation_id = $1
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

    res.json(installation);
  } finally {
    client.release();
  }
}

/* ================= SAVE INSTALLATION ================= */
/**
 * UPDATE установки + повний reset серій
 */

export async function saveInstallation(req, res) {
  const { id } = req.params;
  const data = req.body;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Перевіряємо тип установки
    const installationRes = await client.query(
      `
        SELECT installation_type
        FROM prs_installations
        WHERE id = $1
        FOR UPDATE
      `,
      [id],
    );

    if (installationRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Installation not found" });
    }

    const installationType = installationRes.rows[0].installation_type;

    // Оновлюємо загальні параметри документа
    await client.query(
      `
        UPDATE prs_installations
        SET
          revision_number = $1,
          process_type = $2,
          coding_scheme = $3,
          document_date = $4,
          updated_at = NOW()
        WHERE id = $5
      `,
      [
        data.revisionNumber,
        data.processType,
        data.codingScheme,
        data.documentDate || null,
        id,
      ],
    );

    // Серії агрегатора зберігаються виключно через saveAggregationUnit()
    if (installationType === "aggregator") {
      await client.query("COMMIT");
      return res.json({
        status: "ok",
        message:
          "Параметри агрегатора збережено. Серії установок не змінювалися.",
      });
    }

    // Стару логіку клієнтських установок залишаємо
    await client.query(
      `DELETE FROM prs_series
       WHERE installation_id = $1
         AND aggregation_unit_id IS NULL`,
      [id],
    );

    for (const [businessType, s] of Object.entries(data.series || {})) {
      await client.query(
        `
          INSERT INTO prs_series
            (installation_id, business_type, flow_direction, enabled, hours)
          VALUES ($1, $2, $3, $4, $5)
        `,
        [
          id,
          s.businessType || businessType,
          s.flowDirection || "A01",
          s.enabled,
          JSON.stringify(s.hours),
        ],
      );
    }

    await client.query("COMMIT");
    res.json({ status: "ok" });
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

/* ================= AGGREGATION UNITS ================= */

/**
 * Повертає всі одиниці агрегації конкретного агрегатора
 */
export async function listAggregationUnits(req, res) {
  const { id } = req.params;

  // Перевіряємо, що установка існує і є агрегатором
  const aggregatorRes = await pool.query(
    `
    SELECT id
    FROM prs_installations
    WHERE id = $1
      AND installation_type = 'aggregator'
    `,
    [id],
  );

  if (aggregatorRes.rowCount === 0) {
    return res.status(404).json({
      error: "Агрегатора не знайдено",
    });
  }

  const { rows } = await pool.query(
    `
    SELECT
      id,
      aggregator_id AS "aggregatorId",
      name,
      region,
      registered_resource AS "registeredResource",
      connecting_domain AS "connectingDomain",
      coding_scheme AS "codingScheme"
    FROM prs_aggregation_units
    WHERE aggregator_id = $1
    ORDER BY id ASC
    `,
    [id],
  );

  res.json(rows);
}
/**
 * Створює нову одиницю агрегації
 */
export async function createAggregationUnit(req, res) {
  const { id } = req.params;

  const {
    name,
    region,
    registeredResource,
    connectingDomain,
    codingScheme = "A01",
  } = req.body;

  if (!name || !region || !registeredResource || !connectingDomain) {
    return res.status(400).json({
      error: "Усі поля одиниці агрегації обов'язкові",
    });
  }

  const aggregatorRes = await pool.query(
    `
    SELECT id
    FROM prs_installations
    WHERE id = $1
      AND installation_type = 'aggregator'
    `,
    [id],
  );

  if (aggregatorRes.rowCount === 0) {
    return res.status(404).json({
      error: "Агрегатора не знайдено",
    });
  }

  const { rows } = await pool.query(
    `
    INSERT INTO prs_aggregation_units (
      aggregator_id,
      name,
      region,
      registered_resource,
      connecting_domain,
      coding_scheme
    )
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING
      id,
      aggregator_id AS "aggregatorId",
      name,
      region,
      registered_resource AS "registeredResource",
      connecting_domain AS "connectingDomain",
      coding_scheme AS "codingScheme"
    `,
    [id, name, region, registeredResource, connectingDomain, codingScheme],
  );

  res.status(201).json(rows[0]);
}

/**
 * Повертає одиницю агрегації разом із її PRS-серіями
 */
export async function getAggregationUnit(req, res) {
  const { id, unitId } = req.params;

  const { rows } = await pool.query(
    `
    SELECT
      id,
      aggregator_id AS "aggregatorId",
      name,
      region,
      registered_resource AS "registeredResource",
      connecting_domain AS "connectingDomain",
      coding_scheme AS "codingScheme"
    FROM prs_aggregation_units
    WHERE id = $1
      AND aggregator_id = $2
    `,
    [unitId, id],
  );

  if (rows.length === 0) {
    return res.status(404).json({
      error: "Одиницю агрегації не знайдено",
    });
  }

  const unit = rows[0];

  const seriesRes = await pool.query(
    `
    SELECT business_type, flow_direction, enabled, hours
    FROM prs_series
    WHERE aggregation_unit_id = $1
    `,
    [unitId],
  );

  unit.series = {};

  for (const row of seriesRes.rows) {
    const key =
      row.business_type === "A61"
        ? `A61_${row.flow_direction || "A01"}`
        : row.business_type;

    unit.series[key] = {
      enabled: row.enabled,
      hours: row.hours,
      businessType: row.business_type,
      flowDirection: row.flow_direction || "A01",
    };
  }

  res.json(unit);
}

/**
 * Зберігає PRS-серії одиниці агрегації
 */
export async function saveAggregationUnit(req, res) {
  const { id, unitId } = req.params;
  const data = req.body;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Перевіряємо належність одиниці агрегатору
    const unitRes = await client.query(
      `
      SELECT id
      FROM prs_aggregation_units
      WHERE id = $1
        AND aggregator_id = $2
      `,
      [unitId, id],
    );

    if (unitRes.rowCount === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        error: "Одиницю агрегації не знайдено",
      });
    }

    // Оновлюємо метадані одиниці
    await client.query(
      `
      UPDATE prs_aggregation_units
      SET
        name = $1,
        region = $2,
        registered_resource = $3,
        connecting_domain = $4,
        coding_scheme = $5,
        updated_at = NOW()
      WHERE id = $6
      `,
      [
        data.name,
        data.region,
        data.registeredResource,
        data.connectingDomain,
        data.codingScheme || "A01",
        unitId,
      ],
    );

    // Видаляємо попередні серії цієї одиниці
    await client.query(
      `DELETE FROM prs_series WHERE aggregation_unit_id = $1`,
      [unitId],
    );

    // Записуємо нові серії
    for (const [businessType, s] of Object.entries(data.series || {})) {
      await client.query(
        `
        INSERT INTO prs_series
        (
          installation_id,
          aggregation_unit_id,
          business_type,
          flow_direction,
          enabled,
          hours
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [
          id,
          unitId,
          s.businessType || businessType,
          s.flowDirection || "A01",
          s.enabled,
          JSON.stringify(s.hours),
        ],
      );
    }

    await client.query("COMMIT");

    res.json({ status: "ok" });
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
/* ================= AGGREGATOR BUSINESS TYPES ================= */

/**
 * Повертає спільні BusinessType агрегатора
 */
export async function listAggregatorBusinessTypes(req, res) {
  const { id } = req.params;

  const aggregatorRes = await pool.query(
    `
    SELECT id
    FROM prs_installations
    WHERE id = $1
      AND installation_type = 'aggregator'
    `,
    [id],
  );

  if (aggregatorRes.rowCount === 0) {
    return res.status(404).json({
      error: "Агрегатора не знайдено",
    });
  }

  const { rows } = await pool.query(
    `
    SELECT
      id,
      business_type AS "businessType",
      enabled
    FROM prs_aggregator_business_types
    WHERE aggregator_id = $1
    ORDER BY business_type ASC
    `,
    [id],
  );

  res.json(rows);
}

/* ================= SAVE AGGREGATOR BUSINESS TYPES ================= */

/**
 * Повністю оновлює спільні BusinessType агрегатора
 */
export async function saveAggregatorBusinessTypes(req, res) {
  const { id } = req.params;
  const { businessTypes } = req.body;

  if (!Array.isArray(businessTypes)) {
    return res.status(400).json({
      error: "businessTypes має бути масивом",
    });
  }

  const seen = new Set();

  for (const item of businessTypes) {
    if (
      !item.businessType ||
      typeof item.businessType !== "string" ||
      (item.enabled !== undefined && typeof item.enabled !== "boolean")
    ) {
      return res.status(400).json({
        error: "Некоректні дані BusinessType",
      });
    }

    if (seen.has(item.businessType)) {
      return res.status(400).json({
        error: `Дубль BusinessType: ${item.businessType}`,
      });
    }

    seen.add(item.businessType);
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const aggregatorRes = await client.query(
      `
      SELECT id
      FROM prs_installations
      WHERE id = $1
        AND installation_type = 'aggregator'
      `,
      [id],
    );

    if (aggregatorRes.rowCount === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        error: "Агрегатора не знайдено",
      });
    }

    await client.query(
      `
      DELETE FROM prs_aggregator_business_types
      WHERE aggregator_id = $1
      `,
      [id],
    );

    for (const item of businessTypes) {
      await client.query(
        `
        INSERT INTO prs_aggregator_business_types
          (aggregator_id, business_type, enabled)
        VALUES ($1, $2, $3)
        `,
        [id, item.businessType, item.enabled ?? true],
      );
    }

    await client.query("COMMIT");

    res.json({ status: "ok" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("SAVE AGGREGATOR BUSINESS TYPES ERROR:", err);

    res.status(500).json({
      error: "Не вдалося зберегти BusinessType",
    });
  } finally {
    client.release();
  }
}
