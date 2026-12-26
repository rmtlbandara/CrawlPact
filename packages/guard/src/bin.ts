import { run } from "./cli";

process.exitCode = await run(process.argv.slice(2), {
  env: process.env,
  // eslint-disable-next-line no-console
  out: (line) => console.log(line),
});
