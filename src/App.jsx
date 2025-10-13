import { useCallback, useEffect, useMemo, useState } from 'react'
import { querySurveyRecords } from './services/surveyService'
import './App.css'
import esriConfig from '@arcgis/core/config'

const displayFields =
  import.meta.env.VITE_DISPLAY_FIELDS?.split(',')
    .map((field) => field.trim())
    .filter(Boolean) ?? []

const layerUrl = import.meta.env.VITE_SURVEY_LAYER_URL ?? ''
const caseField = import.meta.env.VITE_CASE_NUMBER_FIELD ?? ''
const dateField = import.meta.env.VITE_DATE_FIELD ?? 'CreationDate'
const envOrderBy = import.meta.env.VITE_ORDER_BY
const portalUrl = (import.meta.env.VITE_ARCGIS_PORTAL_URL ?? 'https://www.arcgis.com').trim()
const clientId = import.meta.env.VITE_ARCGIS_CLIENT_ID ?? ''
esriConfig.apiKey = import.meta.env.ESRI_API_KEY


const layerConfig = {
  layerUrl,
  caseField,
  dateField,
  displayFields,
  maxRecords: Number.parseInt(import.meta.env.VITE_MAX_RECORDS ?? '1000', 10) || 1000,
  orderBy: envOrderBy ?? (dateField ? `${dateField} DESC` : ''),
  portalUrl,
  clientId,
}

const initialFilters = {
  caseNumber: '',
  startDate: '',
  endDate: '',
}

function App() {
  const [filters, setFilters] = useState(() => ({ ...initialFilters }))
  const [records, setRecords] = useState([])
  const [fields, setFields] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)
  const [authStatus, setAuthStatus] = useState(
    layerConfig.clientId ? 'checking' : 'disabled'
  )

  const canQuery = Boolean(layerConfig.layerUrl)
  const caseFilterEnabled = Boolean(layerConfig.caseField)
  const dateFilterEnabled = Boolean(layerConfig.dateField)
  const authEnabled = authStatus !== 'disabled'

  const columns = useMemo(() => {
    const fieldMap = new Map(fields.map((field) => [field.name, field]))

    const toColumn = (name) => ({
      name,
      alias: fieldMap.get(name)?.alias ?? name,
    })

    if (layerConfig.displayFields.length > 0) {
      return layerConfig.displayFields.map(toColumn)
    }

    if (fields.length > 0) {
      return fields.map((field) => ({
        name: field.name,
        alias: field.alias ?? field.name,
      }))
    }

    if (records.length > 0) {
      return Object.keys(records[0]).map(toColumn)
    }

    return []
  }, [fields, records])

  const fieldTypeLookup = useMemo(() => {
    return fields.reduce((acc, field) => {
      acc[field.name] = field.type
      return acc
    }, {})
  }, [fields])

  useEffect(() => {
    let cancelled = false

    if (!layerConfig.clientId) {
      setAuthStatus('disabled')
      return
    }

    return () => {
      cancelled = true
    }
  }, [layerConfig.clientId, layerConfig.portalUrl])

  const fetchRecords = useCallback(
    async (filterOptions) => {
      if (!canQuery) {
        return
      }

      if (authEnabled && authStatus !== 'authenticated') {
        setError('Sign in to ArcGIS Online to view survey data.')
        return
      }

      setLoading(true)
      setError('')

      try {
        const { features, fields: fieldMetadata } = await querySurveyRecords({
          layerUrl: layerConfig.layerUrl,
          caseField: layerConfig.caseField,
          caseNumber: filterOptions.caseNumber,
          dateField: layerConfig.dateField,
          startDate: filterOptions.startDate,
          endDate: filterOptions.endDate,
          outFields:
            layerConfig.displayFields.length > 0 ? layerConfig.displayFields : ['*'],
          orderByFields: layerConfig.orderBy ? [layerConfig.orderBy] : undefined,
          maxRecords: layerConfig.maxRecords,
        })

        setRecords(features)
        setFields(fieldMetadata)
        setLastUpdated(new Date())
      } catch (err) {
        console.error(err)
        const message =
          err?.details?.httpStatus === 499
            ? 'ArcGIS authentication required to access this survey layer.'
            : err instanceof Error
              ? err.message
              : 'Something went wrong while loading survey data.'
        setError(message)
      } finally {
        setLoading(false)
      }
    },
    [authEnabled, authStatus, canQuery]
  )

  useEffect(() => {
    if (!canQuery) {
      return
    }

    if (authEnabled && authStatus !== 'authenticated') {
      return
    }

    fetchRecords({ ...initialFilters })
  }, [authEnabled, authStatus, canQuery, fetchRecords])

  const handleChange = (event) => {
    const { name, value } = event.target
    setFilters((prev) => ({
      ...prev,
      [name]: value,
    }))
  }

  const validateDates = () => {
    if (filters.startDate && filters.endDate) {
      const start = new Date(filters.startDate)
      const end = new Date(filters.endDate)

      if (start > end) {
        setError('Start date must be before the end date.')
        return false
      }
    }
    return true
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (!validateDates()) {
      return
    }

    await fetchRecords(filters)
  }

  const handleReset = async () => {
    setFilters({ ...initialFilters })
    setError('')
    await fetchRecords({ ...initialFilters })
  }

  const handlePrint = () => {
    window.print()
  }

  const handleSignIn = async () => {
    setError('')

    try {
      setAuthStatus('authenticating')
      await signInToArcGIS(layerConfig.portalUrl)
      setAuthStatus('authenticated')
      await fetchRecords(filters)
    } catch (err) {
      console.error(err)
      setAuthStatus('unauthenticated')
      if (err?.message?.includes('User closed the popup')) {
        setError('Sign-in was cancelled. Try again to view protected survey data.')
      } else {
        setError('ArcGIS sign-in failed.')
      }
    }
  }

  const handleSignOut = async () => {
    signOutOfArcGIS()
    setAuthStatus('unauthenticated')
    setRecords([])
    setFields([])
    setLastUpdated(null)
  }

  const showSignInButton =
    authEnabled &&
    (authStatus === 'unauthenticated' || authStatus === 'error' || authStatus === 'checking')

  return (
    <div className="app">
      <header className="app__header">
        <div>
          <h1>Survey123 Case Lookup</h1>
          <p className="app__subtitle">
            Query survey responses from ArcGIS Online with optional filters and print-ready
            results.
          </p>
        </div>
        <div className="app__actions">
          {authEnabled && authStatus === 'authenticated' && (
            <button type="button" className="button button--ghost" onClick={handleSignOut}>
              Sign out
            </button>
          )}
          {showSignInButton && (
            <button
              type="button"
              className="button button--secondary"
              onClick={handleSignIn}
              disabled={authStatus === 'authenticating' || authStatus === 'checking'}
            >
              {authStatus === 'authenticating' ? 'Signing in…' : 'Sign in'}
            </button>
          )}
          <button type="button" className="button button--secondary" onClick={handlePrint}>
            Print
          </button>
        </div>
      </header>

      {!canQuery && (
        <div className="alert alert--warning">
          Configure the ArcGIS layer URL in <code>.env</code> before querying data.
        </div>
      )}

      {authEnabled && authStatus === 'checking' && (
        <div className="alert alert--info">Checking ArcGIS sign-in status…</div>
      )}

      {authEnabled && authStatus === 'unauthenticated' && (
        <div className="alert alert--info">
          This Survey123 layer is protected. Sign in to ArcGIS Online to load responses.
        </div>
      )}

      {error && <div className="alert alert--error">{error}</div>}

      <form className="filter-form" onSubmit={handleSubmit}>
        <div className="filter-form__group">
          <label htmlFor="caseNumber">Case number</label>
          <input
            id="caseNumber"
            name="caseNumber"
            type="text"
            placeholder={
              caseFilterEnabled
                ? 'e.g. 23-000123'
                : 'Set VITE_CASE_NUMBER_FIELD to enable case search'
            }
            value={filters.caseNumber}
            onChange={handleChange}
            disabled={!caseFilterEnabled}
          />
        </div>

        <div className="filter-form__group">
          <label htmlFor="startDate">Start date</label>
          <input
            id="startDate"
            name="startDate"
            type="date"
            value={filters.startDate}
            onChange={handleChange}
            disabled={!dateFilterEnabled}
          />
        </div>

        <div className="filter-form__group">
          <label htmlFor="endDate">End date</label>
          <input
            id="endDate"
            name="endDate"
            type="date"
            value={filters.endDate}
            onChange={handleChange}
            disabled={!dateFilterEnabled}
          />
        </div>

        <div className="filter-form__actions">
          <button
            className="button"
            type="submit"
            disabled={
              loading || !canQuery || (authEnabled && authStatus !== 'authenticated')
            }
          >
            {loading ? 'Loading…' : 'Apply filters'}
          </button>
          <button
            className="button button--ghost"
            type="button"
            onClick={handleReset}
            disabled={loading || (authEnabled && authStatus !== 'authenticated')}
          >
            Reset
          </button>
        </div>
      </form>

      <section className="results">
        <header className="results__header">
          <span>
            {loading
              ? 'Fetching records…'
              : `Showing ${records.length} result${records.length === 1 ? '' : 's'}`}
          </span>
          {lastUpdated && (
            <span className="results__timestamp">
              Last updated {lastUpdated.toLocaleString()}
            </span>
          )}
        </header>

        <div className="results__table-wrapper">
          {records.length > 0 ? (
            <table className="results__table">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column.name}>{column.alias}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((record, idx) => (
                  <tr key={`row-${idx}`}>
                    {columns.map((column) => (
                      <td key={`${idx}-${column.name}`}>
                        {formatCellValue(record[column.name], fieldTypeLookup[column.name])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="results__empty">No records found for the current filters.</div>
          )}
        </div>
      </section>
    </div>
  )
}

function formatCellValue(value, fieldType) {
  if (value === null || value === undefined) {
    return '—'
  }

  if (fieldType === 'esriFieldTypeDate') {
    const epoch = typeof value === 'number' ? value : Number(value)
    if (!Number.isNaN(epoch)) {
      return new Date(epoch).toLocaleString()
    }
  }

  if (typeof value === 'number') {
    return Number.isInteger(value) ? value.toString() : value.toLocaleString()
  }

  if (value instanceof Date) {
    return value.toLocaleString()
  }

  return String(value)
}

export default App
