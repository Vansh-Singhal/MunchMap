import { Gauge } from "@prometheus-io/client";
import { isDatabaseReady } from "../config/dbconfig";
import PaymentDB from "../models/Payment";

export const reportPaymentsNeedingAttention = (): Gauge => new Gauge({
  name: "payments_needing_attention", help: "Payments with a wrong amount or a failed refund",
  async collect() {
    if (!await isDatabaseReady()) return;
    this.set(await PaymentDB.countDocuments({ $or: [{ status: "review" }, { "refunds.status": "failed" }] }));
  },
});
