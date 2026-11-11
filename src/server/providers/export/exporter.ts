import type { Report } from "@/core/services/reports";
import { toCsv } from "@/core/infrastructure/csv";

export interface ExportFile {
  body: Uint8Array;
  contentType: string;
  filename: string;
}

/** Turns a tabular report into a downloadable file. */
export interface Exporter {
  readonly format: string;
  render(report: Report): ExportFile;
}

export class ExportNotAvailableError extends Error {
  constructor(format: string, hint: string) {
    super(`${format.toUpperCase()} export is not available yet: ${hint}`);
    this.name = "ExportNotAvailableError";
  }
}

/** CSV with a UTF-8 BOM so Excel shows ₹ and non-English names correctly. */
export class CsvExporter implements Exporter {
  readonly format = "csv";

  render(report: Report): ExportFile {
    const text = "﻿" + toCsv(report.columns, report.rows);
    return { body: new TextEncoder().encode(text), contentType: "text/csv; charset=utf-8", filename: `${report.filename}.csv` };
  }
}

/**
 * Native Excel (.xlsx). To enable: `npm i exceljs`, then in render():
 *
 *   const wb = new ExcelJS.Workbook();
 *   const ws = wb.addWorksheet(report.title.slice(0, 31));
 *   ws.addRow(report.columns).font = { bold: true };
 *   report.rows.forEach((r) => ws.addRow(r));
 *   const body = new Uint8Array(await wb.xlsx.writeBuffer());   // make render async
 *
 * CSV already opens in Excel, so this is optional.
 */
export class XlsxExporter implements Exporter {
  readonly format = "xlsx";

  render(): ExportFile {
    throw new ExportNotAvailableError("xlsx", "install exceljs and implement XlsxExporter.render (CSV works today)");
  }
}

/** Looks up an exporter by format name. */
export class ExporterRegistry {
  private readonly exporters = new Map<string, Exporter>();

  constructor(exporters: Exporter[] = [new CsvExporter(), new XlsxExporter()]) {
    for (const e of exporters) this.exporters.set(e.format, e);
  }

  get(format = "csv"): Exporter {
    const e = this.exporters.get(format);
    if (!e) throw new ExportNotAvailableError(format, `supported formats: ${[...this.exporters.keys()].join(", ")}`);
    return e;
  }
}
