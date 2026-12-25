import { keepInstallOffer } from './app/ui/install';
import { leavingPage } from './app/ui/leaving';

keepInstallOffer();

export const onRouterTransitionStart = (url: string) =>
  window.dispatchEvent(new CustomEvent(leavingPage, { detail: url }));
