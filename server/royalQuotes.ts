import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rmdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  quoteSchema,
  services,
  fields,
  type Quote,
} from "../shared/royalQuotes";
const locationId = "wjcXAv9khoXK0UfiGxEp",
  pipelineId = "D5SnCHMSRiFE4vXI0DXn",
  pipelineStageId = "1b58b7b7-03fa-4189-8ba9-a190c74a091b";
const hits = new Map<string, number[]>();
export function limit(ip: string) {
  const now = Date.now();
  if (hits.size > 5000)
    for (const k of Array.from(hits.keys()))
      if (!hits.get(k)?.some((t) => now - t < 60000)) hits.delete(k);
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= 12 || hits.size > 10000)
    throw Error("Please try again later");
  hits.set(ip, [...recent, now]);
}
type State = {
  digest: string;
  created: string;
  contact?: string;
  opportunity?: string;
  tagged?: boolean;
  pending?: string;
  done?: boolean;
  request?: Quote;
};
const running = new Set<string>();
export async function sendQuote(input: Quote) {
  const q = quoteSchema.parse(input);
  const token = process.env.GHL_API_KEY?.trim()
    .replace(/^(['"])(.*)\1$/, "$2")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!token) throw Error("Intake unavailable");
  const root =
    process.env.RR_QUOTE_DIR || join(homedir(), ".royal-results", "requests");
  const file = join(root, q.id + ".json");
  const digest = createHash("sha256").update(JSON.stringify(q)).digest("hex");
  if (running.has(q.id)) throw Error("Processing");
  running.add(q.id);
  let locked = false;
  try {
    await mkdir(root, { recursive: true, mode: 0o700 });
    await mkdir(file + ".lock", { mode: 0o700 });
    locked = true;
    let state: State = {
      digest,
      created: new Date().toISOString(),
      request: q,
    };
    try {
      await writeFile(file, JSON.stringify(state), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      state = JSON.parse(await readFile(file, "utf8"));
    }
    if (state.digest !== digest) throw Error("New request required");
    if (state.done) return { id: q.id };
    if (state.pending) throw Error("Manual reconciliation required");
    const save = async () => {
      const tmp = file + "." + randomUUID();
      await writeFile(tmp, JSON.stringify(state), { mode: 0o600, flush: true });
      await rename(tmp, file);
    };
    const post = async (
      path: string,
      payload: object,
      step: string,
    ): Promise<{
      success?: boolean;
      id?: string;
      contact?: { id: string; locationId?: string };
      opportunity?: { id: string };
      note?: { id: string };
    }> => {
      state.pending = step;
      await save();
      const r = await fetch("https://services.leadconnectorhq.com/" + path, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          Version: "2021-07-28",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) {
        // Only report the stage, status, and internal reference. Never log CRM response bodies.
        console.error("RR delivery", q.id, step, r.status);
        if ([400, 401, 403, 404, 422, 429].includes(r.status)) {
          delete state.pending;
          await save();
        }
        if (
          step === "contact" &&
          [400, 422].includes(r.status) &&
          "customFields" in payload
        ) {
          const { customFields: _fields, ...basic } = payload;
          return post("contacts/upsert", basic, "basic-contact");
        }
        throw Error("Delivery failed");
      }
      const result = await r.json();
      if (result.success === false) throw Error("Rejected");
      return result;
    };
    const privateCall = q.service === "counseling";
    const title = privateCall ? "Private callback" : services[q.service].title;
    const [firstName, ...rest] = q.name.split(/\s+/);
    const summary = [
      title,
      q.choices.join(", "),
      ...fields(q.service).map((f, i) =>
        q.answers[i] ? f + " — " + q.answers[i] : "",
      ),
    ]
      .filter(Boolean)
      .join("\n");
    const source = "Website Contact Form";
    if (!state.contact) {
      const reply =
        q.channel === "Email"
          ? { email: q.reply }
          : { phone: "+1" + q.reply.replace(/\D/g, "").slice(-10) };
      const c = await post(
        "contacts/upsert",
        {
          locationId,
          firstName,
          ...(rest.length ? { lastName: rest.join(" ") } : {}),
          ...reply,
          source,
          customFields: [
            { key: "lead_source_detail", field_value: "royalresults.pro" },
            {
              key: "preferred_contact_method",
              field_value: q.channel === "Phone" ? "Phone call" : "Email",
            },
            ...(privateCall
              ? []
              : [
                  { key: "service_interest", field_value: title },
                  {
                    key: "inquiry_message",
                    field_value: summary.slice(0, 500),
                  },
                ]),
          ],
        },
        "contact",
      );
      state.contact = c.contact?.id || c.id;
      if (
        !state.contact ||
        (c.contact?.locationId && c.contact.locationId !== locationId)
      )
        throw Error("Contact unavailable");
      delete state.pending;
      await save();
    }
    const contactId = state.contact;
    if (!state.opportunity) {
      const result = await post(
        "opportunities/",
        {
          locationId,
          pipelineId,
          pipelineStageId,
          contactId,
          name: title + " • " + q.id,
          status: "open",
          source,
        },
        "opportunity",
      );
      state.opportunity = result.opportunity?.id || result.id;
      if (!state.opportunity) throw Error("Opportunity unavailable");
      delete state.pending;
      await save();
    }
    if (!privateCall && !state.tagged) {
      await post(
        "contacts/" + encodeURIComponent(contactId) + "/tags",
        { tags: ["website-inquiry", q.service] },
        "tags",
      );
      state.tagged = true;
      delete state.pending;
      await save();
    }
    const note = await post(
      "contacts/" + encodeURIComponent(contactId) + "/notes",
      {
        body: [
          "Royal Results • " + q.id,
          "Opportunity " + state.opportunity,
          state.created,
          "Requested reply only • " + q.channel + " • " + q.reply,
          privateCall
            ? "Private callback • " + q.answers[0] + " • No sales follow-up"
            : summary,
        ].join("\n"),
      },
      "note",
    );
    if (!note.note?.id && !note.id && !note.success)
      throw Error("Note unavailable");
    state.done = true;
    delete state.request;
    delete state.pending;
    await save();
    return { id: q.id };
  } catch {
    console.error("Royal Results intake needs review", q.id);
    throw Error("Request unconfirmed");
  } finally {
    running.delete(q.id);
    if (locked) await rmdir(file + ".lock");
  }
}
