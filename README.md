# Telvora Open Accounting Toolkit

A local-first, dependency-free Python toolkit for small businesses to reconcile invoice balances and review VAT arithmetic. It generates review reports instead of silently changing accounting records.

## Browser workspace (v0.5.0)

Open the [live web workspace](https://techh23.github.io/telvora-open-accounting/), or serve the files locally with Python:

```bash
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Then open http://127.0.0.1:8000 in a modern browser. Select **Load sample data** to see fictional records. Nothing is uploaded; calculation, imports, and exports happen in your browser. Clearing the session or refreshing the page discards imported data.

- Import UTF-8 CSV or XLSX values from the first worksheet (up to 16 MB and 20,000 data rows per file). Convert formulas to values first; no macros, encrypted files or old XLS formats.
- Download input templates or explicitly map custom column headings when the required headers are missing or duplicated. Review the preview before confirming. Each source column may be used once; no financial fields are guessed. Remove an individual imported file to replace it or omit optional bank data.
- Reconcile exact party, invoice reference and currency; the dashboard separates positive outstanding invoice balances from overpayments and shows their net separately.
- Navigate report tabs with arrow keys, Home and End; wide tables scroll independently on mobile.
- For multiple invoices paid by one transfer, give each payment row the same payment_id and a distinct, nonempty allocation_id. Use one ledger per session.
- Optional normalized bank CSV/XLSX: payment_id, party, currency, amount. Positive amounts only. Bank matching compares total allocated amounts against a unique bank reference, party and currency; it does not ingest arbitrary bank statement formats.
- **Allocation review:** for unmatched normalized bank rows, search up to 12 open invoices for the same party and currency for an exact combination of full remaining balances. Unique suggestions are review-only; ambiguous combinations, overlapping bank proposals, reserved payment references and invoice/payment exceptions are held for review. A bounded search avoids excessive work. A suggested match is not proof of payment. Verify remittance advice, export a draft payment CSV, merge approved rows into the existing payment file, then rerun. Original files and balances are unchanged. No automatic partial/advance allocation. The **manual allocation editor** lets you choose one eligible unmatched bank transfer and distribute amounts across outstanding invoices for the same party and currency. Amounts cannot exceed invoice balances or the transfer total. Record the remaining balance explicitly as an advance if appropriate. Export is enabled only when the full transfer is allocated. Export one draft at a time, independently verify it, merge into the existing payment file, and rerun before drafting another transfer.
- **Advances report:** explicitly classified payment rows with allocation_type=ADVANCE and blank invoice_id are shown separately, included in bank comparison, and excluded from invoice payments. Omitted allocation_type defaults to INVOICE. Transfers already recorded in the payments file and parties with invoice/payment exceptions are withheld from the editor. Advances are not automatically applied to future invoices, and no journal entries are generated.
- Try the fictional sample: under Allocation review choose PAY-08 for Cedar Retail (AED 500). Allocate AED 330 to INV-1002 and record the remaining AED 170 as an advance. The Advances tab also displays a separately imported AED 100 advance.
- Filter invoice balances, exceptions and bank records by currency, status and search term. Export the visible filters as CSV.
- Browser and CLI are separate implementations; the Python CLI retains its original CSV-only behavior and does not support bank imports, allocation_id or allocation_type.

No account, network API or tracking is required. Review arithmetic and matching exceptions before relying on any results.

## Python CLI quick start

Requires Python 3.10+. No account, API key or network connection is needed to run from source.

```bash
python -m telvora_accounting --invoices examples/invoices.csv --payments examples/payments.csv --out demo-output
```

On Windows, use `py -3` instead of `python` if needed. Choose a new output directory on every run. Open reconciliation.csv and findings.csv in a spreadsheet application. The examples are entirely fictional.

Optional installation from this source directory (requires packaging tools):

```bash
python -m pip install .
telvora-reconcile --invoices examples/invoices.csv --payments examples/payments.csv --out demo-output-2
```

## CLI input format

UTF-8 CSV with a header. Amounts are nonnegative decimal numbers with up to two decimal places; don't include symbols or thousands separators. Use separate files for receivables and payables. The toolkit assumes one ledger and one unique invoice per party, invoice reference and currency.

**Invoices**: party, invoice_id, currency, net, vat_rate, vat, gross.

**Payments**: payment_id, party, invoice_id, currency, amount.

Multiple payments can target the same invoice. A payment that covers several invoices must first be split into uniquely identified allocations in the input. Duplicate invoice or payment keys are held out entirely, not arbitrarily deduplicated. Exact matching is case-insensitive; no fuzzy matching or automatic allocation.

The VAT rate is explicit, as a percentage (e.g. 5 means 5%, 0 means 0%). Arithmetic uses Decimal and rounds half-up to two decimals. A discrepancy does not itself prove a tax error: transaction-specific, line-level or jurisdiction-specific rounding may differ. The tool does not determine tax rates or eligibility, validate tax registration, prepare returns or provide tax advice. Verify flagged rows with source documents.

## Outputs

- **reconciliation.csv** — original invoice gross, matched payments, outstanding balance, and status (PAID, PARTIAL, UNPAID, OVERPAID).
- **findings.csv** — duplicate, invalid, unmatched, overpayment and arithmetic exceptions. Invoice totals with VAT findings still appear in the reconciliation; review findings before relying on balances.
- **summary.json** — reconciliation and exception counts, not a financial statement.

The original input files are not modified. No data is uploaded or sent to a server. Treat output files as confidential if you use real records.

## Learn and contribute

New to coding? Follow the [beginner learning path](LEARN.md) using small fictional accounting examples. Developers and accounting users can find scoped tasks and share feedback in [GitHub Issues](https://github.com/techh23/telvora-open-accounting/issues). No real financial records should be submitted.

## Tests

```bash
python -m unittest discover -s tests -v
node --test tests/web/engine.test.mjs
```

## Limitations and roadmap

This is an early version, not a complete accounting system. Credit notes, negative payments, multi-currency conversion, arbitrary bank statement formats, multiple ledger entities and fuzzy matching are not supported. The web workspace adds explicit allocation and bank reference comparison; it suggests full-balance combinations for unmatched bank references but never automatically assigns transactions or posts to ledgers. Potential future improvements: advance application against later invoices with audit history, configurable currency rounding, automated browser import tests and anonymized real-world test fixtures. Contributions and bug reports are welcome.

See CONTRIBUTING.md, SECURITY.md and LICENSE. No adoption or usage metrics are claimed.
