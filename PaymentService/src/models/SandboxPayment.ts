import { Schema, model } from "mongoose";

export interface SandboxPayment {
  providerOrderId: string;
  providerPaymentId: string;
  amountPaise: number;
  refundId?: string;
}

const SandboxPaymentSchema = new Schema<SandboxPayment>({
  providerOrderId: { type: String, required: true, index: true },
  providerPaymentId: { type: String, required: true, unique: true },
  amountPaise: { type: Number, required: true },
  refundId: { type: String },
}, { timestamps: true });

const SandboxPaymentDB = model<SandboxPayment>("SandboxPayment", SandboxPaymentSchema);
export default SandboxPaymentDB;
