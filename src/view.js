import { buildCaseDetails, EMPTY_FIELD_PLACEHOLDER } from './data.js'

const editIcon = `
  <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor"
    stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path>
  </svg>`

export function renderCaseList(container, groups, fields, metadata, overrides, onEdit) {
  container.replaceChildren()

  for (const group of groups) {
    const details = buildCaseDetails(
      group,
      fields,
      metadata.get(group.caseKey),
      overrides.get(group.caseKey)
    )
    if (!details) continue
    container.append(buildCaseCard(details, onEdit))
  }
}

export function renderFlatTable(container, headers, records) {
  const wrapper = element('div', 'results__table-wrapper')
  const table = element('table', 'results__table')
  const headerRow = document.createElement('tr')
  headers.forEach((header) => headerRow.append(textElement('th', '', header)))

  const body = document.createElement('tbody')
  records.forEach((record) => {
    const row = document.createElement('tr')
    headers.forEach((header) => row.append(textElement('td', '', record[header] ?? '')))
    body.append(row)
  })

  const head = document.createElement('thead')
  head.append(headerRow)
  table.append(head, body)
  wrapper.append(table)
  container.replaceChildren(wrapper)
}

function buildCaseCard(details, onEdit) {
  const card = element('section', 'case-card')
  const header = element('header', 'case-card__top')
  details.headerItems.forEach((item) => header.append(buildHeaderItem(details.caseKey, item, onEdit)))
  card.append(header)

  if (details.summaryLines.length) {
    const summary = element('div', 'case-card__summary')
    details.summaryLines.forEach((line) =>
      summary.append(textElement('p', 'case-card__summary-text', line))
    )
    card.append(summary)
  }

  const responses = element('div', 'case-card__responses')
  details.responses.forEach((response) => responses.append(buildResponse(response)))
  card.append(responses)
  return card
}

function buildHeaderItem(caseKey, item, onEdit) {
  const className = `case-card__top-item${item.emphasis ? ' case-card__top-item--emphasis' : ''}`
  const wrapper = element('div', className)
  wrapper.append(textElement('span', 'case-card__top-label', item.label))
  const valueContainer = element('div', 'case-card__top-value-container')
  valueContainer.append(textElement('span', 'case-card__top-value', item.value))

  if (item.isEditable) {
    const button = element('button', 'case-card__edit-button hide_in_print')
    button.type = 'button'
    button.title = 'Edit field'
    button.innerHTML = editIcon
    button.addEventListener('click', () => showEditor(valueContainer, caseKey, item, onEdit))
    valueContainer.append(button)
  }
  wrapper.append(valueContainer)
  return wrapper
}

function showEditor(container, caseKey, item, onEdit) {
  const input = element('input', 'case-card__edit-input')
  input.type = item.type || 'text'
  input.value = item.value === EMPTY_FIELD_PLACEHOLDER ? '' : item.value
  let saved = false

  const save = () => {
    if (saved) return
    saved = true
    onEdit(caseKey, item.field, input.value)
  }
  input.addEventListener('blur', save)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') save()
    if (event.key === 'Escape') {
      saved = true
      onEdit(caseKey, item.field, null)
    }
  })
  container.replaceChildren(input)
  input.focus()
}

function buildResponse(response) {
  const article = element('article', 'case-card__response')
  const left = element('div', 'case-card__response-left')
  if (response.respondentName) {
    left.append(textElement('span', 'case-card__response-name', response.respondentName))
  }
  if (response.creationDate) {
    left.append(textElement('span', 'case-card__response-date', response.creationDate))
  }

  const responseCard = element('div', 'case-card__response-card')
  if (response.position) {
    responseCard.append(textElement('div', 'case-card__response-position', response.position))
  }
  if (response.email || response.phone) {
    const contacts = element('div', 'case-card__response-contacts')
    if (response.email) contacts.append(buildDetail('Email', response.email))
    if (response.phone) contacts.append(buildDetail('Phone', response.phone))
    responseCard.append(contacts)
  }
  if (response.addressLines.length) {
    const address = element('address', 'case-card__response-address')
    response.addressLines.forEach((line) => address.append(textElement('span', '', line)))
    responseCard.append(address)
  }
  if (response.comment) {
    responseCard.append(textElement('p', 'case-card__comment', response.comment))
  }
  article.append(left, responseCard)
  return article
}

function buildDetail(label, value) {
  const detail = element('div', 'case-card__response-contact')
  detail.append(
    textElement('span', 'case-card__detail-label', label),
    textElement('span', 'case-card__detail-value', value)
  )
  return detail
}

function element(tagName, className = '') {
  const node = document.createElement(tagName)
  if (className) node.className = className
  return node
}

function textElement(tagName, className, text) {
  const node = element(tagName, className)
  node.textContent = text
  return node
}
