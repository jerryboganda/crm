import Workspace from './workspace';

export const dynamic = 'force-dynamic';

export default function Home() {
  return <Workspace emailRecovery={!!process.env.CRM_LOCAL_AUTH_MAIL_DIR} />;
}
