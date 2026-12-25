import { generateVAPIDKeys } from 'web-push';

/** Prints the pair of settings that lets this server tell phones about new work. Run it once for an installation. */
const { publicKey, privateKey } = generateVAPIDKeys();
console.log(`CRM_VAPID_PUBLIC_KEY=${publicKey}\nCRM_VAPID_PRIVATE_KEY=${privateKey}`);
