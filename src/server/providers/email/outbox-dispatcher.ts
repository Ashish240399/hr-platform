import type { OutboxMessage } from "@/core/domain/types";
import type { ChangeSet, DatabaseDriver } from "../../db/database-driver";
import type { Mailer } from "./mailer";

const MAX_ATTEMPTS = 5;

/**
 * Transactional outbox: services queue emails in the same unit of work as
 * the data change, so an email is only sent if the change committed. Sent
 * messages are deleted (they may contain temporary passwords); failures are
 * kept and retried by `flushPending` (run from the daily cron).
 */
export class OutboxDispatcher {
  constructor(private readonly driver: DatabaseDriver, private readonly mailer: Mailer) {}

  get mailerName() {
    return this.mailer.name;
  }

  /** Sends what a just-committed change set queued. */
  async dispatch(changes: ChangeSet): Promise<void> {
    const queued = (changes.collections.outbox?.upserts ?? []).filter((m) => (m as OutboxMessage).status === "queued") as OutboxMessage[];
    await this.send(queued);
  }

  /** Retries queued or failed messages still under the attempt limit. */
  async flushPending(): Promise<number> {
    const snapshot = await this.driver.load();
    const pending = ((snapshot.collections.outbox ?? []) as OutboxMessage[]).filter((m) => m.status !== "sent" && m.attempts < MAX_ATTEMPTS);
    await this.send(pending);
    return pending.length;
  }

  private async send(messages: OutboxMessage[]): Promise<void> {
    if (!messages.length) return;
    const sent: string[] = [];
    const failed: OutboxMessage[] = [];
    for (const m of messages) {
      try {
        await this.mailer.send({ to: m.to, subject: m.subject, text: m.text, html: m.html });
        sent.push(m.id);
      } catch (e) {
        const attempts = m.attempts + 1;
        failed.push({ ...m, attempts, status: "failed", error: e instanceof Error ? e.message.slice(0, 300) : "Send failed" });
        console.error(`[mail] failed to send "${m.subject}" (attempt ${attempts}/${MAX_ATTEMPTS})`, e instanceof Error ? e.message : e);
      }
    }
    await this.driver.apply({ collections: { outbox: { upserts: failed, deletes: sent } }, meta: { set: {}, remove: [] } });
  }
}
