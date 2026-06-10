# Survey123 Case Viewer

A React + Vite application that connects to ArcGIS Online (Survey123 feature layer) using the ArcGIS Maps SDK for JavaScript. Users can filter responses by case number and/or date range, browse the results in a table, and print directly from the browser.

## Prerequisites

- Node.js 18+
- An ArcGIS Online feature layer that stores Survey123 responses

## Getting started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy the environment template and fill in the details for your Survey123 layer:

   ```bash
   cp .env.example .env
   ```

   Required values:

   - `VITE_SURVEY_LAYER_URL` – REST endpoint for the Survey123 feature layer (typically the `/FeatureServer/0` URL)
   - `VITE_CASE_NUMBER_FIELD` – Name of the attribute used for case numbers
   - `VITE_DATE_FIELD` – Date field to filter on (often `CreationDate`)

   Optional values:

   - `VITE_DISPLAY_FIELDS` – Comma-separated list of attributes to show (defaults to all fields returned)
   - `VITE_MAX_RECORDS` – Limit for records returned per query
   - `VITE_ORDER_BY` – Field ordering (e.g. `CreationDate DESC`)
   - `VITE_ARCGIS_PORTAL_URL` – ArcGIS portal hostname (defaults to `https://www.arcgis.com`)
   - `VITE_ARCGIS_CLIENT_ID` – OAuth app ID (required if the survey layer is secured)
   - `VITE_ARCGIS_AUTH_POPUP` / `VITE_ARCGIS_POPUP_CALLBACK_URL` – Tweak the OAuth flow (pop-up vs redirect)

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Build for production:

   ```bash
   npm run build
   ```

## Features

- Uses the ArcGIS Maps SDK (`@arcgis/core`) to query Survey123 data
- Lightweight filters for case number and date range
- Dynamic table that adapts to the fields returned by the service
- Built-in ArcGIS OAuth sign-in prompt for secured layers
- Print-friendly layout using the browser’s native `window.print()`

## Deployment and Hosted Location

This application is configured to build with a specific base path because it is hosted in a subdirectory: `/customgispages/zoning_response_comments_formatter/`.

### What to update if the hosted location changes:

1. **Vite Base Path**:
   In [vite.config.js](file:///x:/GIS_Private/HCHEN/print_zoning_comments/vite.config.js), update the `base` property in the `defineConfig` object:
   ```javascript
   export default defineConfig({
     // ... other config ...
     base: '/new-subdirectory-path/',
   })
   ```
   *Note: Ensure the path starts and ends with a forward slash (`/`). If deploying to the root of a domain, set the base path to `'/'`.*

2. **ArcGIS Portal Redirect URIs**:
   If using ArcGIS Online authentication, ensure the new URL is added to the **Redirect URIs** list in the ArcGIS Client Application settings (corresponding to the `VITE_ARCGIS_CLIENT_ID`).

