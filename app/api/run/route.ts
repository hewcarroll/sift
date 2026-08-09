/**
 * Thin wrapper over runPipeline. All the logic lives in lib/ so the CLI and this
 * route stay honest siblings rather than a UI with a script bolted on.
 *
 * No `runtime` or `dynamic` export: nodejs is the default in Next 16 and Edge is
 * deprecated, and POST handlers are never cached.
 */

import { decodeInput } from "@/lib/normalize";
import { runPipeline } from "@/lib/pipeline";

const MAX_INPUT_BYTES = 1_000_000;

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "expected multipart form data" }, { status: 400 });
  }

  const file = form.get("file");
  let input = "";

  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_INPUT_BYTES) {
      return Response.json(
        {
          error: `That file is ${Math.round(file.size / 1024)} KB. This demo caps input at ${
            MAX_INPUT_BYTES / 1000
          } KB — use the CLI for anything larger.`,
        },
        { status: 413 },
      );
    }
    // Not file.text(): that strips the BOM before we can report it.
    input = decodeInput(await file.arrayBuffer());
  } else {
    input = String(form.get("text") ?? "");
  }

  if (!input.trim()) {
    return Response.json(
      { error: "Choose a file or paste some data first." },
      { status: 400 },
    );
  }
  if (input.length > MAX_INPUT_BYTES) {
    return Response.json(
      { error: `Pasted input is over ${MAX_INPUT_BYTES / 1000} KB. Use the CLI instead.` },
      { status: 413 },
    );
  }

  const ask = String(form.get("ask") ?? "").trim();
  const { result, markdown } = await runPipeline(input, {
    profileId: String(form.get("profile") ?? "marine"),
    ask: ask || undefined,
    deliver: true,
  });

  return Response.json({ result, markdown });
}
