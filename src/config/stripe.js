import Stripe from "stripe";
import { env } from "./env.js";

let stripeInstance;

export function getStripe() {
  if (!stripeInstance) {
    if (!env.stripeSecretKey) {
      throw new Error("STRIPE_SECRET_KEY is missing in server environment.");
    }
    stripeInstance = new Stripe(env.stripeSecretKey);
  }
  return stripeInstance;
}
