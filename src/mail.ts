import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTransport, type Transporter } from 'nodemailer';
import { isProduction, mailUrl } from './config';

type AccountMail = 'verify-email' | 'reset-password';

const copy: Record<AccountMail, { subject: string; en: string; ar: string }> = {
  'verify-email': {
    subject: 'Confirm your email · تأكيد البريد الإلكتروني',
    en: 'Open this link to confirm your email address and finish creating your account:',
    ar: 'افتح هذا الرابط لتأكيد بريدك الإلكتروني وإكمال إنشاء حسابك:',
  },
  'reset-password': {
    subject: 'Choose a new password · اختيار كلمة مرور جديدة',
    en: 'Open this link to choose a new password. If you did not ask for it, ignore this email:',
    ar: 'افتح هذا الرابط لاختيار كلمة مرور جديدة. إذا لم تطلب ذلك فتجاهل هذه الرسالة:',
  },
};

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

export async function sendAccountMail(purpose: AccountMail, to: string, url: string) {
  if (isProduction()) {
    const { subject, en, ar } = copy[purpose];
    await smtp().sendMail({
      from: process.env.CRM_MAIL_FROM,
      to,
      subject,
      text: `${en}\n${url}\n\n${ar}\n${url}\n`,
    });
    return;
  }
  const directory = process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  if (!directory || !to.toLowerCase().endsWith('.test')) return;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(join(directory, `${crypto.randomUUID()}.json`), JSON.stringify({ purpose, to, url }), {
    flag: 'wx',
    mode: 0o600,
  });
}
