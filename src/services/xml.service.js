/* ===================== HELPERS ===================== */

function xmlEscape(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[char],
  );
}

function formatDate(date) {
  return date.toISOString().split("T")[0];
}

function minusOneDay(date) {
  const d = new Date(date);
  d.setDate(d.getDate() - 1);
  return d;
}

/* ===================== POINTS ===================== */
/**
 * 24 години → 96 Point (15 хв)
 * значення завжди з 1 знаком після коми
 */
function generatePoints(hours) {
  let position = 1;
  let xml = "";

  for (let hour = 0; hour < 24; hour++) {
    const value = Number(hours[hour] || 0).toFixed(1);

    for (let q = 0; q < 4; q++) {
      xml += `
                            <Point>
                                <position>${position}</position>
                                <quantity>${value}</quantity>
                            </Point>`;
      position++;
    }
  }

  return xml;
}

/* ===================== TIME SERIES ===================== */

const FLOW_DIRECTION_TYPES = ["A60", "A61", "A96"];

function generateTimeSeries({
  index,
  businessType,
  flowDirection,
  timeIntervalXML,
  hours,
  installationCode,
  registeredResource,
  connectingDomain = "10Y1001C--000182",
}) {
  const flowDirectionXML = FLOW_DIRECTION_TYPES.includes(businessType)
    ? `
                <flowDirection.direction>${flowDirection || "A01"}</flowDirection.direction>`
    : "";

  return `
            <PlannedResource_TimeSeries>
                <mRID>TS${index}</mRID>
                <businessType>${businessType}</businessType>
${flowDirectionXML}
                <product>8716867000016</product>
                <connecting_Domain.mRID codingScheme="A01">${xmlEscape(connectingDomain)}</connecting_Domain.mRID>
                <registeredResource.mRID codingScheme="A01">${registeredResource}</registeredResource.mRID>
                <resourceProvider_MarketParticipant.mRID
                codingScheme="A01">${installationCode}</resourceProvider_MarketParticipant.mRID>
                <measurement_Unit.name>MAW</measurement_Unit.name>

                <Series_Period>
${timeIntervalXML}
                    <resolution>PT15M</resolution>
${generatePoints(hours)}
                </Series_Period>
            </PlannedResource_TimeSeries>`;
}

function generateAggregatorTimeSeries(units, timeIntervalXML, aggregatorMRID) {
  let xml = "";
  let counter = 1;

  for (const unit of units) {
    for (const [seriesKey, s] of Object.entries(unit.series || {})) {
      if (!s.enabled) continue;

      const businessType =
        s.businessType || (seriesKey.startsWith("A61_") ? "A61" : seriesKey);

      const flowDirection =
        s.flowDirection || (seriesKey === "A61_A02" ? "A02" : "A01");

      xml += generateTimeSeries({
        index: counter++,
        businessType,
        flowDirection,
        timeIntervalXML,
        hours: s.hours,
        installationCode: aggregatorMRID,
        registeredResource: unit.registeredResource,
        connectingDomain: unit.connectingDomain,
      });
    }
  }

  return xml;
}

/* ===================== DOCUMENT ===================== */

export function generateXML(data) {
  const {
    mRID,
    revisionNumber,
    processType,
    documentDate,
    series,
    documentType = "A14",
    senderRole = "A27",
    receiverMRID = "10X1001C--00001X",
    receiverCodingScheme = "A01",
    receiverRole = "A04",
  } = data;

  const createdDateTime = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

  /* ===== DATE LOGIC ===== */
  const endDateObj = new Date(documentDate);
  const startDateObj = minusOneDay(endDateObj);

  const startDate = formatDate(startDateObj);
  const endDate = formatDate(endDateObj);

  /* ===== DOCUMENT MRID ===== */
  const documentMRID = `${mRID}-${endDate}`;

  /* ===== TIME INTERVAL ===== */
  const timeIntervalXML = `
                        <timeInterval>
                            <start>${startDate}T22:00Z</start>
                            <end>${endDate}T22:00Z</end>
                        </timeInterval>`;

  /* ===== TIME SERIES ===== */
  /* ===== TIME SERIES ===== */
  /* ===== TIME SERIES ===== */

  let seriesXML = "";

  if (Array.isArray(data.aggregationUnits)) {
    seriesXML = generateAggregatorTimeSeries(
      data.aggregationUnits,
      timeIntervalXML,
      mRID,
    );
  } else {
    let counter = 1;

    for (const [seriesKey, s] of Object.entries(series || {})) {
      if (!s.enabled) continue;

      const businessType =
        s.businessType || (seriesKey.startsWith("A61_") ? "A61" : seriesKey);

      const flowDirection =
        s.flowDirection || (seriesKey === "A61_A02" ? "A02" : "A01");

      seriesXML += generateTimeSeries({
        index: counter,
        businessType,
        flowDirection,
        timeIntervalXML,
        hours: s.hours,
        installationCode: mRID,
        registeredResource: data.registeredResource,
      });

      counter++;
    }
  }
  /* ===== FINAL XML ===== */
  return `<?xml version="1.0" encoding="utf-8"?>

<PlannedResourceSchedule_MarketDocument
        xmlns="urn:iec62325.351:tc57wg16:451-7:plannedresourcescheduledocument:6:0"
        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
        xsi:schemaLocation="urn:iec62325.351:tc57wg16:451-7:plannedresourcescheduledocument:6:0 ../../xsd/iec62325-451-7-plannedressourceschedule_v6_0.xsd">

    <mRID>${documentMRID}</mRID>
    <revisionNumber>${revisionNumber}</revisionNumber>
    <type>${xmlEscape(documentType)}</type>
    <process.processType>${xmlEscape(processType)}</process.processType>

    <sender_MarketParticipant.mRID
    codingScheme="${xmlEscape(data.codingScheme || "A01")}">${xmlEscape(mRID)}</sender_MarketParticipant.mRID>
    <sender_MarketParticipant.marketRole.type>${xmlEscape(senderRole)}</sender_MarketParticipant.marketRole.type>

    <receiver_MarketParticipant.mRID codingScheme="${xmlEscape(data.receiverCodingScheme || "A01")}">${xmlEscape(receiverMRID)}</receiver_MarketParticipant.mRID>
    <receiver_MarketParticipant.marketRole.type>${xmlEscape(receiverRole)}</receiver_MarketParticipant.marketRole.type>

    <createdDateTime>${createdDateTime}</createdDateTime>

    <schedule_Period.timeInterval>
        <start>${startDate}T22:00Z</start>
        <end>${endDate}T22:00Z</end>
    </schedule_Period.timeInterval>

${seriesXML}
</PlannedResourceSchedule_MarketDocument>`;
}
