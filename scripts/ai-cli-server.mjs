import { helperConfig, startHelperServer } from '../src/ai/cli/helper.ts';

const port = Number(process.env.CRM_AI_CLI_PORT ?? 4100);
const server = await startHelperServer(helperConfig(), Number.isFinite(port) ? port : 4100);
console.log(`AI CLI helper ready on ${port}`);

const stop = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
