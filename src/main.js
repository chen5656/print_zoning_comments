import { buildCaseDetails, groupRecordsByCase, parseCsv, resolveFieldNames } from './data.js'
import { fetchCaseMetadataForEntries } from './services/caseMetadataService.js'
import { downloadCasesPdf, downloadTablePdf } from './pdf.js'
import { renderCaseList, renderFlatTable } from './view.js'

const state = {
  headers: [],
  records: [],
  fileName: '',
  fields: {},
  groups: [],
  metadata: new Map(),
  overrides: new Map(),
  loading: false,
  metadataLoading: false,
  generatingPdf: false,
  metadataRequest: null,
}

document.querySelector('#root').innerHTML = `
  <main class="app">
    <header class="app__header">
      <div>
        <h1>Zoning Response Case Comments</h1>
        <p class="app__subtitle hide_in_print">
          Upload the exported CSV to review case responses and generate printable packets.
        </p>
      </div>
      <div class="app__actions">
        <button class="button" id="downloadPdf" type="button">Download cases PDF</button>
        <button class="button button--ghost" id="clearData" type="button">Clear data</button>
      </div>
    </header>

    <div id="message"></div>

    <form class="filter-form" id="uploadForm">
      <div class="filter-form__group">
        <label for="csvFile">Upload CSV file</label>
        <input id="csvFile" name="csvFile" type="file" accept=".csv,text/csv" />
      </div>
      <div class="filter-form__group">
        <label for="selectedFile">Selected file</label>
        <input id="selectedFile" type="text" readonly placeholder="No file selected" />
      </div>
    </form>

    <section class="results">
      <div class="results__content" id="results"></div>
    </section>
  </main>`

const elements = {
  fileInput: document.querySelector('#csvFile'),
  selectedFile: document.querySelector('#selectedFile'),
  downloadButton: document.querySelector('#downloadPdf'),
  clearButton: document.querySelector('#clearData'),
  message: document.querySelector('#message'),
  results: document.querySelector('#results'),
}

document.querySelector('#uploadForm').addEventListener('submit', (event) => event.preventDefault())
elements.fileInput.addEventListener('change', handleFileSelection)
elements.clearButton.addEventListener('click', clearData)
elements.downloadButton.addEventListener('click', downloadPdf)

render()

async function handleFileSelection(event) {
  const file = event.target.files[0]
  if (!file) return

  if (!file.name.toLowerCase().endsWith('.csv')) {
    showMessage('Please upload a .csv file exported from the survey.', 'error')
    elements.fileInput.value = ''
    return
  }

  state.loading = true
  render()
  try {
    const text = (await file.text()).replace(/^\uFEFF/, '')
    const { headers, records } = parseCsv(text)
    if (!headers.length) throw new Error('The CSV file does not have a header row.')
    if (!records.length) throw new Error('No data rows found in the uploaded CSV.')

    state.headers = headers
    state.records = records
    state.fileName = file.name
    state.fields = resolveFieldNames(headers)
    state.groups = groupRecordsByCase(records, state.fields.caseNumber)
    state.metadata = new Map()
    state.overrides = new Map()
    state.loading = false
    render()
    await loadCaseMetadata()
  } catch (error) {
    console.error(error)
    clearData()
    showMessage(error.message || 'Failed to read the CSV file.', 'error')
  } finally {
    state.loading = false
    elements.fileInput.value = ''
    renderControls()
  }
}

async function loadCaseMetadata() {
  state.metadataRequest?.abort()
  if (!state.groups.length) return

  const request = new AbortController()
  state.metadataRequest = request
  state.metadataLoading = true
  render()

  try {
    const entries = state.groups
      .filter((group) => group.caseValue !== 'Unknown case')
      .map((group) => ({ caseKey: group.caseKey, caseNumber: group.caseValue }))
    const { metadata } = await fetchCaseMetadataForEntries(entries, { signal: request.signal })
    if (state.metadataRequest === request) state.metadata = metadata
  } catch (error) {
    if (error.name !== 'AbortError') {
      console.error(error)
      showMessage('Unable to load case details from the GIS service.', 'warning')
    }
  } finally {
    if (state.metadataRequest === request) {
      state.metadataLoading = false
      state.metadataRequest = null
      render()
    }
  }
}

function updateMetadata(caseKey, field, value) {
  if (value !== null) {
    const current = state.overrides.get(caseKey) || {}
    state.overrides.set(caseKey, { ...current, [field]: value })
  }
  renderResults()
}

function clearData() {
  state.metadataRequest?.abort()
  Object.assign(state, {
    headers: [], records: [], fileName: '', fields: {}, groups: [],
    metadata: new Map(), overrides: new Map(), loading: false,
    metadataLoading: false, generatingPdf: false, metadataRequest: null,
  })
  elements.fileInput.value = ''
  render()
}

function downloadPdf() {
  if (!state.records.length || state.generatingPdf) return
  state.generatingPdf = true
  renderControls()
  try {
    if (state.groups.length) {
      const cases = state.groups
        .map((group) => buildCaseDetails(
          group,
          state.fields,
          state.metadata.get(group.caseKey),
          state.overrides.get(group.caseKey)
        ))
        .filter(Boolean)
      downloadCasesPdf(cases, state.fileName)
    } else {
      downloadTablePdf(state.headers, state.records, state.fileName)
    }
  } catch (error) {
    console.error(error)
    showMessage('Unable to generate PDF. Please try again.', 'error')
  } finally {
    state.generatingPdf = false
    renderControls()
  }
}

function render() {
  renderControls()
  renderResults()
  if (!state.records.length && !elements.message.textContent) {
    showMessage(
      'Download the zoning comments as a CSV from ArcGIS, then upload it below to view and print the records.',
      'info'
    )
  } else if (state.records.length && !state.metadataLoading) {
    elements.message.replaceChildren()
  }
}

function renderControls() {
  const hasData = state.records.length > 0
  elements.selectedFile.value = state.fileName
  elements.fileInput.disabled = state.loading
  elements.downloadButton.disabled =
    !hasData || state.loading || state.metadataLoading || state.generatingPdf
  elements.downloadButton.textContent = state.generatingPdf
    ? 'Generating PDF...'
    : 'Download cases PDF'
  elements.clearButton.disabled = (!hasData && !state.fileName) || state.loading
}

function renderResults() {
  if (!state.records.length) {
    elements.results.innerHTML = '<div class="results__empty">Upload a CSV file to see results.</div>'
    return
  }

  if (state.metadataLoading) {
    showMessage('Loading case details from the GIS service...', 'info')
  }
  if (state.groups.length) {
    const list = document.createElement('div')
    list.className = 'case-list'
    renderCaseList(list, state.groups, state.fields, state.metadata, state.overrides, updateMetadata)
    elements.results.replaceChildren(list)
  } else {
    showMessage(
      'The uploaded CSV does not include a recognizable case number column, so the flat table view is shown instead.',
      'warning'
    )
    renderFlatTable(elements.results, state.headers, state.records)
  }
}

function showMessage(text, type) {
  const message = document.createElement('div')
  message.className = `alert alert--${type}`
  message.textContent = text
  elements.message.replaceChildren(message)
}
