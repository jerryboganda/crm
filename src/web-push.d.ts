/** The part of the library this app uses. It writes and signs a request, and the app sends it. */
declare module 'web-push' {
  type Request = {
    endpoint: string;
    method: 'POST';
    headers: Record<string, string | number>;
    body: Buffer;
  };
  type Options = {
    vapidDetails: { subject: string; publicKey: string; privateKey: string };
    TTL: number;
    urgency: 'very-low' | 'low' | 'normal' | 'high';
    /** At most 32 letters that are safe in an address. A newer message on it replaces one still waiting. */
    topic: string;
  };
  export function generateRequestDetails(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: Options,
  ): Request;
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
}
