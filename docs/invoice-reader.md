# Specialized invoice reader

Document AI Invoice Parser is optional. Until an administrator connects an enabled processor, capture uses the existing Vision reader and labels it as basic. No new credentials are exposed to the browser.

## Activate

1. In the Google Cloud project used by the existing Firebase service account, enable billing and the Document AI API.
2. Create an **Invoice Parser** processor in **us** or **eu**. The app uses its default processor version.
3. Grant the existing server service account **Document AI Viewer** on that processor. This role includes processor metadata lookup and online processing. Alternatively use a custom role with documentai.processors.get and documentai.processors.processOnline. Do not grant Owner or upload a private key through the application.
4. Open Admin → Contabilidad → Leer y registrar factura → Lectura especializada. The panel shows the server project and service-account email. Paste projects/PROJECT/locations/us/processors/PROCESSOR_ID (or eu) and select **Comprobar y conectar**.
5. The server verifies processor type and enabled state before saving configuration. This verifies configuration, not extraction accuracy. Upload a representative invoice and check every line against its original before posting.

Google's published Invoice Parser price is USD 0.10 per document block of 1–10 pages; this application allows up to five pages. Each explicit reread is a new billable processing request. Other Cloud services can incur separate charges. Configure project billing alerts separately.

## Behavior

- Originals remain immutable. Normalized PDF bytes are used only for reading.
- Structured fields preserve purchased quantity separately from package content and distinguish products from charges.
- Fields below 85% confidence, duplicate candidates and fractional-cent rounding are flagged for review. Dates without a normalized unambiguous date stay blank.
- Memory keys use the original supplier, supplier SKU, description and package content. Only confirmed posting with the remember checkbox saves mappings, in the same ledger transaction. Rejected, duplicate or discarded drafts do not teach mappings.
- Memory changes description, unit, package content and line type only. Quantities, prices and amounts always come from the new invoice.
- Known line arithmetic and totals must agree within one cent. Incomplete detail stays visibly pending review; the administrator can deliberately register header-only data.
- No inventory adjustment or payment execution occurs.
- Once connected, provider failures do not silently fall back to another paid reader. The original and draft remain available.
- Explicit retry of an already reviewed draft requires confirmation in the UI and replaces unsaved edits.
- Configuration and memory collections are server-only under existing deny-by-default Firestore rules.

## Roll back

Use **Volver a la lectura básica** in the configuration panel. Existing invoices and saved mappings are retained. No schema migration or Vercel environment change is required.

## Validation

Unit tests cover structured fields, package quantities, charges, ambiguity, arithmetic, provider URL restrictions, credentials and configuration authorization. Firestore emulator tests cover capture selection, saved originals, posting validation and transactional memory with supplier isolation and unchanged new prices.

Live acceptance requires an enabled processor with billing and IAM configured. No live Document AI accuracy or billing claim is implied by passing mocked tests.

## References

- https://docs.cloud.google.com/document-ai/docs/processors-list
- https://docs.cloud.google.com/document-ai/docs/reference/rest/v1/projects.locations.processors/process
- https://docs.cloud.google.com/document-ai/docs/access-control/iam-roles
- https://cloud.google.com/products/document-ai/pricing
