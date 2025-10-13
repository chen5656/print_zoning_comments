import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { fetchCaseMetadataForEntries } from './services/caseMetadataService'

function App() {
  const [headers, setHeaders] = useState([])
  const [records, setRecords] = useState([])
  const [fileName, setFileName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)
  const [caseMetadata, setCaseMetadata] = useState(() => new Map())
  const [metadataLoading, setMetadataLoading] = useState(false)
  const [metadataError, setMetadataError] = useState('')
  const fileInputRef = useRef(null)

  const columns = useMemo(() => headers, [headers])
  const hasData = records.length > 0
  const fieldNames = useMemo(() => resolveFieldNames(headers), [headers])
  const groupedCases = useMemo(
    () => groupRecordsByCase(records, fieldNames.caseNumber),
    [records, fieldNames.caseNumber]
  )
  const canGroupByCase = Boolean(fieldNames.caseNumber)
  const caseCount = groupedCases.length
  const resultsSummary = loading
    ? 'Processing CSV...'
    : hasData
    ? canGroupByCase
      ? `Showing ${records.length} response${records.length === 1 ? '' : 's'} across ${caseCount} case${caseCount === 1 ? '' : 's'}`
      : `Showing ${records.length} record${records.length === 1 ? '' : 's'}`
    : 'No records loaded yet'

  useEffect(() => {
    if (!canGroupByCase || groupedCases.length === 0) {
      setCaseMetadata((prev) => (prev.size === 0 ? prev : new Map()))
      setMetadataError((prev) => (prev ? '' : prev))
      setMetadataLoading(false)
      return
    }

    let isCancelled = false
    const controller = new AbortController()

    const entries = groupedCases
      .map((group) => ({
        caseKey: group.caseKey,
        caseNumber: group.caseValue,
      }))
      .filter((entry) => entry.caseNumber && entry.caseNumber !== 'Unknown case')

    if (entries.length === 0) {
      setCaseMetadata((prev) => (prev.size === 0 ? prev : new Map()))
      setMetadataError((prev) => (prev ? '' : prev))
      setMetadataLoading(false)
      return () => {
        isCancelled = true
        controller.abort()
      }
    }

    setCaseMetadata(new Map())
    setMetadataLoading(true)
    setMetadataError('')

    fetchCaseMetadataForEntries(entries, { signal: controller.signal })
      .then(({ metadata, failures }) => {
        if (isCancelled) {
          return
        }

        setCaseMetadata(metadata)

        if (failures.length > 0) {
          const failedCount = failures.length
          const totalCount = entries.length
          const message =
            failedCount === totalCount
              ? 'Unable to load case details from the GIS service.'
              : 'Some case details could not be retrieved from the GIS service.'
          setMetadataError(message)
        }
      })
      .catch((err) => {
        if (isCancelled || err?.name === 'AbortError') {
          return
        }
        console.error(err)
        setCaseMetadata(new Map())
        setMetadataError('Unable to load case details from the GIS service.')
      })
      .finally(() => {
        if (!isCancelled) {
          setMetadataLoading(false)
        }
      })

    return () => {
      isCancelled = true
      controller.abort()
    }
  }, [canGroupByCase, groupedCases])

  const handleFileChange = useCallback((event) => {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    setError('')

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Please upload a .csv file exported from the survey.')
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      return
    }

    setLoading(true)

    const reader = new FileReader()

    reader.onload = () => {
      try {
        const rawText = typeof reader.result === 'string' ? reader.result : ''
        const text = rawText.replace(/^\uFEFF/, '')
        const { headers: parsedHeaders, rows } = parseCsv(text)

        if (parsedHeaders.length === 0) {
          throw new Error('The CSV file does not have a header row.')
        }

        const filteredRows = rows.filter((row) =>
          row.some((cell) => (cell ?? '').trim() !== '')
        )

        if (filteredRows.length === 0) {
          throw new Error('No data rows found in the uploaded CSV.')
        }

        const parsedRecords = filteredRows.map((row) => {
          const record = {}
          parsedHeaders.forEach((header, index) => {
            record[header] = row[index] ?? ''
          })
          return record
        })

        setHeaders(parsedHeaders)
        setRecords(parsedRecords)
        setFileName(file.name)
        setLastUpdated(new Date())
      } catch (err) {
        console.error(err)
        setError(err instanceof Error ? err.message : 'Failed to read the CSV file.')
        setHeaders([])
        setRecords([])
        setFileName('')
        setLastUpdated(null)
      } finally {
        setLoading(false)
        if (fileInputRef.current) {
          fileInputRef.current.value = ''
        }
      }
    }

    reader.onerror = () => {
      setError('Unable to read the selected file. Please try again.')
      setLoading(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }

    reader.readAsText(file)
  }, [])

  const handleClear = useCallback(() => {
    setHeaders([])
    setRecords([])
    setFileName('')
    setError('')
    setLastUpdated(null)
    setCaseMetadata(new Map())
    setMetadataError('')
    setMetadataLoading(false)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }, [])

  const handlePrint = useCallback(() => {
    if (hasData) {
      window.print()
    }
  }, [hasData])

  return (
    <div className="app">
      <header className="app__header">
        <div>
          <h1>Printable zoning comments</h1>
          <p className="app__subtitle">
            Upload the exported CSV to review case responses and generate printable packets.
          </p>
        </div>

        <div className="app__actions">
          <button
            className="button"
            type="button"
            onClick={handlePrint}
            disabled={!hasData || loading}
          >
            Print cases
          </button>
          <button
            className="button button--ghost"
            type="button"
            onClick={handleClear}
            disabled={(!hasData && !fileName) || loading}
          >
            Clear data
          </button>
        </div>
      </header>

      {error && <div className="alert alert--error">{error}</div>}

      {!hasData && !error && (
        <div className="alert alert--info">
          Download the zoning comments as a CSV from ArcGIS, then upload it below to
          view and print the records.
        </div>
      )}

      <form className="filter-form" onSubmit={(event) => event.preventDefault()}>
        <div className="filter-form__group">
          <label htmlFor="csvFile">Upload CSV file</label>
          <input
            ref={fileInputRef}
            id="csvFile"
            name="csvFile"
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            disabled={loading}
          />
        </div>

        <div className="filter-form__group">
          <label htmlFor="selectedFile">Selected file</label>
          <input
            id="selectedFile"
            type="text"
            readOnly
            value={fileName}
            placeholder="No file selected"
          />
        </div>
      </form>

      <section className="results">
        <header className="results__header">
          <span>{resultsSummary}</span>
          {lastUpdated && (
            <span className="results__timestamp">
              Loaded {lastUpdated.toLocaleString()}
              {fileName ? ` from ${fileName}` : ''}
            </span>
          )}
        </header>

        <div className="results__content">
          {hasData ? (
            canGroupByCase ? (
              <>
                {metadataLoading && (
                  <div className="alert alert--info results__alert">
                    Loading case details from the GIS service...
                  </div>
                )}
                {metadataError && !metadataLoading && (
                  <div className="alert alert--warning results__alert">{metadataError}</div>
                )}
                <div className="case-list">
                  {groupedCases.map((group, index) => (
                    <CasePrintGroup
                      key={`${group.caseKey}-${index}`}
                      group={group}
                      fieldNames={fieldNames}
                      metadata={caseMetadata.get(group.caseKey) ?? null}
                    />
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="alert alert--warning results__alert">
                  The uploaded CSV does not include a recognizable case number column, so
                  the flat table view is shown instead.
                </div>
                <div className="results__table-wrapper">
                  <table className="results__table">
                    <thead>
                      <tr>
                        {columns.map((column) => (
                          <th key={column}>{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((record, rowIndex) => (
                        <tr key={`row-${rowIndex}`}>
                          {columns.map((column) => (
                            <td key={`${rowIndex}-${column}`}>{formatCellValue(record[column])}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )
          ) : (
            <div className="results__empty">Upload a CSV file to see results.</div>
          )}
        </div>
      </section>
    </div>
  )
}

function CasePrintGroup({ group, fieldNames, metadata }) {
  if (!group || group.records.length === 0) {
    return null
  }

  const firstRecord = group.records[0]
  const caseName =
    getRecordValue(firstRecord, fieldNames.caseName) ||
    metadata?.projectType ||
    metadata?.projectDescription ||
    ''
  const caseDescription =
    getRecordValue(firstRecord, fieldNames.caseDescription) || metadata?.projectDescription || ''
  const pcHearingDate =
    getRecordValue(firstRecord, fieldNames.pcHearingDate) || metadata?.pcHearingDate || ''
  const ccHearingDate =
    getRecordValue(firstRecord, fieldNames.ccHearingDate) || metadata?.ccHearingDate || ''
  const plannerName =
    getRecordValue(firstRecord, fieldNames.plannerName) || metadata?.plannerName || ''

  const headerItems = [
    {
      label: 'Case Number',
      value: group.caseValue || '—',
      emphasis: true,
    },
    { label: 'PC Hearing Date', value: pcHearingDate || '—' },
    { label: 'CC Hearing Date', value: ccHearingDate || '—' },
    { label: 'Planner Name', value: plannerName || '—' },
  ]

  const summaryLines = []
  if (caseDescription && caseDescription !== caseName) {
    summaryLines.push({ id: 'caseDescription', type: 'text', text: caseDescription })
  }


  return (
    <section className="case-card">
      <header className="case-card__top">
        {headerItems.map((item) => (
          <div
            key={item.label}
            className={`case-card__top-item${item.emphasis ? ' case-card__top-item--emphasis' : ''}`}
          >
            <span className="case-card__top-label">{item.label}</span>
            <span className="case-card__top-value">{item.value}</span>
            {item.secondaryValue && (
              <span className="case-card__top-subvalue">
                {item.secondaryLabel ? (
                  <>
                    <span className="case-card__top-subvalue-label">{item.secondaryLabel}:</span>
                    {item.secondaryValue}
                  </>
                ) : (
                  item.secondaryValue
                )}
              </span>
            )}
          </div>
        ))}
      </header>
      {summaryLines.length > 0 && (
        <div className="case-card__summary">
          {summaryLines.map((line) =>
            line.type === 'title' ? (
              <h3 key={line.id} className="case-card__summary-title">
                {line.text}
              </h3>
            ) : (
              <p key={line.id} className="case-card__summary-text">
                {line.text}
              </p>
            )
          )}
        </div>
      )}
      <div className="case-card__responses">
        {group.records.map((record, index) => {
          const respondentName = getRespondentName(record, fieldNames)
          const creationDate = getRecordValue(record, fieldNames.creationDate)
          const position = getRecordValue(record, fieldNames.position)
          const email = getRecordValue(record, fieldNames.email)
          const phone = getRecordValue(record, fieldNames.phone)
          const comment = getRecordValue(record, fieldNames.comment)
          const addressLines = buildAddressLines(record, fieldNames)

          return (
            <article key={`${group.caseKey}-response-${index}`} className="case-card__response">
              <div className="case-card__response-left">
                {respondentName && (
                  <span className="case-card__response-name">{respondentName}</span>
                )}
                {creationDate && (
                  <span className="case-card__response-date">{creationDate}</span>
                )}
              </div>
              <div className="case-card__response-card">
                {position && <div className="case-card__response-position">{position}</div>}
                {(email || phone) && (
                  <div className="case-card__response-contacts">
                    {email && (
                      <div className="case-card__response-contact">
                        <span className="case-card__detail-label">Email</span>
                        <span className="case-card__detail-value">{email}</span>
                      </div>
                    )}
                    {phone && (
                      <div className="case-card__response-contact">
                        <span className="case-card__detail-label">Phone</span>
                        <span className="case-card__detail-value">{phone}</span>
                      </div>
                    )}
                  </div>
                )}
                {addressLines.length > 0 && (
                  <address className="case-card__response-address">
                    {addressLines.map((line, lineIndex) => (
                      <span key={`${group.caseKey}-response-${index}-address-${lineIndex}`}>
                        {line}
                      </span>
                    ))}
                  </address>
                )}
                {comment && <p className="case-card__comment">{comment}</p>}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

function resolveFieldNames(headers) {
  if (!headers || headers.length === 0) {
    return {
      caseNumber: null,
      caseName: null,
      caseDescription: null,
      pcHearingDate: null,
      ccHearingDate: null,
      plannerName: null,
      creationDate: null,
      respondentName: null,
      respondentFirstName: null,
      respondentLastName: null,
      submittedAt: null,
      position: null,
      email: null,
      phone: null,
      address: null,
      address2: null,
      city: null,
      state: null,
      postalCode: null,
      country: null,
      comment: null,
    }
  }

  const entries = headers.map((header) => ({
    original: header,
    normalized: normalizeHeader(header),
  }))

  const findField = (synonyms = [], keywordSets = []) => {
    for (const synonym of synonyms) {
      const normalized = normalizeHeader(synonym)
      const match = entries.find((entry) => entry.normalized === normalized)
      if (match) {
        return match.original
      }
    }

    for (const keywords of keywordSets) {
      const normalizedKeywords = keywords.map((keyword) => normalizeHeader(keyword))
      const match = entries.find((entry) =>
        normalizedKeywords.every((keyword) => entry.normalized.includes(keyword))
      )
      if (match) {
        return match.original
      }
    }

    return null
  }

  return {
    caseNumber: findField(
      ['Case Number', 'CaseNumber', 'Case #', 'Case No', 'Case_No', 'CaseID', 'Case Id'],
      [['case', 'number'], ['case', 'id']]
    ),
    caseName: findField(['Case Name', 'Case Title', 'Case_Name', 'CaseTitle', 'Zoning Case']),
    caseDescription: findField(
      ['Case Description', 'Case Summary', 'Description', 'Case Overview', 'Summary'],
      [['case', 'description']]
    ),
    pcHearingDate: findField(
      ['PC Hearing Date', 'Plan Commission Hearing Date', 'Planning Commission Hearing Date'],
      [['pc', 'hearing', 'date'], ['plan', 'commission', 'date']]
    ),
    ccHearingDate: findField(
      ['CC Hearing Date', 'City Council Hearing Date'],
      [['cc', 'hearing', 'date'], ['city', 'council', 'date']]
    ),
    plannerName: findField(['Planner Name', 'Planner', 'Case Planner', 'Staff Planner']),
    creationDate: findField(
      ['CreationDate', 'Created Date', 'Creation Date', 'Case Created Date', 'Created On', 'Case Created On'],
      [['created', 'date'], ['creation', 'date']]
    ),
    respondentName: findField(['Respondent Name', 'Full Name', 'Name', 'Contact Name']),
    respondentFirstName: findField(['First Name', 'Respondent First Name', 'Given Name']),
    respondentLastName: findField(['Last Name', 'Respondent Last Name', 'Surname']),
    position: findField(
      ['Position', 'Stance', 'For or Against', 'For/Against', 'Support/Oppose'],
      [['for', 'against'], ['support', 'oppose']]
    ),
    email: findField(['Email', 'Email Address', 'E-mail', 'Primary Email']),
    phone: findField(['Phone', 'Phone Number', 'Primary Phone', 'Contact Phone']),
    address: findField(['Address', 'Street Address', 'Mailing Address', 'Address 1']),
    address2: findField(['Address 2', 'Street Address 2', 'Mailing Address 2', 'Apt/Suite']),
    city: findField(['City', 'Municipality', 'Town']),
    state: findField(['State', 'Province', 'Region']),
    postalCode: findField(['Zip', 'Zip Code', 'Postal Code', 'Post Code']),
    country: findField(['Country']),
    comment: findField(
      [
        'Comment',
        'Comments',
        'Response',
        'Public Comments',
        'Additional Comments',
        'Please Provide Comments',
      ],
      [['comment']]
    ),
  }
}

function normalizeHeader(value) {
  return (value ?? '').toString().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function groupRecordsByCase(records, caseField) {
  if (!caseField) {
    return []
  }

  const groups = []
  const lookup = new Map()

  records.forEach((record, index) => {
    const rawValue = record?.[caseField]
    const displayValue = formatCellValue(rawValue).trim()
    const caseValue = displayValue || 'Unknown case'
    const caseKeyBase = normalizeHeader(caseValue) || `case${index}`

    let group = lookup.get(caseKeyBase)

    if (!group) {
      group = { caseValue, caseKey: caseKeyBase, records: [] }
      lookup.set(caseKeyBase, group)
      groups.push(group)
    }

    group.records.push(record)
  })

  return groups
}

function getRecordValue(record, fieldName) {
  if (!record || !fieldName) {
    return ''
  }

  return formatCellValue(record[fieldName]).trim()
}

function getCaseCreatedAt(records, creationField) {
  if (!creationField || !records || records.length === 0) {
    return ''
  }

  let bestTimestamp = null
  let bestFormatted = ''
  let fallback = ''

  records.forEach((record) => {
    const rawValue = getRecordValue(record, creationField)

    if (!rawValue) {
      return
    }

    const parsed = Date.parse(rawValue)

    if (!Number.isNaN(parsed)) {
      if (bestTimestamp === null || parsed < bestTimestamp) {
        bestTimestamp = parsed
        try {
          bestFormatted = new Date(parsed).toLocaleString(undefined, {
            dateStyle: 'long',
            timeStyle: 'short',
          })
        } catch (error) {
          console.warn('Unable to format case creation date using locale options.', error)
          bestFormatted = new Date(parsed).toLocaleString()
        }
      }
    } else if (!fallback) {
      fallback = rawValue
    }
  })

  if (bestTimestamp !== null && bestFormatted) {
    return bestFormatted
  }

  return fallback
}

function getRespondentName(record, fieldNames) {
  const direct = getRecordValue(record, fieldNames?.respondentName)
  if (direct) {
    return direct
  }

  const parts = [
    getRecordValue(record, fieldNames?.respondentFirstName),
    getRecordValue(record, fieldNames?.respondentLastName),
  ].filter(Boolean)

  return parts.join(' ')
}

function buildAddressLines(record, fieldNames) {
  const lines = []

  const primary = getRecordValue(record, fieldNames?.address)
  const secondary = getRecordValue(record, fieldNames?.address2)
  const cityStatePostal = buildCityStatePostalLine(record, fieldNames)
  const country = getRecordValue(record, fieldNames?.country)

  if (primary) {
    lines.push(primary)
  }
  if (secondary) {
    lines.push(secondary)
  }
  if (cityStatePostal) {
    lines.push(cityStatePostal)
  }
  if (country) {
    lines.push(country)
  }

  return lines
}

function buildCityStatePostalLine(record, fieldNames) {
  const city = getRecordValue(record, fieldNames?.city)
  const state = getRecordValue(record, fieldNames?.state)
  const postal = getRecordValue(record, fieldNames?.postalCode)

  if (!city && !state && !postal) {
    return ''
  }

  const cityPart = city || ''
  const statePostal = [state, postal].filter(Boolean).join(' ')

  return [cityPart, statePostal].filter(Boolean).join(', ')
}

function formatCellValue(value) {
  if (value === null || value === undefined) {
    return ''
  }

  return String(value)
}

function parseCsv(text) {
  const rows = []
  let currentField = ''
  let currentRow = []
  let insideQuotes = false

  const pushField = () => {
    currentRow.push(currentField)
    currentField = ''
  }

  const pushRow = () => {
    pushField()
    rows.push(currentRow)
    currentRow = []
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]

    if (insideQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          currentField += '"'
          index += 1
        } else {
          insideQuotes = false
        }
      } else {
        currentField += char
      }
      continue
    }

    if (char === '"') {
      insideQuotes = true
      continue
    }

    if (char === ',') {
      pushField()
      continue
    }

    if (char === '\r') {
      if (text[index + 1] === '\n') {
        pushRow()
        index += 1
      } else {
        pushRow()
      }
      continue
    }

    if (char === '\n') {
      pushRow()
      continue
    }

    currentField += char
  }

  if (insideQuotes) {
    throw new Error('CSV ended before a closing quote was found.')
  }

  if (currentField !== '' || currentRow.length > 0) {
    pushField()
    rows.push(currentRow)
  }

  if (rows.length === 0) {
    return { headers: [], rows: [] }
  }

  const headerRow = rows[0]
  const headers = headerRow.map((header, index) => {
    const trimmed = header?.trim()
    return trimmed ? trimmed : `Column ${index + 1}`
  })

  const dataRows = rows.slice(1)

  return { headers, rows: dataRows }
}

export default App
