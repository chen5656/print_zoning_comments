# Zoning Response Case Comments

A small vanilla JavaScript application for turning an ArcGIS zoning-response CSV export into a readable case review and a downloadable PDF packet.

## What it does

- Reads a CSV selected in the browser; the file is not uploaded to a server.
- Recognizes common names for case, respondent, contact, address, and comment fields.
- Groups survey responses by case number.
- Looks up hearing dates, planner details, and project descriptions from the configured ArcGIS REST layer.
- Lets a user fill in missing hearing dates or planner names before exporting.
- Downloads grouped cases or an ungrouped fallback table as a PDF.

## Project structure

- `src/main.js` owns application state and user actions.
- `src/data.js` parses CSV data, matches columns, and builds case records.
- `src/view.js` creates the browser interface with DOM APIs.
- `src/pdf.js` creates PDF files with jsPDF.
- `src/services/caseMetadataService.js` queries the ArcGIS REST endpoint with `fetch`.
- `src/App.css` and `src/index.css` contain the existing visual design.

There is no React, JSX, ArcGIS client SDK, or front-end framework in the application.

## Deployment — no build required

Copy `index.html` and the complete `src` directory to the destination web folder. Keep their relative folder structure unchanged. No Node.js, npm install, Vite, or build command is required.

The page uses browser-native JavaScript modules, so open it through a web server rather than double-clicking `index.html` as a local `file://` URL.

PDF generation loads jsPDF and its table helper from jsDelivr. The browser must be able to reach `cdn.jsdelivr.net` when the page opens.

The ArcGIS metadata layer URL and returned field mapping live at the top of `src/services/caseMetadataService.js`.
