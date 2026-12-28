import Stripe from "stripe";
import { env } from "./env.js";
import { ApiError } from "../middleware/error.middleware.js";

let stripeInstance;

export function getStripe() {
  if (!stripeInstance) {
    if (!env.stripeSecretKey) {
      throw new ApiError(
        503,
        "Stripe payment service is not configured (STRIPE_SECRET_KEY missing).",
      );
    }
    stripeInstance = new Stripe(env.stripeSecretKey);
  }
  return stripeInstance;
}
