import { createTransport, Transporter } from "nodemailer";
import { getMailSettings } from "../utils/config";
import { logger } from "../utils/logger";

export interface Email {
  id: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

let transport: { mailer: Transporter; from: string } | undefined;

export const connectMailer = (): void => {
  const settings = getMailSettings();
  if (!settings) {
    logger.info("SMTP_URL is not set; emails are off");
    return;
  }
  const mailer = createTransport({
    url: settings.url, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
  });
  transport = { mailer, from: settings.from };
};

export const isMailEnabled = (): boolean => transport !== undefined;

export const sendEmail = async ({ id, ...email }: Email): Promise<void> => {
  if (!transport) throw new Error("Email is not configured");
  await transport.mailer.sendMail({ ...email, from: transport.from, messageId: `<${id}@munchmap>` });
};
