# Changelog

## 0.5.0 — Manual allocation and unallocated advances
- Manual editor for eligible unmatched bank transfers: split across invoices, pay partial balances and explicitly classify the remainder as an advance.
- Draft CSV export only when the full transfer is accounted for; no posting or mutation of source records.
- Separate advances report; explicit advance rows reconcile to bank totals without reducing invoice balances.
- 47 JavaScript engine tests and 13 Python CLI tests. CLI behavior is unchanged.

## 0.4.0 — Review-only bank allocation suggestions
- Exact full-balance combinations for unmatched bank transactions, including multiple invoices and previously partially paid invoices.
- Explicit ambiguity, overlap, exceptions and search-limit statuses; never posts allocations automatically.
- Draft CSV export for independently verified allocations and a fictional demonstration.
- 38 JavaScript engine tests and 13 Python CLI tests. CLI behavior is unchanged.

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
