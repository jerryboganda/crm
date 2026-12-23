import Stripe from 'stripe';
import { stripeSettings } from '../config.ts';
import { ClientError } from '../http.ts';

/** The account that collects what businesses pay for this service. No business's own payment account is ever used here. */
export function stripeClient() {
  const settings = stripeSettings();
  if (!settings) throw new ClientError(409, 'billingOff');
  const local = settings.api && new URL(settings.api);
  return new Stripe(settings.key, {
    timeout: 20_000,
    maxNetworkRetries: 2,
    telemetry: false,
    ...(local && { protocol: 'http', host: local.hostname, port: local.port }),
  });
}

/** Turns an answer the owner can act on into a reason. Anything else stays a fault. */
export async function asking<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Stripe.errors.StripeCardError) throw new ClientError(409, 'cardDeclined');
    if (
      error instanceof Stripe.errors.StripeConnectionError ||
      error instanceof Stripe.errors.StripeAPIError ||
      error instanceof Stripe.errors.StripeRateLimitError
    )
      throw new ClientError(503, 'billingUnavailable');
    throw error;
  }
}

/** Refuses an event that this account did not sign, or that belongs to the other of test and live mode. */
export function readEvent(raw: string, signature: string) {
  const settings = stripeSettings();
  if (!settings) throw new ClientError(404, 'missing');
  let event: Stripe.Event;
  try {
    event = stripeClient().webhooks.constructEvent(raw, signature, settings.secret);
  } catch {
    throw new ClientError(401, 'signature');
  }
  if (event.livemode !== settings.live) throw new ClientError(409, 'wrongMode');
  return event;
}

export const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : (value?.id ?? null);
