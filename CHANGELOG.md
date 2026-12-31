# Changelog

## 0.3.0 — Safer custom spreadsheet imports
- Explicit column mapping with validation and a three-row preview when headers are not recognized.
- Individual file removal, separate outstanding and overpayment totals, and support for larger computed totals.
- Keyboard-accessible report tabs, labeled file controls and improved small-screen layouts.
- 27 JavaScript engine tests and 13 Python CLI tests. The CLI behavior is unchanged.

## 0.2.0 — Browser reconciliation workspace
- Responsive, local-only dashboard with CSV and XLSX value imports.
- Explicit payment allocations across multiple invoices and optional normalized bank-reference matching.
- Currency/status/search filters, exception reports, pagination and CSV exports.
- Synthetic sample data and 15 browser-engine unit tests; legacy Python CLI retains 13 tests.

## 0.1.0 — Initial release
- Invoice/payment CSV reconciliation with multiple payments per invoice.
- Duplicate and invalid row exclusion, unmatched payments and overpayment flags.
- Configurable VAT arithmetic and gross-total consistency checks.
- CSV and JSON exports, synthetic sample data, unit tests and CI configuration.
