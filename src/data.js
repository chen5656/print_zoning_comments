export const EMPTY_FIELD_PLACEHOLDER = '—'

export function parseCsv(text) {
  const rows = []
  let field = ''
  let row = []
  let insideQuotes = false

  const finishField = () => {
    row.push(field)
    field = ''
  }

  const finishRow = () => {
    finishField()
    rows.push(row)
    row = []
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]

    if (insideQuotes) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (character === '"') {
        insideQuotes = false
      } else {
        field += character
      }
    } else if (character === '"') {
      insideQuotes = true
    } else if (character === ',') {
      finishField()
    } else if (character === '\r' || character === '\n') {
      finishRow()
      if (character === '\r' && text[index + 1] === '\n') index += 1
    } else {
      field += character
    }
  }

  if (insideQuotes) throw new Error('CSV ended before a closing quote was found.')
  if (field !== '' || row.length > 0) finishRow()
  if (rows.length === 0) return { headers: [], records: [] }

  const headers = rows[0].map((header, index) => header.trim() || `Column ${index + 1}`)
  const dataRows = rows.slice(1).filter((dataRow) => dataRow.some((cell) => cell.trim() !== ''))
  const records = dataRows.map((dataRow) =>
    Object.fromEntries(headers.map((header, index) => [header, dataRow[index] ?? '']))
  )

  return { headers, records }
}

export function resolveFieldNames(headers) {
  const entries = headers.map((original) => ({ original, normalized: normalizeHeader(original) }))
  const find = (synonyms = [], keywordSets = []) => {
    for (const synonym of synonyms) {
      const match = entries.find(({ normalized }) => normalized === normalizeHeader(synonym))
      if (match) return match.original
    }
    for (const keywords of keywordSets) {
      const match = entries.find(({ normalized }) =>
        keywords.every((keyword) => normalized.includes(normalizeHeader(keyword)))
      )
      if (match) return match.original
    }
    return null
  }

  return {
    caseNumber: find(
      ['Case Number', 'CaseNumber', 'Case #', 'Case No', 'Case_No', 'CaseID', 'Case Id'],
      [['case', 'number'], ['case', 'id']]
    ),
    caseName: find(['Case Name', 'Case Title', 'Case_Name', 'CaseTitle', 'Zoning Case']),
    caseDescription: find(
      ['Case Description', 'Case Summary', 'Description', 'Case Overview', 'Summary'],
      [['case', 'description']]
    ),
    pcHearingDate: find(
      ['PC Hearing Date', 'Plan Commission Hearing Date', 'Planning Commission Hearing Date'],
      [['pc', 'hearing', 'date'], ['plan', 'commission', 'date']]
    ),
    ccHearingDate: find(
      ['CC Hearing Date', 'City Council Hearing Date'],
      [['cc', 'hearing', 'date'], ['city', 'council', 'date']]
    ),
    plannerName: find(['Planner Name', 'Planner', 'Case Planner', 'Staff Planner']),
    creationDate: find(
      ['CreationDate', 'Created Date', 'Creation Date', 'Case Created Date', 'Created On'],
      [['created', 'date'], ['creation', 'date']]
    ),
    respondentName: find(['Respondent Name', 'Full Name', 'Name', 'Contact Name']),
    respondentFirstName: find(['First Name', 'Respondent First Name', 'Given Name']),
    respondentLastName: find(['Last Name', 'Respondent Last Name', 'Surname']),
    position: find(
      ['Position', 'Stance', 'For or Against', 'For/Against', 'Support/Oppose'],
      [['for', 'against'], ['support', 'oppose']]
    ),
    email: find(['Email', 'Email Address', 'E-mail', 'Primary Email']),
    phone: find(['Phone', 'Phone Number', 'Primary Phone', 'Contact Phone']),
    address: find(['Address', 'Street Address', 'Mailing Address', 'Address 1', 'field_23']),
    address2: find(['Address 2', 'Street Address 2', 'Mailing Address 2', 'Apt/Suite']),
    city: find(['City', 'Municipality', 'Town']),
    state: find(['State', 'Province', 'Region']),
    postalCode: find(['Zip', 'Zip Code', 'Postal Code', 'Post Code']),
    comment: find(
      ['Comment', 'Comments', 'Response', 'Public Comments', 'Additional Comments'],
      [['comment']]
    ),
  }
}

export function groupRecordsByCase(records, caseField) {
  if (!caseField) return []
  const groups = []
  const groupsByKey = new Map()

  records.forEach((record, index) => {
    const caseValue = valueOf(record, caseField) || 'Unknown case'
    const caseKey = normalizeHeader(caseValue) || `case${index}`
    if (!groupsByKey.has(caseKey)) {
      const group = { caseValue, caseKey, records: [] }
      groupsByKey.set(caseKey, group)
      groups.push(group)
    }
    groupsByKey.get(caseKey).records.push(record)
  })

  return groups
}

export function buildCaseDetails(group, fields, metadata, overrides = {}) {
  if (!group?.records?.length) return null
  const first = group.records[0]
  const from = (field) => valueOf(first, field)
  const caseName = from(fields.caseName) || metadata?.projectType || metadata?.projectDescription || ''
  const description = from(fields.caseDescription) || metadata?.projectDescription || ''
  const editableValue = (field, metadataField) =>
    overrides[metadataField] || from(field) || metadata?.[metadataField] || ''

  const headerItems = [
    { label: 'Case Number', value: group.caseValue || EMPTY_FIELD_PLACEHOLDER, emphasis: true },
    editableHeader('PC Hearing Date', 'pcHearingDate', 'date', fields.pcHearingDate),
    editableHeader('CC Hearing Date', 'ccHearingDate', 'date', fields.ccHearingDate),
    editableHeader('Planner Name', 'plannerName', 'text', fields.plannerName),
  ]

  function editableHeader(label, field, type, csvField) {
    const original = from(csvField) || metadata?.[field] || ''
    return {
      label,
      field,
      type,
      value: editableValue(csvField, field) || EMPTY_FIELD_PLACEHOLDER,
      isEditable: Boolean(overrides[field]) || !original,
    }
  }

  return {
    caseKey: group.caseKey,
    headerItems,
    summaryLines: description && description !== caseName ? [description] : [],
    responses: group.records.map((record, index) => ({
      id: `${group.caseKey}-response-${index}`,
      respondentName: respondentName(record, fields),
      creationDate: valueOf(record, fields.creationDate),
      position: valueOf(record, fields.position),
      email: valueOf(record, fields.email),
      phone: valueOf(record, fields.phone),
      comment: valueOf(record, fields.comment),
      addressLines: addressLines(record, fields),
    })),
  }
}

function respondentName(record, fields) {
  return (
    valueOf(record, fields.respondentName) ||
    [valueOf(record, fields.respondentFirstName), valueOf(record, fields.respondentLastName)]
      .filter(Boolean)
      .join(' ')
  )
}

function addressLines(record, fields) {
  const city = valueOf(record, fields.city)
  const statePostal = [valueOf(record, fields.state), valueOf(record, fields.postalCode)]
    .filter(Boolean)
    .join(' ')
  return [
    valueOf(record, fields.address),
    valueOf(record, fields.address2),
    [city, statePostal].filter(Boolean).join(', '),
  ].filter(Boolean)
}

export function valueOf(record, field) {
  return record && field && record[field] != null ? String(record[field]).trim() : ''
}

function normalizeHeader(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}
