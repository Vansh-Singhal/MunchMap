import { PaymentProvider } from "../types/provider";
import { getProviderName } from "../utils/config";
import { createRazorpayProvider } from "./razorpay";
import { createSandboxProvider } from "./sandbox";

let provider: PaymentProvider | undefined;

export const getProvider = (): PaymentProvider =>
  provider ??= getProviderName() === "razorpay" ? createRazorpayProvider() : createSandboxProvider();
