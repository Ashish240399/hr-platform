"use client";

import * as React from "react";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Table, Td } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import type { ImportResult } from "@/core/services/people";
import { api } from "@/lib/api/client";
import { ExportButton } from "./files";

/** Bulk import employees from a CSV file (Excel → Save as CSV). */
export function ImportEmployeesDialog({ onClose }: { onClose: () => void }) {
  const run = useAction();
  const [file, setFile] = React.useState<File>();
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<ImportResult>();

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    const text = await file.text();
    const r = await run(() => api.employees.importCsv(text));
    setBusy(false);
    if (r) setResult(r);
  };

  const downloadPasswords = () => {
    if (!result) return;
    const csv = ["name,email,temporary_password", ...result.created.map((c) => [c.name, c.email, c.temporaryPassword].map((v) => `"${v.replace(/"/g, '""')}"`).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "temporary-passwords.csv" });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open onClose={onClose} wide title="Import employees" description="Upload a CSV with one employee per row. Each person is emailed a temporary password."
      footer={result ? <Button onClick={onClose}>Done</Button> : <><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!file || busy} onClick={submit}><FileUp /> {busy ? "Importing…" : "Import"}</Button></>}>
      {!result ? (
        <div className="space-y-4 text-sm">
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Download the template and fill it in (Excel or Google Sheets).</li>
            <li>Required columns: <code>name</code>, <code>email</code>. Departments, designations and locations match by name or code.</li>
            <li>Save as CSV and upload it here. Valid rows are created; others are listed with the reason.</li>
          </ol>
          <ExportButton dataset="employees_template" label="Download template" />
          <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0])} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:text-sm file:font-medium" />
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <p><b>{result.created.length}</b> employee(s) created{result.errors.length > 0 && <>, <b className="text-danger">{result.errors.length}</b> row(s) need attention</>}.</p>
          {result.created.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={downloadPasswords}>Download temporary passwords</Button>
              <span className="text-xs text-muted-foreground">Shown only now. They were also emailed to each person.</span>
            </div>
          )}
          {result.errors.length > 0 && (
            <Table head={["Row", "Email", "Problem"]}>
              {result.errors.map((e, i) => <tr key={i}><Td>{e.row}</Td><Td>{e.email}</Td><Td className="text-danger">{e.message}</Td></tr>)}
            </Table>
          )}
        </div>
      )}
    </Dialog>
  );
}
