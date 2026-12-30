import NotificationDB from "../models/Notification";
import { isMailEnabled, sendEmail } from "../config/mailer";
import { emailContent } from "./emailContent";
import { fetchAccount } from "./recipients";
import { errorName, logger } from "./logger";

const SEND_INTERVAL_MS = 5000;
const claimMs = 2 * 60 * 1000;
const usefulMs = 60 * 60 * 1000;

const isRefused = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "EENVELOPE" &&
  !("responseCode" in error && typeof error.responseCode === "number" && error.responseCode < 500);

const claimEmail = () => NotificationDB.findOneAndUpdate(
  { "email.status": "pending", "email.nextAttemptAt": { $lte: new Date() } },
  { $set: { "email.nextAttemptAt": new Date(Date.now() + claimMs) }, $inc: { "email.attempts": 1 } },
  { sort: { "email.nextAttemptAt": 1 }, returnDocument: "after", timestamps: false }
).select("+user +email +occurredAt");

const sendDueEmails = async (): Promise<void> => {
  for (;;) {
    const due = await claimEmail();
    if (!due) return;
    const finish = (status: "sent" | "skipped" | "failed") => NotificationDB.updateOne({ _id: due._id },
      { $set: { "email.status": status }, $unset: { "email.nextAttemptAt": 1 } }, { timestamps: false });
    const { attempts } = due.email;
    if (Date.now() - due.occurredAt.getTime() > usefulMs) {
      await finish(attempts > 1 ? "failed" : "skipped");
      continue;
    }
    try {
      const account = await fetchAccount(due.user.toString());
      if (account) await sendEmail({ id: due.id, to: account.email, ...emailContent(account.name, due.title, due.body) });
      await finish(account ? "sent" : "skipped");
      logger.info({ notificationId: due.id }, account ? "Email sent" : "Email skipped");
    } catch (error: unknown) {
      logger.error({ reason: errorName(error) }, "Email could not be sent");
      if (isRefused(error)) {
        await finish("failed");
        continue;
      }
      const delay = Math.min(15 * 1000 * 2 ** (attempts - 1), 10 * 60 * 1000);
      await NotificationDB.updateOne({ _id: due._id },
        { $set: { "email.nextAttemptAt": new Date(Date.now() + delay) } }, { timestamps: false });
    }
  }
};

let sending: Promise<void> | undefined;

export const sendEmails = (): Promise<void> => {
  if (!isMailEnabled()) return Promise.resolve();
  sending ??= sendDueEmails()
    .catch((error: unknown) => {
      logger.error({ reason: errorName(error) }, "Emails delayed");
    })
    .finally(() => { sending = undefined; });
  return sending;
};

export const startEmailSender = (): NodeJS.Timeout => setInterval(() => void sendEmails(), SEND_INTERVAL_MS);
