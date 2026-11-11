export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Sends one email. Implementations: console (dev), memory (tests), SES (production, to fill in). */
export interface Mailer {
  readonly name: string;
  send(message: MailMessage): Promise<void>;
}

export class MailerNotConfiguredError extends Error {
  constructor(provider: string, missing: string) {
    super(`${provider} email is not configured yet: ${missing}`);
    this.name = "MailerNotConfiguredError";
  }
}

/**
 * Development mailer: prints each email (with its links) to the server log
 * and keeps the latest ones in memory, served by GET /api/v1/system/outbox
 * outside production so you can click reset links without a mail account.
 */
export class ConsoleMailer implements Mailer {
  readonly name = "console";
  readonly recent: (MailMessage & { at: string })[] = [];

  async send(message: MailMessage): Promise<void> {
    this.recent.unshift({ ...message, at: new Date().toISOString() });
    this.recent.length = Math.min(this.recent.length, 50);
    console.info(`\n[mail] To: ${message.to}\n[mail] Subject: ${message.subject}\n${message.text}\n`);
  }
}

/** Collects emails for assertions in tests. */
export class MemoryMailer implements Mailer {
  readonly name = "memory";
  readonly sent: MailMessage[] = [];
  failNext = false;

  async send(message: MailMessage): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("Simulated mail failure");
    }
    this.sent.push(message);
  }
}

export interface SesConfig {
  region?: string;
  /** Verified sender, e.g. "Peoplix <no-reply@yourdomain.com>". */
  from?: string;
  replyTo?: string;
}

/**
 * Amazon SES. Ready to fill in once the AWS account and a verified domain exist:
 *
 *   1. npm i @aws-sdk/client-sesv2
 *   2. Set EMAIL_PROVIDER=ses, AWS_REGION, EMAIL_FROM and credentials.
 *   3. Replace the body of send() with:
 *
 *        const ses = new SESv2Client({ region: this.config.region });
 *        await ses.send(new SendEmailCommand({
 *          FromEmailAddress: this.config.from,
 *          Destination: { ToAddresses: [message.to] },
 *          ReplyToAddresses: this.config.replyTo ? [this.config.replyTo] : undefined,
 *          Content: { Simple: {
 *            Subject: { Data: message.subject },
 *            Body: { Text: { Data: message.text }, Html: { Data: message.html } },
 *          } },
 *        }));
 *
 * Any other provider (SendGrid, Postmark, Resend, SMTP) is one more class
 * implementing Mailer plus a line in MailerFactory.
 */
export class SesMailer implements Mailer {
  readonly name = "ses";

  constructor(private readonly config: SesConfig) {}

  async send(message: MailMessage): Promise<void> {
    void message;
    if (!this.config.region || !this.config.from) throw new MailerNotConfiguredError("SES", "set AWS_REGION and EMAIL_FROM");
    throw new MailerNotConfiguredError("SES", "install @aws-sdk/client-sesv2 and implement SesMailer.send");
  }
}

/** EMAIL_PROVIDER=ses → SesMailer; memory → MemoryMailer; otherwise the console mailer. */
export class MailerFactory {
  static fromEnv(env: NodeJS.ProcessEnv = process.env): Mailer {
    if (env.EMAIL_PROVIDER === "ses") return new SesMailer({ region: env.AWS_REGION, from: env.EMAIL_FROM, replyTo: env.EMAIL_REPLY_TO });
    if (env.EMAIL_PROVIDER === "memory") return new MemoryMailer();
    return new ConsoleMailer();
  }
}
