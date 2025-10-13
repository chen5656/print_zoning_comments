const CASE_METADATA_LAYER_URL =
  'https://maps.garlandtx.gov/arcgis/rest/services/Test/GISDEV_DBO_Zoning_cases/MapServer/0'

const FIELD_MAPPINGS = {
  OBJECTID: 'objectId',
  CASE_NUMBER: 'caseNumber',
  PROJECT_TYPE: 'projectType',
  PROJECT_DESCRIPTION: 'projectDescription',
  PROJECT_DESCRIPTION_SPANISH: 'projectDescriptionSpanish',
  PROJECT_DESCRIPTION_VIETNAMESE: 'projectDescriptionVietnamese',
  PLANNER_NAME: 'plannerName',
  PLANNER_EMAIL: 'plannerEmail',
  PLANNER_PHONE: 'plannerPhone',
  SPANISH_PLANNER_NAME: 'spanishPlannerName',
  SPANISH_PLANNER_EMAIL: 'spanishPlannerEmail',
  SPANISH_PLANNER_PHONE: 'spanishPlannerPhone',
  NOTES: 'notes',
  PC_HEARING_DATE: 'pcHearingDate',
  CC_HEARING_DATE: 'ccHearingDate',
}

const OUT_FIELDS = Object.keys(FIELD_MAPPINGS).join(',')

function isAbortError(error) {
  return error?.name === 'AbortError'
}

function sanitizeCaseNumber(caseNumber) {
  return caseNumber?.replace(/'/g, "''").trim()
}

function buildWhereClause(caseNumber) {
  const sanitized = sanitizeCaseNumber(caseNumber)
  if (!sanitized) {
    return null
  }

  return `UPPER(CASE_NUMBER) = '${sanitized.toUpperCase()}'`
}

function mapArcGisAttributes(attributes) {
  if (!attributes || typeof attributes !== 'object') {
    return null
  }

  const result = {}

  Object.entries(FIELD_MAPPINGS).forEach(([arcField, mappedField]) => {
    if (!(arcField in attributes) || attributes[arcField] === null || attributes[arcField] === undefined) {
      return
    }

    const value = attributes[arcField]
    result[mappedField] = typeof value === 'string' ? value.trim() : value
  })

  return result
}

async function executeCaseMetadataQuery(whereClause, { signal } = {}) {
  if (!whereClause) {
    return null
  }

  const params = new URLSearchParams({
    f: 'json',
    where: whereClause,
    outFields: OUT_FIELDS,
    returnGeometry: 'false',
    resultRecordCount: '1',
  })

  const response = await fetch(`${CASE_METADATA_LAYER_URL}/query?${params.toString()}`, { signal })

  if (!response.ok) {
    throw new Error(`Case metadata request failed with status ${response.status}`)
  }

  const data = await response.json()

  if (data?.error) {
    const message = data.error.message || 'ArcGIS service returned an error.'
    throw new Error(message)
  }

  const attributes = data?.features?.[0]?.attributes

  return mapArcGisAttributes(attributes)
}

export async function fetchCaseMetadataForEntries(entries, { signal } = {}) {
  if (!entries || entries.length === 0) {
    return { metadata: new Map(), failures: [] }
  }

  const metadata = new Map()
  const failures = []

  await Promise.all(
    entries.map(async ({ caseKey, caseNumber }) => {
      const whereClause = buildWhereClause(caseNumber)

      if (!whereClause) {
        failures.push({
          caseKey,
          caseNumber,
          error: new Error('Case number was missing or invalid.'),
        })
        return
      }

      try {
        const attributes = await executeCaseMetadataQuery(whereClause, { signal })

        if (attributes) {
          metadata.set(caseKey, {
            ...attributes,
            sourceCaseNumber: caseNumber,
          })
        } else {
          failures.push({
            caseKey,
            caseNumber,
            error: new Error('No case metadata was returned by the GIS service.'),
          })
        }
      } catch (error) {
        if (isAbortError(error)) {
          throw error
        }

        failures.push({
          caseKey,
          caseNumber,
          error,
        })
      }
    })
  )

  return { metadata, failures }
}

