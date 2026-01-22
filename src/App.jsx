import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer'
import './App.css'
import { fetchCaseMetadataForEntries } from './services/caseMetadataService'

const EMPTY_FIELD_PLACEHOLDER = '—'

function App() {
  const [headers, setHeaders] = useState([])
  const [records, setRecords] = useState([])
  const [fileName, setFileName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [caseMetadata, setCaseMetadata] = useState(() => new Map())
  const [userMetadataOverrides, setUserMetadataOverrides] = useState(() => new Map())
  const [metadataLoading, setMetadataLoading] = useState(false)
  const [metadataError, setMetadataError] = useState('')
  const [generatingPdf, setGeneratingPdf] = useState(false)
  const fileInputRef = useRef(null)

  const columns = useMemo(() => headers, [headers])
  const hasData = records.length > 0
  const fieldNames = useMemo(() => resolveFieldNames(headers), [headers])
  const groupedCases = useMemo(
    () => groupRecordsByCase(records, fieldNames.caseNumber),
    [records, fieldNames.caseNumber]
  )
  const canGroupByCase = Boolean(fieldNames.caseNumber)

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
      } catch (err) {
        console.error(err)
        setError(err instanceof Error ? err.message : 'Failed to read the CSV file.')
        setHeaders([])
        setRecords([])
        setFileName('')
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
    setCaseMetadata(new Map())
    setUserMetadataOverrides(new Map())
    setMetadataError('')
    setMetadataLoading(false)
    setGeneratingPdf(false)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }, [])

  const handlePrint = useCallback(async () => {
    if (!hasData || generatingPdf) {
      return
    }

    setGeneratingPdf(true)
    try {
      const generatedAt = new Date()

      let docDefinition

      if (canGroupByCase) {
        const caseEntries = groupedCases
          .map((group) =>
            buildCaseDetails(
              group,
              fieldNames,
              caseMetadata.get(group.caseKey) ?? null,
              userMetadataOverrides.get(group.caseKey) ?? null
            )
          )
          .filter(Boolean)

        docDefinition = (
          <CasePdfDocument
            cases={caseEntries}
            sourceFileName={fileName}
            generatedAt={generatedAt}
          />
        )
      } else {
        docDefinition = (
          <FlatTablePdfDocument
            columns={columns}
            records={records}
            sourceFileName={fileName}
            generatedAt={generatedAt}
          />
        )
      }

      const blob = await pdf(docDefinition).toBlob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = buildPdfFileName(fileName)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Failed to generate PDF document.', err)
      setError('Unable to generate PDF. Please try again.')
    } finally {
      setGeneratingPdf(false)
    }
  }, [
    canGroupByCase,
    caseMetadata,
    columns,
    fieldNames,
    fileName,
    generatingPdf,
    groupedCases,
    hasData,
    records,
    userMetadataOverrides,
  ])

  const handleUpdateMetadata = useCallback((caseKey, field, value) => {
    setUserMetadataOverrides((prev) => {
      const next = new Map(prev)
      const current = next.get(caseKey) || {}
      next.set(caseKey, { ...current, [field]: value })
      return next
    })
  }, [])

  return (
    <div className="app">
      <header className="app__header">
        <div>
          <h1>Zoning Response Case Comments</h1>
          <p className="app__subtitle hide_in_print" >
            Upload the exported CSV to review case responses and generate printable packets.
          </p>
        </div>

        <div className="app__actions">
          <button
            className="button"
            type="button"
            onClick={handlePrint}
            disabled={!hasData || loading || metadataLoading || generatingPdf}
          >
            {generatingPdf ? 'Generating PDF...' : 'Download cases PDF'}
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
                      overrides={userMetadataOverrides.get(group.caseKey) ?? null}
                      onUpdateMetadata={handleUpdateMetadata}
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

function buildCaseDetails(group, fieldNames, metadata, overrides) {
  if (!group || !group.records || group.records.length === 0) {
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
    overrides?.pcHearingDate ||
    getRecordValue(firstRecord, fieldNames.pcHearingDate) ||
    metadata?.pcHearingDate ||
    ''
  const ccHearingDate =
    overrides?.ccHearingDate ||
    getRecordValue(firstRecord, fieldNames.ccHearingDate) ||
    metadata?.ccHearingDate ||
    ''
  const plannerName =
    overrides?.plannerName ||
    getRecordValue(firstRecord, fieldNames.plannerName) ||
    metadata?.plannerName ||
    ''

  const headerItems = [
    {
      label: 'Case Number',
      value: group.caseValue || EMPTY_FIELD_PLACEHOLDER,
      emphasis: true,
    },
    {
      label: 'PC Hearing Date',
      value: pcHearingDate || EMPTY_FIELD_PLACEHOLDER,
      isEditable: !!overrides?.pcHearingDate || !(getRecordValue(firstRecord, fieldNames.pcHearingDate) || metadata?.pcHearingDate),
      field: 'pcHearingDate',
      type: 'date',
    },
    {
      label: 'CC Hearing Date',
      value: ccHearingDate || EMPTY_FIELD_PLACEHOLDER,
      isEditable: !!overrides?.ccHearingDate || !(getRecordValue(firstRecord, fieldNames.ccHearingDate) || metadata?.ccHearingDate),
      field: 'ccHearingDate',
      type: 'date',
    },
    {
      label: 'Planner Name',
      value: plannerName || EMPTY_FIELD_PLACEHOLDER,
      isEditable: !!overrides?.plannerName || !(getRecordValue(firstRecord, fieldNames.plannerName) || metadata?.plannerName),
      field: 'plannerName',
      type: 'text',
    },
  ]

  const summaryLines = []
  if (caseDescription && caseDescription !== caseName) {
    summaryLines.push({ id: 'caseDescription', type: 'text', text: caseDescription })
  }

  const responses = group.records.map((record, index) => ({
    id: `${group.caseKey}-response-${index}`,
    respondentName: getRespondentName(record, fieldNames),
    creationDate: getRecordValue(record, fieldNames.creationDate),
    position: getRecordValue(record, fieldNames.position),
    email: getRecordValue(record, fieldNames.email),
    phone: getRecordValue(record, fieldNames.phone),
    comment: getRecordValue(record, fieldNames.comment),
    addressLines: buildAddressLines(record, fieldNames),
  }))

  return {
    caseKey: group.caseKey,
    caseValue: group.caseValue,
    headerItems,
    summaryLines,
    responses,
  }
}

function CasePrintGroup({ group, fieldNames, metadata, overrides, onUpdateMetadata }) {
  const caseDetails = buildCaseDetails(group, fieldNames, metadata, overrides)

  if (!caseDetails) {
    return null
  }

  const { headerItems, summaryLines, responses } = caseDetails
  const [editingField, setEditingField] = useState(null)

  const handleEditClick = (field) => {
    setEditingField(field)
  }

  const handleInputChange = (field, value) => {
    onUpdateMetadata(group.caseKey, field, value)
    setEditingField(null)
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
            <div className="case-card__top-value-container">
              {editingField === item.field ? (
                <input
                  autoFocus
                  type={item.type || 'text'}
                  ref={(el) => {
                    if (el && item.type === 'date') {
                      // Some browsers need focus to open picker or just to be ready
                    }
                  }}
                  className="case-card__edit-input"
                  defaultValue={item.value === EMPTY_FIELD_PLACEHOLDER ? '' : item.value}
                  onBlur={(e) => handleInputChange(item.field, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleInputChange(item.field, e.target.value)
                    } else if (e.key === 'Escape') {
                      setEditingField(null)
                    }
                  }}
                />
              ) : (
                <>
                  <span className="case-card__top-value">{item.value}</span>
                  {item.isEditable && (
                    <button
                      type="button"
                      className="case-card__edit-button hide_in_print"
                      onClick={() => handleEditClick(item.field)}
                      title="Edit field"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="14"
                        height="14"
                        stroke="currentColor"
                        strokeWidth="2"
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path>
                      </svg>
                    </button>
                  )}
                </>
              )}
            </div>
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
        {responses.map((response) => (
          <article key={response.id} className="case-card__response">
            <div className="case-card__response-left">
              {response.respondentName && (
                <span className="case-card__response-name">{response.respondentName}</span>
              )}
              {response.creationDate && (
                <span className="case-card__response-date">{response.creationDate}</span>
              )}
            </div>
            <div className="case-card__response-card">
              {response.position && (
                <div className="case-card__response-position">{response.position}</div>
              )}
              {(response.email || response.phone) && (
                <div className="case-card__response-contacts">
                  {response.email && (
                    <div className="case-card__response-contact">
                      <span className="case-card__detail-label">Email</span>
                      <span className="case-card__detail-value">{response.email}</span>
                    </div>
                  )}
                  {response.phone && (
                    <div className="case-card__response-contact">
                      <span className="case-card__detail-label">Phone</span>
                      <span className="case-card__detail-value">{response.phone}</span>
                    </div>
                  )}
                </div>
              )}
              {response.addressLines.length > 0 && (
                <address className="case-card__response-address">
                  {response.addressLines.map((line, lineIndex) => (
                    <span key={`${response.id}-address-${lineIndex}`}>{line}</span>
                  ))}
                </address>
              )}
              {response.comment && <p className="case-card__comment">{response.comment}</p>}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

function CasePdfDocument({ cases, sourceFileName, generatedAt }) {
  return (
    <Document>
      <Page size="LETTER" style={pdfStyles.page}>
        <PdfDocumentHeader sourceFileName={sourceFileName} generatedAt={generatedAt} />
        {cases.length === 0 ? (
          <Text style={pdfStyles.noResponses}>No case data available.</Text>
        ) : (
          cases.map((caseData) => <CasePdfSection key={caseData.caseKey} caseData={caseData} />)
        )}
      </Page>
    </Document>
  )
}

function FlatTablePdfDocument({ columns, records, sourceFileName, generatedAt }) {
  return (
    <Document>
      <Page size="LETTER" style={pdfStyles.page}>
        <PdfDocumentHeader sourceFileName={sourceFileName} generatedAt={generatedAt} />
        {columns.length === 0 ? (
          <Text style={pdfStyles.noResponses}>No column data available.</Text>
        ) : (
          <View style={pdfStyles.table}>
            <View style={[pdfStyles.tableRow, pdfStyles.tableHeaderRow]}>
              {columns.map((column) => (
                <Text key={column} style={[pdfStyles.tableCell, pdfStyles.tableHeaderCell]}>
                  {column}
                </Text>
              ))}
            </View>
            {records.length === 0 ? (
              <Text style={pdfStyles.noResponses}>No records available.</Text>
            ) : (
              records.map((record, rowIndex) => (
                <View key={`row-${rowIndex}`} style={pdfStyles.tableRow}>
                  {columns.map((column) => (
                    <Text key={`${rowIndex}-${column}`} style={pdfStyles.tableCell}>
                      {formatCellValue(record[column])}
                    </Text>
                  ))}
                </View>
              ))
            )}
          </View>
        )}
      </Page>
    </Document>
  )
}

function CasePdfSection({ caseData }) {
  const { caseTitle, headerItems, summaryLines, responses } = caseData
  const hasSummaryContent = Boolean(caseTitle) || summaryLines.length > 0
  const hasResponses = responses.length > 0

  return (
    <View style={pdfStyles.caseSection}>
      <View style={pdfStyles.caseHeader}>
        <View style={pdfStyles.caseMetaRow}>
          {headerItems.map((item, index) => (
            <View
              key={item.label}
              style={[
                pdfStyles.caseMetaItem,
                index < headerItems.length - 1 && pdfStyles.caseMetaItemDivider,
              ]}
            >
              <Text style={pdfStyles.caseMetaLabel}>{item.label}</Text>
              <Text
                style={[
                  pdfStyles.caseMetaValue,
                  item.emphasis && pdfStyles.caseMetaValueEmphasis,
                ]}
              >
                {item.value || EMPTY_FIELD_PLACEHOLDER}
              </Text>
              {item.secondaryValue ? (
                <Text style={pdfStyles.caseMetaSubvalue}>
                  {item.secondaryLabel
                    ? `${item.secondaryLabel}: ${item.secondaryValue}`
                    : item.secondaryValue}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      </View>

      {hasSummaryContent && (
        <View
          style={[
            pdfStyles.summaryContainer,
            hasResponses && pdfStyles.summaryContainerWithDivider,
          ]}
        >
          {caseTitle ? (
            <Text
              style={[
                pdfStyles.summaryTitle,
                summaryLines.length === 0 && pdfStyles.summaryItemLast,
              ]}
            >
              {caseTitle}
            </Text>
          ) : null}
          {summaryLines.map((line, index) => {
            const isLast = index === summaryLines.length - 1
            const baseStyle =
              line.type === 'title' ? pdfStyles.summaryTitle : pdfStyles.summaryText
            return (
              <Text
                key={line.id}
                style={[baseStyle, isLast && pdfStyles.summaryItemLast]}
              >
                {line.text}
              </Text>
            )
          })}
        </View>
      )}

      <View style={pdfStyles.responsesContainer}>
        {hasResponses ? (
          responses.map((response, index) => (
            <View
              key={response.id}
              style={[
                pdfStyles.responseRow,
                index === 0 && pdfStyles.responseRowFirst,
              ]}
            >
              <View style={pdfStyles.responseLeft}>
                {response.respondentName ? (
                  <Text style={pdfStyles.responseName}>{response.respondentName}</Text>
                ) : null}
                {response.creationDate ? (
                  <Text style={pdfStyles.responseDate}>{response.creationDate}</Text>
                ) : null}
              </View>
              <View style={pdfStyles.responseCard}>
                {response.position ? (
                  <Text style={pdfStyles.responsePosition}>{response.position}</Text>
                ) : null}
                {(response.email || response.phone) && (
                  <View style={pdfStyles.responseContacts}>
                    {response.email ? (
                      <View style={pdfStyles.responseContact}>
                        <Text style={pdfStyles.contactLabel}>Email</Text>
                        <Text style={pdfStyles.contactValue}>{response.email}</Text>
                      </View>
                    ) : null}
                    {response.phone ? (
                      <View style={pdfStyles.responseContact}>
                        <Text style={pdfStyles.contactLabel}>Phone</Text>
                        <Text style={pdfStyles.contactValue}>{response.phone}</Text>
                      </View>
                    ) : null}
                  </View>
                )}
                {response.addressLines.length > 0 ? (
                  <View style={pdfStyles.addressBlock}>
                    {response.addressLines.map((line, lineIndex) => (
                      <Text
                        key={`${response.id}-address-${lineIndex}`}
                        style={pdfStyles.addressLine}
                      >
                        {line}
                      </Text>
                    ))}
                  </View>
                ) : null}
                {response.comment ? (
                  <Text style={pdfStyles.comment}>{response.comment}</Text>
                ) : null}
              </View>
            </View>
          ))
        ) : (
          <Text style={pdfStyles.noResponses}>No survey responses found for this case.</Text>
        )}
      </View>
    </View>
  )
}

function PdfDocumentHeader({ sourceFileName, generatedAt }) {
  return (
    <View style={pdfStyles.header}>
      <Text style={pdfStyles.title}>Zoning Response Case Comments</Text>
    </View>
  )
}

const pdfStyles = StyleSheet.create({
  page: {
    padding: 36,
    fontFamily: 'Helvetica',
    fontSize: 11,
    lineHeight: 1.4,
    color: '#1f2933',
  },
  header: {
    marginBottom: 24,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  subtitle: {
    fontSize: 10,
    color: '#52606d',
    marginTop: 4,
  },
  caseSection: {
    marginBottom: 24,
    border: '1 solid #e3dec1',
    borderRadius: 8,
    backgroundColor: '#fffbea',
    overflow: 'hidden',
  },
  caseHeader: {
    backgroundColor: '#fff3c4',
    borderBottom: '1 solid #e3dec1',
  },
  caseMetaRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
  },
  caseMetaItem: {
    flexGrow: 1,
    flexBasis: 0,
    paddingHorizontal: 14,
    paddingVertical: 18,
    flexDirection: 'column',
  },
  caseMetaItemDivider: {
    borderRight: '1 solid #e3dec1',
  },
  caseMetaLabel: {
    fontSize: 8,
    color: '#52606d',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  caseMetaValue: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#0f172a',
    marginBottom: 2,
  },
  caseMetaValueEmphasis: {
    fontSize: 16,
    letterSpacing: 0.5,
    fontWeight: '700',
  },
  caseMetaSubvalue: {
    fontSize: 10,
    color: '#475569',
    marginTop: 4,
  },
  summaryContainer: {
    paddingHorizontal: 18,
    paddingVertical: 16,
    backgroundColor: '#fffdf5',
  },
  summaryContainerWithDivider: {
    borderBottom: '1 solid #e3dec1',
  },
  summaryTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0f172a',
    marginBottom: 8,
  },
  summaryText: {
    fontSize: 11,
    lineHeight: 1.5,
    color: '#243b53',
    marginBottom: 8,
  },
  summaryItemLast: {
    marginBottom: 0,
  },
  responsesContainer: {
    backgroundColor: '#fffef8',
    paddingBottom: 16,
  },
  responseRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderTop: '1 solid #e3dec1',
    backgroundColor: '#fffef8',
  },
  responseRowFirst: {
    borderTop: 'none',
  },
  responseLeft: {
    width: 140,
    paddingRight: 16,
    justifyContent: 'flex-start',
    flexDirection: 'column',
  },
  responseName: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0f172a',
    marginBottom: 4,
  },
  responseDate: {
    fontSize: 9,
    color: '#64748b',
  },
  responseCard: {
    flex: 1,
    border: '1 solid #d8dee4',
    borderRadius: 10,
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  responsePosition: {
    fontSize: 11,
    fontWeight: '600',
    color: '#020202',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 6,
  },
  responseContacts: {
    marginTop: 6,
    flexDirection: 'column',
  },
  responseContact: {
    marginBottom: 6,
    flexDirection: 'column',
  },
  contactLabel: {
    fontSize: 8,
    textTransform: 'uppercase',
    letterSpacing: 1,
    color: '#52606d',
    marginBottom: 2,
  },
  contactValue: {
    fontSize: 11,
    color: '#243b53',
  },
  addressBlock: {
    marginTop: 6,
    flexDirection: 'column',
  },
  addressLine: {
    fontSize: 10,
    color: '#1f2933',
    marginBottom: 2,
  },
  noResponses: {
    padding: 18,
    fontSize: 11,
    fontStyle: 'italic',
    color: '#52606d',
  },
  comment: {
    marginTop: 8,
    fontSize: 11,
    lineHeight: 1.5,
    color: '#1f2933',
  },
  table: {
    marginTop: 12,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottom: '1 solid #e0e0e0',
    paddingVertical: 6,
  },
  tableHeaderRow: {
    backgroundColor: '#f2f2f2',
  },
  tableCell: {
    flexGrow: 1,
    fontSize: 10,
    paddingRight: 8,
  },
  tableHeaderCell: {
    fontWeight: 'bold',
  },
})

function buildPdfFileName(sourceFileName) {
  if (!sourceFileName) {
    return 'zoning-comments.pdf'
  }

  const baseName = sourceFileName.replace(/\.[^/.]+$/, '')
  const sanitized = baseName
    .replace(/[^a-zA-Z0-9-_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')

  const finalName = sanitized || 'zoning-comments'
  return `${finalName}-comments.pdf`
}

function formatGeneratedAt(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return ''
  }

  try {
    return date.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })
  } catch (_error) {
    return date.toLocaleString()
  }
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
    address: findField(['Address', 'Street Address', 'Mailing Address', 'Address 1', 'field_23']),
    address2: findField(['Address 2', 'Street Address 2', 'Mailing Address 2', 'Apt/Suite']),
    city: findField(['City', 'Municipality', 'Town']),
    state: findField(['State', 'Province', 'Region']),
    postalCode: findField(['Zip', 'Zip Code', 'Postal Code', 'Post Code']),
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

  if (primary) {
    lines.push(primary)
  }
  if (secondary) {
    lines.push(secondary)
  }
  if (cityStatePostal) {
    lines.push(cityStatePostal)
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
