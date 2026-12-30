export interface Capture {
  providerPaymentId: string;
  amountPaise: number;
}

export interface PaymentProvider {
  name: "sandbox" | "razorpay";
  publicKey: string;
  webhookSecret: string;
  createOrder: (amountPaise: number, paymentId: string) => Promise<string>;
  findCaptures: (providerOrderId: string) => Promise<Capture[]>;
  refund: (capture: Capture, idempotencyKey: string) => Promise<string>;
}

export class ProviderError extends Error {
  constructor(message: string, public readonly permanent = false) { super(message); }
}
