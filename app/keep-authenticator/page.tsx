import { titled } from '../title';
import { KeepAuthenticator } from '../ui/security';

export const generateMetadata = titled('keepTitle');

export default function Page() {
  return <KeepAuthenticator />;
}
