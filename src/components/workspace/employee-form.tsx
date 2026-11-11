"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { EmployeeInput, SafeUser } from "@/core/services/people";
import { api } from "@/lib/api/client";
import { ROLE_LABELS } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";

type Values = Record<string, string>;

const FROM = (u?: SafeUser): Values => ({
  name: u?.name ?? "", email: u?.email ?? "", role: u?.role ?? "employee", employeeCode: u?.employeeCode ?? "",
  departmentId: u?.departmentId ?? "", designationId: u?.designationId ?? "", locationId: u?.locationId ?? "",
  managerId: u?.managerId ?? "", joiningDate: u?.joiningDate ?? "", employmentType: u?.employmentType ?? "full_time",
  phone: u?.phone ?? "", dateOfBirth: u?.dateOfBirth ?? "", gender: u?.gender ?? "undisclosed",
  annualCtc: u?.annualCtc ? String(u.annualCtc) : "", bankAccount: u?.bankAccount ?? "", pan: u?.pan ?? "", emergencyContact: u?.emergencyContact ?? "",
});

/** Add / edit employee. HR sees every field; employees only their personal fields. */
export function EmployeeDialog({
  open,
  onClose,
  employee,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  employee?: SafeUser;
  onCreated?: (password: string, email: string) => void;
}) {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [v, setV] = React.useState<Values>(() => FROM(employee));
  const org = useLiveQuery(async () => {
    const [departments, designations, locations] = await Promise.all([
      api.organization.departments(),
      api.organization.designations(),
      api.organization.locations(),
    ]);
    return { departments, designations, locations };
  }).data;
  const isHr = user?.role === "hr_admin";
  const bind = (k: string) => ({ value: v[k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });

  const save = async () => {
    if (!isHr && employee) {
      const r = await run(() => api.employees.update(employee.id, { phone: v.phone, emergencyContact: v.emergencyContact, dateOfBirth: v.dateOfBirth, gender: v.gender as SafeUser["gender"] }), "Profile updated");
      if (r) onClose();
      return;
    }
    const input = {
      ...v,
      annualCtc: v.annualCtc ? Number(v.annualCtc) : undefined,
    } as unknown as EmployeeInput;
    if (employee) {
      if (await run(() => api.employees.update(employee.id, input), "Employee updated")) onClose();
    } else {
      const r = await run(() => api.employees.create(input), "Employee added");
      if (r) {
        onClose();
        onCreated?.(r.temporaryPassword, r.user.email);
      }
    }
  };

  return (
    <Dialog open={open} onClose={onClose} wide title={employee ? `Edit ${employee.name}` : "Add employee"} description={!employee ? "They receive a temporary password to sign in." : undefined}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <div className="space-y-6">
        {isHr && (
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Employment</legend>
            <Field label="Full name"><Input {...bind("name")} /></Field>
            <Field label="Work email"><Input type="email" {...bind("email")} /></Field>
            <Field label="Role">
              <Select {...bind("role")}>{["employee", "manager", "hr_admin", "finance", "recruiter"].map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select>
            </Field>
            <Field label="Employee ID" hint="Leave blank to auto-generate"><Input {...bind("employeeCode")} /></Field>
            <Field label="Department"><Select {...bind("departmentId")}><option value="">—</option>{org?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
            <Field label="Designation"><Select {...bind("designationId")}><option value="">—</option>{org?.designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
            <Field label="Location"><Select {...bind("locationId")}><option value="">—</option>{org?.locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
            <Field label="Reports to"><Select {...bind("managerId")}><option value="">—</option>{people.active.filter((p) => p.id !== employee?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Joining date"><Input type="date" {...bind("joiningDate")} /></Field>
            <Field label="Employment type">
              <Select {...bind("employmentType")}><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="contract">Contract</option><option value="intern">Intern</option></Select>
            </Field>
          </fieldset>
        )}
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Personal</legend>
          <Field label="Phone"><Input {...bind("phone")} /></Field>
          <Field label="Date of birth"><Input type="date" {...bind("dateOfBirth")} /></Field>
          <Field label="Gender"><Select {...bind("gender")}><option value="undisclosed">Prefer not to say</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></Select></Field>
          <Field label="Emergency contact"><Input {...bind("emergencyContact")} /></Field>
        </fieldset>
        {isHr && (
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Compensation & statutory (restricted)</legend>
            <Field label="Annual CTC (₹)"><Input type="number" min={0} {...bind("annualCtc")} /></Field>
            <Field label="Bank account"><Input {...bind("bankAccount")} /></Field>
            <Field label="PAN"><Input {...bind("pan")} /></Field>
          </fieldset>
        )}
      </div>
    </Dialog>
  );
}
