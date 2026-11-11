import type { ReportParams } from "@/core/services/reports";
import { BinaryResult } from "../http/binary-result";
import { TableController, type RequestContext } from "./controller";

/**
 * GET /api/v1/exports/download?args=["attendance",{"month":"2026-11"},"csv"]
 *
 * Builds the report with the caller's permissions and renders it with the
 * requested exporter (CSV today; Excel once XlsxExporter is implemented).
 */
export class ExportsController extends TableController {
  constructor() {
    super("exports");
  }

  protected readonly actions = {
    download: {
      kind: "query" as const,
      run: ({ services, args, exporters }: RequestContext) => {
        const [dataset, params, format] = args as [string, ReportParams | undefined, string | undefined];
        const report = services.reports.build(String(dataset ?? ""), params && typeof params === "object" ? params : {});
        const file = exporters.get(format ?? "csv").render(report);
        return new BinaryResult(file.body, file.contentType, file.filename);
      },
    },
  };
}
