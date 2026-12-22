import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTransport, type Transporter } from 'nodemailer';
import { isProduction, mailUrl } from './config.ts';
import { PermanentFailure } from './jobs.ts';

type Copy = { subject: string; en: string; ar: string };
const copy = {
  'verify-email': () => ({
    subject: 'Confirm your email · تأكيد البريد الإلكتروني',
    en: 'Open this link to confirm your email address and finish creating your account:',
    ar: 'افتح هذا الرابط لتأكيد بريدك الإلكتروني وإكمال إنشاء حسابك:',
  }),
  'reset-password': () => ({
    subject: 'Choose a new password · اختيار كلمة مرور جديدة',
    en: 'Open this link to choose a new password. If you did not ask for it, ignore this email:',
    ar: 'افتح هذا الرابط لاختيار كلمة مرور جديدة. إذا لم تطلب ذلك فتجاهل هذه الرسالة:',
  }),
  invitation: (business: string) => ({
    subject: `Join ${business} · الانضمام إلى ${business}`,
    en: `${business} invited you to their customer inbox. The link works for 48 hours. Open it and sign in with this email address:`,
    ar: `دعاك فريق ${business} إلى صندوق رسائل العملاء. الرابط صالح لمدة 48 ساعة. افتحه وسجّل الدخول بهذا البريد الإلكتروني:`,
  }),
  'authenticator-removed': () => ({
    subject: 'Your authenticator was removed · تمت إزالة تطبيق المصادقة',
    en: 'The authenticator on your account was removed and your other sessions were signed out. Sign in to set up a new one. If you did not expect this, choose a new password now:',
    ar: 'أزيل تطبيق المصادقة من حسابك وانتهت جلساتك الأخرى. سجّل الدخول لإعداد تطبيق جديد. إذا لم تكن تتوقع ذلك فاختر كلمة مرور جديدة الآن:',
  }),
  'authenticator-reset': () => ({
    subject: 'Did you lose your authenticator? · هل فقدت تطبيق المصادقة؟',
    en: 'Someone told us you lost your authenticator. We will remove it from your account in 24 hours. If you still have it, open this link and keep it:',
    ar: 'أبلغنا شخص بأنك فقدت تطبيق المصادقة. سنزيله من حسابك بعد 24 ساعة. إذا كان لا يزال معك فافتح هذا الرابط للاحتفاظ به:',
  }),
  'support-request': (business: string) => ({
    subject: `Support asks to look at ${business} · طلب دعم للاطلاع على ${business}`,
    en: `Our support team asks for permission to look at ${business}. Nobody gets in until you approve. See the reason and decide here:`,
    ar: `يطلب فريق الدعم الإذن بالاطلاع على ${business}. لن يدخل أحد قبل موافقتك. اطلع على السبب وقرر من هنا:`,
  }),
  'owner-approved': () => ({
    subject: 'You can create your business · يمكنك إنشاء نشاطك',
    en: 'Your request to start a business was approved. Within 14 days, create an account with this email address here:',
    ar: 'تمت الموافقة على طلبك لبدء نشاط تجاري. أنشئ حسابًا بهذا البريد الإلكتروني خلال 14 يومًا من هنا:',
  }),
} satisfies Record<string, (business: string) => Copy>;
export type MailPurpose = keyof typeof copy;

let transport: Transporter | undefined;
function smtp() {
  const url = mailUrl(process.env.CRM_SMTP_URL ?? '');
  return (transport ??= createTransport({
    url: url.href,
    requireTLS: url.protocol === 'smtp:' && url.hostname !== '127.0.0.1',
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  }));
}

const oneLine = (text: string) => text.replace(/[\p{C}\s]+/gu, ' ').trim();

/** Only the display name changes, because the mail domain is authorised for one address. */
function senderOf(configured: string, name: string) {
  const [, own = '', address = configured] = configured.match(/^(.*?)\s*<([^>]+)>$/) ?? [];
  return { name: name || own.replaceAll('"', ''), address };
}

/** Answers whether the message left this app. The local demo writes a file, or nothing at all. */
export async function sendMail(
  purpose: MailPurpose,
  to: string,
  url: string,
  business = '',
  sender = business,
) {
  const { subject, en, ar } = copy[purpose](oneLine(business));
  const from = senderOf(process.env.CRM_MAIL_FROM ?? '', oneLine(sender));
  if (isProduction()) {
    try {
      await smtp().sendMail({
        from,
        to,
        subject,
        text: `${en}\n${url}\n\n${ar}\n${url}\n`,
      });
    } catch (error) {
      const { responseCode } = error as { responseCode?: number };
      if (responseCode && responseCode >= 550 && responseCode < 554)
        throw new PermanentFailure('The mail server refused this address');
      throw new Error('The mail server did not accept the message', {
        cause: error,
      });
    }
    return true;
  }
  const directory = process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  if (!directory || !to.toLowerCase().endsWith('.test')) return false;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(
    join(directory, `${crypto.randomUUID()}.json`),
    JSON.stringify({ purpose, to, url, subject, sender: from.name }),
    { flag: 'wx', mode: 0o600 },
  );
  return true;
}
