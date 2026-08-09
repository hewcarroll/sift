/**
 * CLI entry point — the same pipeline the web route calls.
 *
 *   npm run brief -- fixtures/messy-jobs.csv
 *   npm run brief -- fixtures/messy-jobs.csv --profile=generic
 *   npm run brief -- fixtures/messy-jobs.csv --ask="which customers came back twice?"
 *   npm run brief -- fixtures/messy-jobs.csv --deliver --json
 *
 * Its existence is the point: if the logic only worked behind a React form, it
 * would be married to the UI. It is not.
 */

import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { canWriteRunLog } from "../lib/config";
import { runPipeline } from "../lib/pipeline";

interface Args {
  file: string | null;
  profileId: string;
  ask: string | undefined;
  deliver: boolean;
  json: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    file: null,
    profileId: "marine",
    ask: undefined,
    deliver: false,
    json: false,
  };
  for (const raw of argv) {
    if (raw === "--deliver") args.deliver = true;
    else if (raw === "--json") args.json = true;
    else if (raw.startsWith("--profile=")) args.profileId = raw.slice("--profile=".length);
    else if (raw.startsWith("--ask=")) args.ask = raw.slice("--ask=".length);
    else if (!raw.startsWith("--")) args.file = raw;
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (!args.file) {
    console.error("usage: npm run brief -- <file.csv|file.txt> [--profile=id] [--ask=\"...\"] [--deliver] [--json]");
    process.exit(2);
  }

  let input: string;
  try {
    input = readFileSync(args.file, "utf8");
  } catch (error) {
    console.error(`could not read ${args.file}: ${error instanceof Error ? error.message : error}`);
    process.exit(2);
    return;
  }

  const { result, markdown } = await runPipeline(input, {
    profileId: args.profileId,
    ask: args.ask,
    deliver: args.deliver,
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(markdown);
    if (result.delivery.length > 0) {
      console.log("");
      console.log("## Delivery");
      console.log("");
      for (const d of result.delivery) {
        console.log(`- ${d.channel}: ${d.status} — ${d.detail}`);
      }
    }
  }

  // Local only: Vercel's filesystem is read-only outside /tmp, and /tmp does
  // not persist, so there is no run history in a deployment. Saying that out
  // loud is more useful than pretending otherwise.
  if (canWriteRunLog()) {
    try {
      appendFileSync(
        join(process.cwd(), "runs.jsonl"),
        JSON.stringify({
          at: new Date().toISOString(),
          file: args.file,
          profile: result.profileId,
          provider: result.provider,
          model: result.model,
          rowsParsed: result.facts.rowsParsed,
          rowsDropped: result.facts.rowsDropped,
          unverifiedFigures: result.unverifiedFigures.length,
          costUsd: result.cost?.usd ?? null,
          ms: result.ms,
        }) + "\n",
        "utf8",
      );
    } catch {
      // A missing run log is not worth failing a run over.
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
