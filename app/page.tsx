import { isProduction, signupOpen, verifiesAccounts } from '../src/config';
import Workspace from './workspace';

export const dynamic = 'force-dynamic';

export default function Home() {
  return <Workspace emailRecovery={verifiesAccounts()} signupOpen={signupOpen()} demo={!isProduction()} />;
}
