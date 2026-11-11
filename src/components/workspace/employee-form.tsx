"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Avatar } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { EmployeeInput, SafeUser } from "@/core/services/people";
import { api, type UploadedFile } from "@/lib/api/client";
import { ROLE_LABELS } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { FileUpload } from "./files";

type Values = Record<string, string>;

const TEXT_FIELDS = [
  "name", "email", "role", "employeeCode", "departmentId", "designationId", "locationId", "managerId", "shiftId", "joiningDate", "probationEndsAt",
  "employmentType", "phone", "dateOfBirth", "gender", "bankAccount", "bankName", "ifsc", "pan", "aadhaar", "uan", "esicNumber", "emergencyContact",
  "personalEmail", "address", "bloodGroup", "maritalStatus", "nomineeName", "nomineeRelation",
] as const;
/** Fields employees edit on their own profile (mirrors the server's allow-list). */
const SELF_FIELDS = ["phone", "emergencyContact", "dateOfBirth", "gender", "personalEmail", "address", "bloodGroup", "maritalStatus", "nomineeName", "nomineeRelation"] as const;

const FROM = (u?: SafeUser): Values => {
  const v: Values = {};
  for (const k of TEXT_FIELDS) v[k] = String((u as Record<string, unknown> | undefined)?.[k] ?? "");
  v.role ||= "employee";
  v.employmentType ||= "full_time";
  v.gender ||= "undisclosed";
  v.annualCtc = u?.annualCtc ? String(u.annualCtc) : "";
  return v;
};

/** Add / edit employee. HR sees every field; employees only their personal fields and photo. */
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
  const { user, canAccess } = useApp();
  const people = usePeople();
  const run = useAction();
  const [v, setV] = React.useState<Values>(() => FROM(employee));
  const [photo, setPhoto] = React.useState<UploadedFile | undefined>();
  const [photoId, setPhotoId] = React.useState(employee?.photoFileId);
  const hasAttendance = canAccess("attendance");
  const org = useLiveQuery(async () => {
    const [departments, designations, locations, shifts] = await Promise.all([
      api.organization.departments(),
      api.organization.designations(),
      api.organization.locations(),
      hasAttendance ? api.attendance.shifts() : [],
    ]);
    return { departments, designations, locations, shifts };
  }, [hasAttendance]).data;
  const isHr = user?.role === "hr_admin";
  const bind = (k: string) => ({ value: v[k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value }) });

  const save = async () => {
    if (!isHr && employee) {
      const patch: Record<string, string | undefined> = {};
      for (const k of SELF_FIELDS) patch[k] = v[k] || undefined;
      const r = await run(() => api.employees.update(employee.id, { ...patch, photoFileId: photoId ?? "" } as Partial<EmployeeInput>), "Profile updated");
      if (r) onClose();
      return;
    }
    const input = { ...v, annualCtc: v.annualCtc ? Number(v.annualCtc) : undefined, photoFileId: photoId ?? "" } as unknown as EmployeeInput;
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

  const legend = (t: string) => <legend className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t}</legend>;

  return (
    <Dialog open={open} onClose={onClose} wide title={employee ? `Edit ${employee.name}` : "Add employee"} description={!employee ? "They receive a temporary password by email to sign in." : undefined}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={v.name || "New"} photoFileId={photoId} className="size-16 text-lg" />
          <FileUpload purpose="avatar" subjectUserId={employee?.id ?? (isHr ? undefined : user?.id)} label={photoId ? "Change photo" : "Upload photo"} value={photo}
            onChange={(f) => { setPhoto(f); setPhotoId(f?.id); }} />
          {photoId && <Button variant="ghost" size="sm" onClick={() => { setPhoto(undefined); setPhotoId(undefined); }}>Remove photo</Button>}
        </div>
        {isHr && (
          <fieldset className="grid gap-4 sm:grid-cols-2">
            {legend("Employment")}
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
            {hasAttendance && <Field label="Shift"><Select {...bind("shiftId")}><option value="">Company default</option>{org?.shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start}–{s.end})</option>)}</Select></Field>}
            <Field label="Employment type">
              <Select {...bind("employmentType")}><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="contract">Contract</option><option value="intern">Intern</option></Select>
            </Field>
            <Field label="Joining date"><Input type="date" {...bind("joiningDate")} /></Field>
            <Field label="Probation ends" hint={!employee ? "Defaults to 6 months after joining" : undefined}><Input type="date" {...bind("probationEndsAt")} /></Field>
          </fieldset>
        )}
        <fieldset className="grid gap-4 sm:grid-cols-2">
          {legend("Personal")}
          <Field label="Phone"><Input {...bind("phone")} /></Field>
          <Field label="Personal email"><Input type="email" {...bind("personalEmail")} /></Field>
          <Field label="Date of birth"><Input type="date" {...bind("dateOfBirth")} /></Field>
          <Field label="Gender"><Select {...bind("gender")}><option value="undisclosed">Prefer not to say</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></Select></Field>
          <Field label="Blood group"><Select {...bind("bloodGroup")}><option value="">—</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => <option key={b}>{b}</option>)}</Select></Field>
          <Field label="Marital status"><Select {...bind("maritalStatus")}><option value="">—</option><option value="single">Single</option><option value="married">Married</option><option value="other">Other</option></Select></Field>
          <Field label="Address" className="sm:col-span-2"><Textarea rows={2} {...bind("address")} /></Field>
          <Field label="Emergency contact"><Input placeholder="Name, relation, phone" {...bind("emergencyContact")} /></Field>
          <Field label="Nominee"><Input placeholder="Full name" {...bind("nomineeName")} /></Field>
          <Field label="Nominee relation"><Input {...bind("nomineeRelation")} /></Field>
        </fieldset>
        {isHr && (
          <fieldset className="grid gap-4 sm:grid-cols-3">
            {legend("Compensation, bank & statutory (restricted)")}
            <Field label="Annual CTC (₹)"><Input type="number" min={0} {...bind("annualCtc")} /></Field>
            <Field label="Bank name"><Input {...bind("bankName")} /></Field>
            <Field label="Account number"><Input {...bind("bankAccount")} /></Field>
            <Field label="IFSC"><Input placeholder="ABCD0123456" {...bind("ifsc")} /></Field>
            <Field label="PAN"><Input placeholder="ABCDE1234F" {...bind("pan")} /></Field>
            <Field label="Aadhaar"><Input inputMode="numeric" {...bind("aadhaar")} /></Field>
            <Field label="UAN (PF)"><Input inputMode="numeric" {...bind("uan")} /></Field>
            <Field label="ESIC number"><Input {...bind("esicNumber")} /></Field>
          </fieldset>
        )}
      </div>
    </Dialog>
  );
}
