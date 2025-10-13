import Query from '@arcgis/core/rest/support/Query'
import { executeQueryJSON } from '@arcgis/core/rest/query'

const DEFAULT_MAX_RECORDS = 1000

/**
 * Formats a YYYY-MM-DD string for ArcGIS date filtering.
 * ArcGIS expects either DATE or TIMESTAMP literal values.
 */
function toArcGISTimestamp(dateString, endOfDay = false) {
  if (!dateString) {
    return null
  }

  const iso = endOfDay
    ? new Date(`${dateString}T23:59:59`)
    : new Date(`${dateString}T00:00:00`)

  const [datePart] = iso.toISOString().split('.')

  return `DATE '${datePart.replace('T', ' ')}'`
}

function sanitizeForSql(value) {
  return value?.replace(/'/g, "''")
}

export async function querySurveyRecords({
  layerUrl,
  caseField,
  caseNumber,
  dateField,
  startDate,
  endDate,
  outFields = ['*'],
  orderByFields,
  maxRecords = DEFAULT_MAX_RECORDS,
}) {
  if (!layerUrl) {
    throw new Error('Survey layer URL is not configured.')
  }

  const where = buildWhereClause({ caseField, caseNumber, dateField, startDate, endDate })

  const query = new Query({
    where,
    outFields,
    returnGeometry: false,
    num: maxRecords,
    orderByFields,
  })

  const response = await executeQueryJSON(layerUrl, query)

  return {
    features: response.features?.map((feature) => feature.attributes) ?? [],
    fields: response.fields ?? [],
  }
}

function buildWhereClause({ caseField, caseNumber, dateField, startDate, endDate }) {
  const clauses = ['1=1']

  if (caseField && caseNumber) {
    const value = sanitizeForSql(caseNumber.trim())
    if (value) {
      clauses.push(`UPPER(${caseField}) LIKE '%${value.toUpperCase()}%'`)
    }
  }

  if (dateField && startDate) {
    const formattedStart = toArcGISTimestamp(startDate)
    if (formattedStart) {
      clauses.push(`${dateField} >= ${formattedStart}`)
    }
  }

  if (dateField && endDate) {
    const formattedEnd = toArcGISTimestamp(endDate, true)
    if (formattedEnd) {
      clauses.push(`${dateField} <= ${formattedEnd}`)
    }
  }

  return clauses.join(' AND ')
}

