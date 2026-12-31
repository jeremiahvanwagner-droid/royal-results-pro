import { transform } from "esbuild";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
const root = await mkdtemp(join(tmpdir(), "rr-test-"));
const original = globalThis.fetch;
try {
  const { createRequire } = await import("node:module");
  const req = createRequire(import.meta.url);
  async function compile(file, shared) {
    const result = await transform(await readFile(file, "utf8"), {
      loader: "ts",
      format: "cjs",
    });
    const mod = { exports: {} };
    new Function("require", "module", "exports", result.code)(
      (p) => (p === "../shared/royalQuotes" ? shared : req(p)),
      mod,
      mod.exports,
    );
    return mod.exports;
  }
  const shared = await compile("shared/royalQuotes.ts");
  const { sendQuote, limit } = await compile("server/royalQuotes.ts", shared);
  const { fields, services, crisis, quoteSchema, windows } = shared;
  process.env.GHL_API_KEY = "synthetic";
  process.env.RR_QUOTE_DIR = root;
  let calls = [],
    failure = 0;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (body.firstName === "Fallback" && body.customFields)
      return new Response("{}", { status: 422 });
    if (failure && url.endsWith("opportunities/"))
      return new Response("{}", { status: failure });
    return Response.json(
      url.endsWith("upsert")
        ? { contact: { id: "test" } }
        : url.endsWith("notes")
          ? { note: { id: "note" } }
          : { opportunity: { id: "job" } },
    );
  };
  function make(service, choice) {
    return {
      id: randomUUID(),
      name: "Test Only",
      service,
      choices: choice ? [choice] : [],
      answers: fields(service).map(() =>
        service === "counseling" ? windows[0] : "Example",
      ),
      reply: "test@example.com",
      channel: "Email",
      website: "",
      consent: true,
    };
  }
  let n = 0;
  for (const [k, s] of Object.entries(services)) {
    for (const x of s.options.length ? s.options : [null]) {
      const q = make(k, x);
      calls = [];
      if (x === crisis) {
        await assert.rejects(sendQuote(q));
        assert.equal(calls.length, 0);
        continue;
      }
      await sendQuote(q);
      await sendQuote(q);
      assert.equal(
        calls.filter((c) => c.url.endsWith("opportunities/")).length,
        1,
      );
      assert.equal(calls.filter((c) => c.url.endsWith("/notes")).length, 1);
      assert.equal(calls[0].body.locationId, "wjcXAv9khoXK0UfiGxEp");
      assert.ok(
        calls
          .find((c) => c.url.endsWith("opportunities/"))
          .body.name.includes(q.id),
      );
      if (k === "counseling") assert.ok(!JSON.stringify(calls).includes(x));
      else if (x) assert.ok(calls.at(-1).body.body.includes(x));
      assert.ok(
        !(await readFile(join(root, q.id + ".json"), "utf8")).includes(q.reply),
      );
      n++;
    }
  }
  assert.equal(n, 24);
  const q = make("events", "Private Galas");
  for (const patch of [
    { consent: false },
    { website: "spam" },
    { service: "toString" },
    { answers: [] },
    { choices: ["Dent Removal"] },
    { reply: "abc" },
  ])
    assert.equal(quoteSchema.safeParse({ ...q, ...patch }).success, false);
  q.channel = "Phone";
  q.reply = "(210) 555-0123";
  calls = [];
  failure = 422;
  await assert.rejects(sendQuote(q));
  assert.equal(calls[0].body.phone, "+12105550123");
  assert.equal(
    calls[0].body.customFields.find((x) => x.key === "preferred_contact_method")
      .field_value,
    "Phone call",
  );
  failure = 0;
  await sendQuote(q);
  assert.equal(calls.filter((c) => c.url.endsWith("upsert")).length, 1);
  await assert.rejects(sendQuote({ ...q, name: "Changed" }));
  calls = [];
  failure = 503;
  q.id = randomUUID();
  await assert.rejects(sendQuote(q));
  await assert.rejects(sendQuote(q));
  assert.equal(calls.filter((c) => c.url.endsWith("opportunities/")).length, 1);
  failure = 0;
  calls = [];
  await sendQuote({
    ...make("webdev", "Custom Design"),
    name: "Fallback Test",
  });
  assert.equal(calls.filter((c) => c.url.endsWith("upsert")).length, 2);
  assert.equal(calls[1].body.customFields, undefined);
  assert.ok(calls.at(-1).body.body.includes("Custom Design"));
  for (let i = 0; i < 12; i++) limit("test");
  assert.throws(() => limit("test"));
  console.log(
    "PASS 23 service choices, crisis diversion, general inquiry, validation, phone, redaction, replay, failure recovery, ambiguous delivery and rate limit",
  );
} finally {
  globalThis.fetch = original;
  await rm(root, { recursive: true, force: true });
}
