"use client";

import * as React from "react";
import Link from "next/link";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { Avatar, Table, Tabs, Td } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { OrgNode } from "@/core/services/people";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

type Tab = "chart" | "departments" | "designations" | "locations";
type Editing = { kind: Exclude<Tab, "chart">; id?: string; values: Record<string, string> };

export default function OrganizationPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [tab, setTab] = React.useState<Tab>("chart");
  const [editing, setEditing] = React.useState<Editing>();
  const { data } = useLiveQuery(async () => {
    const [chart, departments, designations, locations] = await Promise.all([
      api.employees.orgChart(),
      api.organization.departments(),
      api.organization.designations(),
      api.organization.locations(),
    ]);
    return { chart, departments, designations, locations };
  });
  if (!data) return <PageSkeleton variant="cards" />;
  const isHr = user?.role === "hr_admin";
  const count = (key: "departmentId" | "designationId" | "locationId", id: string) => people.active.filter((u) => u[key] === id).length;

  const num = (x?: string) => (x && x.trim() !== "" && !Number.isNaN(Number(x)) ? Number(x) : undefined);
  /** Departments in tree order with their depth. */
  const tree: { d: (typeof data.departments)[number]; depth: number }[] = [];
  const walk = (parentId: string | undefined, depth: number, seen: Set<string>) => {
    for (const d of data.departments.filter((x) => (x.parentId ?? undefined) === parentId && !seen.has(x.id))) {
      tree.push({ d, depth });
      walk(d.id, depth + 1, new Set([...seen, d.id]));
    }
  };
  walk(undefined, 0, new Set());
  for (const d of data.departments) if (!tree.some((t) => t.d.id === d.id)) tree.push({ d, depth: 0 });

  const save = async () => {
    if (!editing) return;
    const v = editing.values;
    const r =
      editing.kind === "departments" ? await run(() => api.organization.saveDepartment({ name: v.name, code: v.code, headId: v.headId, parentId: v.parentId, costCenter: v.costCenter }, editing.id), "Saved")
      : editing.kind === "designations" ? await run(() => api.organization.saveDesignation({ name: v.name, level: Number(v.level) }, editing.id), "Saved")
      : await run(() => api.organization.saveLocation({ name: v.name, city: v.city, country: v.country, latitude: num(v.latitude), longitude: num(v.longitude), radiusMeters: num(v.radiusMeters) }, editing.id), "Saved");
    if (r) setEditing(undefined);
  };
  const bind = (k: string) => ({ value: editing?.values[k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEditing((x) => x && { ...x, values: { ...x.values, [k]: e.target.value } }) });
  const addBtn = (kind: Editing["kind"], values: Record<string, string>) => isHr && <Button size="sm" onClick={() => setEditing({ kind, values })}><Plus /> Add</Button>;
  const rowActions = (kind: Editing["kind"], id: string, values: Record<string, string>, remove: () => unknown) =>
    isHr && (
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setEditing({ kind, id, values })}><Pencil /></Button>
        <ConfirmButton variant="ghost" size="icon" aria-label="Delete" title="Delete this item?" confirmLabel="Delete" onConfirm={() => run(remove, "Deleted")}><Trash2 /></ConfirmButton>
      </div>
    );

  return (
    <>
      <PageHeader title="Organization" description="Structure, reporting lines and where people work." />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: "chart", label: "Org chart" }, { id: "departments", label: "Departments" }, { id: "designations", label: "Designations" }, { id: "locations", label: "Locations" }]} /></div>

      {tab === "chart" && (
        <Card className="overflow-x-auto p-4">
          {data.chart.length === 0 ? <EmptyState title="No people yet" /> : <ul className="space-y-1">{data.chart.map((n) => <ChartNode key={n.user.id} node={n} depth={0} />)}</ul>}
        </Card>
      )}
      {tab === "departments" && (
        <Section title={`${data.departments.length} departments`} actions={addBtn("departments", { name: "", code: "", headId: "", parentId: "", costCenter: "" })}>
          <Paginated items={tree} label="departments">{(pageItems) => (
            <Table head={["Department", "Code", "Head", "Cost centre", "People", ""]}>
              {pageItems.map(({ d, depth }) => (
                <tr key={d.id}><Td className="font-medium"><span style={{ paddingLeft: depth * 18 }}>{depth > 0 && <span className="mr-1 text-muted-foreground">↳</span>}{d.name}</span></Td><Td>{d.code}</Td><Td>{people.name(d.headId)}</Td><Td>{d.costCenter ?? "—"}</Td><Td>{count("departmentId", d.id)}</Td>
                  <Td>{rowActions("departments", d.id, { name: d.name, code: d.code, headId: d.headId ?? "", parentId: d.parentId ?? "", costCenter: d.costCenter ?? "" }, () => api.organization.removeDepartment(d.id))}</Td></tr>
              ))}
            </Table>
          )}</Paginated>
        </Section>
      )}
      {tab === "designations" && (
        <Section title={`${data.designations.length} designations`} actions={addBtn("designations", { name: "", level: "1" })}>
          <Paginated items={data.designations} label="designations">{(pageItems) => (
            <Table head={["Designation", "Level", "People", ""]}>
              {pageItems.map((d) => (
                <tr key={d.id}><Td className="font-medium">{d.name}</Td><Td>L{d.level}</Td><Td>{count("designationId", d.id)}</Td>
                  <Td>{rowActions("designations", d.id, { name: d.name, level: String(d.level) }, () => api.organization.removeDesignation(d.id))}</Td></tr>
              ))}
            </Table>
          )}</Paginated>
        </Section>
      )}
      {tab === "locations" && (
        <Section title={`${data.locations.length} locations`} actions={addBtn("locations", { name: "", city: "", country: "India", latitude: "", longitude: "", radiusMeters: "" })}>
          <Paginated items={data.locations} label="locations">{(pageItems) => (
            <Table head={["Location", "City", "Country", "Clock-in geo-fence", "People", ""]}>
              {pageItems.map((d) => (
                <tr key={d.id}><Td className="font-medium">{d.name}</Td><Td>{d.city}</Td><Td>{d.country}</Td><Td className="text-muted-foreground">{d.radiusMeters ? `${d.radiusMeters} m` : "Off"}</Td><Td>{count("locationId", d.id)}</Td>
                  <Td>{rowActions("locations", d.id, { name: d.name, city: d.city, country: d.country, latitude: d.latitude?.toString() ?? "", longitude: d.longitude?.toString() ?? "", radiusMeters: d.radiusMeters?.toString() ?? "" }, () => api.organization.removeLocation(d.id))}</Td></tr>
              ))}
            </Table>
          )}</Paginated>
        </Section>
      )}

      <Dialog open={!!editing} onClose={() => setEditing(undefined)} title={`${editing?.id ? "Edit" : "Add"} ${editing?.kind.slice(0, -1) ?? ""}`}
        footer={<><Button variant="outline" onClick={() => setEditing(undefined)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input {...bind("name")} /></Field>
          {editing?.kind === "departments" && <>
            <Field label="Code"><Input {...bind("code")} /></Field>
            <Field label="Head"><Select {...bind("headId")}><option value="">—</option>{people.active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Part of"><Select {...bind("parentId")}><option value="">— Top level —</option>{data.departments.filter((d) => d.id !== editing.id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
            <Field label="Cost centre"><Input {...bind("costCenter")} /></Field>
          </>}
          {editing?.kind === "designations" && <Field label="Level"><Input type="number" min={1} max={20} {...bind("level")} /></Field>}
          {editing?.kind === "locations" && <>
            <Field label="City"><Input {...bind("city")} /></Field><Field label="Country"><Input {...bind("country")} /></Field>
            <p className="text-xs text-muted-foreground sm:col-span-2">Optional geo-fence: employees at this location can clock in on the web only within the radius.</p>
            <Field label="Latitude"><Input inputMode="decimal" placeholder="12.9716" {...bind("latitude")} /></Field>
            <Field label="Longitude"><Input inputMode="decimal" placeholder="77.5946" {...bind("longitude")} /></Field>
            <Field label="Radius (metres)"><Input type="number" min={20} placeholder="300" {...bind("radiusMeters")} /></Field>
            <div className="flex items-end"><Button type="button" variant="outline" size="sm" onClick={() => navigator.geolocation?.getCurrentPosition((pos) => setEditing((x) => x && { ...x, values: { ...x.values, latitude: pos.coords.latitude.toFixed(6), longitude: pos.coords.longitude.toFixed(6), radiusMeters: x.values.radiusMeters || "300" } }))}>Use my current location</Button></div>
          </>}
        </div>
      </Dialog>
    </>
  );
}

function ChartNode({ node, depth }: { node: OrgNode; depth: number }) {
  const [open, setOpen] = React.useState(depth < 2);
  return (
    <li>
      <div className="flex items-center gap-2" style={{ paddingLeft: depth * 24 }}>
        {node.reports.length > 0 ? (
          <button className="w-5 text-muted-foreground" onClick={() => setOpen(!open)} aria-label={open ? "Collapse" : "Expand"}>{open ? "▾" : "▸"}</button>
        ) : <span className="w-5" />}
        <Link href={`/app/employees/${node.user.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted">
          <Avatar name={node.user.name} className="size-7" />
          <span className="text-sm font-medium">{node.user.name}</span>
          {node.reports.length > 0 && <span className="text-xs text-muted-foreground">{node.reports.length} report{node.reports.length > 1 ? "s" : ""}</span>}
        </Link>
      </div>
      {open && node.reports.length > 0 && <ul className="space-y-1">{node.reports.map((r) => <ChartNode key={r.user.id} node={r} depth={depth + 1} />)}</ul>}
    </li>
  );
}
