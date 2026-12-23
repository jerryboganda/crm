import { leavingPage } from './app/ui/leaving';

export const onRouterTransitionStart = (url: string) =>
  window.dispatchEvent(new CustomEvent(leavingPage, { detail: url }));
