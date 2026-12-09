// Browser-ready imports keep the app completely build-free.
import { jsPDF } from 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/+esm'
import autoTable from 'https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.9/+esm'

const margin = 36

export function downloadCasesPdf(cases, sourceFileName) {
  const document = new jsPDF({ unit: 'pt', format: 'letter' })
  cases.forEach((caseData, index) => {
    if (index > 0) document.addPage()
    drawDocumentHeader(document, sourceFileName)
    drawCase(document, caseData)
  })
  document.save(buildPdfFileName(sourceFileName))
}

export function downloadTablePdf(headers, records, sourceFileName) {
  const document = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'landscape' })
  drawDocumentHeader(document, sourceFileName)
  autoTable(document, {
    startY: 76,
    head: [headers],
    body: records.map((record) => headers.map((header) => record[header] ?? '')),
    margin,
    styles: { fontSize: 7, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [241, 245, 249], textColor: [31, 41, 51] },
  })
  document.save(buildPdfFileName(sourceFileName))
}

function drawDocumentHeader(document, sourceFileName) {
  document.setFont('helvetica', 'bold')
  document.setFontSize(16)
  document.setTextColor(31, 41, 51)
  document.text('Zoning Response Case Comments', margin, 34)
  document.setFont('helvetica', 'normal')
  document.setFontSize(8)
  document.setTextColor(82, 96, 109)
  document.text(`Source: ${sourceFileName || 'Uploaded CSV'}`, margin, 50)
  document.text(`Generated: ${new Date().toLocaleString()}`, margin, 62)
}

function drawCase(document, caseData) {
  let y = 82
  const pageWidth = document.internal.pageSize.getWidth()
  const contentWidth = pageWidth - margin * 2
  const columnWidth = contentWidth / caseData.headerItems.length

  document.setFillColor(255, 243, 196)
  document.rect(margin, y, contentWidth, 54, 'F')
  caseData.headerItems.forEach((item, index) => {
    const x = margin + columnWidth * index
    document.setFont('helvetica', 'normal')
    document.setFontSize(7)
    document.setTextColor(82, 96, 109)
    document.text(item.label.toUpperCase(), x + 8, y + 16)
    document.setFont('helvetica', item.emphasis ? 'bold' : 'normal')
    document.setFontSize(item.emphasis ? 12 : 9)
    document.setTextColor(15, 23, 42)
    document.text(document.splitTextToSize(String(item.value), columnWidth - 16), x + 8, y + 35)
  })
  y += 66

  if (caseData.summaryLines.length) {
    document.setFont('helvetica', 'normal')
    document.setFontSize(9)
    document.setTextColor(36, 59, 83)
    const lines = document.splitTextToSize(caseData.summaryLines.join('\n'), contentWidth)
    document.text(lines, margin, y)
    y += lines.length * 11 + 10
  }

  for (const response of caseData.responses) {
    const text = responseText(response)
    const lines = document.splitTextToSize(text, contentWidth - 116)
    const rowHeight = Math.max(48, lines.length * 11 + 18)
    if (y + rowHeight > document.internal.pageSize.getHeight() - margin) {
      document.addPage()
      drawDocumentHeader(document, '')
      y = 82
    }

    document.setFontSize(9)
    document.setFont('helvetica', 'bold')
    document.setTextColor(15, 23, 42)
    document.text(document.splitTextToSize(response.respondentName || '', 100), margin, y + 12)
    document.setFont('helvetica', 'normal')
    document.setFontSize(7)
    document.setTextColor(100, 116, 139)
    document.text(document.splitTextToSize(response.creationDate || '', 100), margin, y + 28)

    document.setDrawColor(216, 222, 228)
    document.setFillColor(255, 255, 255)
    document.roundedRect(margin + 112, y, contentWidth - 112, rowHeight, 5, 5, 'FD')
    document.setFontSize(9)
    document.setTextColor(31, 41, 51)
    document.text(lines, margin + 122, y + 15)
    y += rowHeight + 8
  }
}

function responseText(response) {
  return [
    response.position?.toUpperCase(),
    response.email && `Email: ${response.email}`,
    response.phone && `Phone: ${response.phone}`,
    ...response.addressLines,
    response.comment,
  ].filter(Boolean).join('\n')
}

function buildPdfFileName(sourceFileName) {
  const baseName = (sourceFileName || 'zoning-comments').replace(/\.[^/.]+$/, '')
  const safeName = baseName
    .replace(/[^a-zA-Z0-9-_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
  return `${safeName || 'zoning-comments'}-comments.pdf`
}
