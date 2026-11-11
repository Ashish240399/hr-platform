import { BRAND } from "@/config/brand";

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Builds every transactional email. Pure: no I/O, so it is unit-testable and
 * the same output works with any mail provider (console, SES, SMTP …).
 */
export class EmailTemplates {
  constructor(private readonly appUrl: string) {}

  private link(path: string) {
    return path.startsWith("http") ? path : `${this.appUrl.replace(/\/$/, "")}${path}`;
  }

  private layout(title: string, paragraphs: string[], action?: { label: string; href: string }): EmailContent {
    const href = action ? this.link(action.href) : undefined;
    const text = [title, "", ...paragraphs, ...(href ? ["", `${action!.label}: ${href}`] : []), "", `— ${BRAND.name}`].join("\n");
    const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px">
<tr><td style="font-size:13px;font-weight:600;color:#6366f1;padding-bottom:12px">${escape(BRAND.name)}</td></tr>
<tr><td style="font-size:20px;font-weight:600;color:#18181b;padding-bottom:12px">${escape(title)}</td></tr>
${paragraphs.map((p) => `<tr><td style="font-size:15px;line-height:1.55;color:#3f3f46;padding-bottom:10px">${escape(p)}</td></tr>`).join("")}
${href ? `<tr><td style="padding-top:12px"><a href="${escape(href)}" style="display:inline-block;background:#6366f1;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:8px">${escape(action!.label)}</a></td></tr>` : ""}
<tr><td style="font-size:12px;color:#a1a1aa;padding-top:24px">You received this because you have an account on ${escape(BRAND.name)}.</td></tr>
</table></td></tr></table></body></html>`;
    return { subject: title, text, html };
  }

  /** Mirrors an in-app notification. */
  notification(title: string, body: string, link?: string): EmailContent {
    return this.layout(title, [body], link ? { label: "Open", href: link } : undefined);
  }

  passwordReset(name: string, token: string, minutes: number): EmailContent {
    const c = this.layout(
      "Reset your password",
      [`Hi ${name},`, `We received a request to reset your password. The link below works for ${minutes} minutes and only once.`, "If you did not ask for this, you can ignore this email."],
      { label: "Choose a new password", href: `/reset-password?token=${encodeURIComponent(token)}` },
    );
    return c;
  }

  passwordChanged(name: string): EmailContent {
    return this.layout("Your password was changed", [`Hi ${name},`, "Your password was just changed and other devices were signed out.", "If this was not you, contact your HR team immediately."]);
  }

  welcome(name: string, company: string, email: string, temporaryPassword: string): EmailContent {
    return this.layout(
      `Welcome to ${company}`,
      [`Hi ${name},`, `Your account is ready. Sign in with ${email} and this temporary password: ${temporaryPassword}`, "You will be asked to choose your own password on first sign-in."],
      { label: "Sign in", href: "/login" },
    );
  }

  interviewInvite(input: { name: string; job: string; round: string; when: string; minutes: number; mode: string; where: string; forInterviewer: boolean }): EmailContent {
    const who = input.forInterviewer ? `You are interviewing ${input.name} for ${input.job}.` : `Hi ${input.name}, thank you for applying for ${input.job}.`;
    return this.layout(
      `Interview scheduled: ${input.job} (${input.round})`,
      [who, `When: ${input.when} (${input.minutes} minutes)`, `How: ${input.mode}${input.where ? ` · ${input.where}` : ""}`],
      input.forInterviewer ? { label: "Open candidate", href: "/app/recruitment" } : undefined,
    );
  }

  applicationReceived(name: string, job: string, company: string): EmailContent {
    return this.layout(`Application received: ${job}`, [`Hi ${name},`, `Thank you for applying to ${company}. The hiring team will review your application and get back to you.`]);
  }
}
