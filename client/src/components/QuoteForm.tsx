import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import {
  services,
  crisis,
  questions,
  quoteSchema,
  required,
  fields,
  windows,
} from "@shared/royalQuotes";

const input =
  "mt-2 w-full min-w-0 rounded border border-[#665b74] bg-[#100c19] p-3 text-base text-white focus:outline-2 focus:outline-amber-300";
const gold =
  "w-full rounded bg-[#e3bf70] px-4 py-3 font-semibold text-[#171020] disabled:opacity-60";
const booking =
  "https://api.leadconnectorhq.com/widget/booking/LwJGuqGlKmCfvRlfQj4p";
export default function QuoteForm() {
  const [service, setService] = useState("other"),
    [choices, setChoices] = useState<string[]>([]),
    [channel, setChannel] = useState<"Email" | "Phone">("Email"),
    [error, setError] = useState(""),
    [receipt, setReceipt] = useState(""),
    [review, setReview] = useState(false);
  const attempt = useRef({ body: "", id: "" }),
    busy = useRef(false),
    select = useRef<HTMLSelectElement>(null);
  const submit = trpc.quote.useMutation();
  function change(key: string) {
    if (busy.current) return;
    setService(key);
    setChoices([]);
    setError("");
    setReceipt("");
    setReview(false);
  }
  useEffect(() => {
    function pick(e: Event) {
      const key = Object.keys(services).find(
        (k) => services[k].title === (e as CustomEvent).detail,
      );
      if (key) {
        change(key);
        requestAnimationFrame(() =>
          select.current?.focus({ preventScroll: true }),
        );
      }
    }
    window.addEventListener("royal-quote", pick);
    return () => window.removeEventListener("royal-quote", pick);
  }, []);
  const support = service === "counseling",
    general = service === "other",
    urgent = choices.includes(crisis);
  const label = support
    ? "Request a private callback"
    : general
      ? "Send a message"
      : "Request a quote";
  if (receipt)
    return (
      <div role="status" className="space-y-4 text-white">
        <h3 className="text-2xl">Request received</h3>
        <p className="break-all">Reference {receipt}</p>
        <p>
          Our team will follow up using your selected contact method. Pricing
          and appointments are confirmed separately.
        </p>
        {!support && (
          <a className="block underline" href={booking}>
            Book a free 30-minute consultation
          </a>
        )}
        <button
          className={gold}
          onClick={() => {
            attempt.current = { id: "", body: "" };
            change("other");
          }}
        >
          Start another request
        </button>
      </div>
    );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (urgent || busy.current) return;
        const form = new FormData(e.currentTarget),
          get = (k: string) => String(form.get(k) || "").trim();
        const data = {
          name: get("name"),
          reply: get("reply"),
          channel,
          service,
          choices,
          answers: fields(service).map((_, i) => get("a" + i)),
          website: get("website"),
          consent: form.has("consent"),
        };
        const body = JSON.stringify(data);
        if (body !== attempt.current.body)
          attempt.current = { body, id: crypto.randomUUID() };
        const parsed = quoteSchema.safeParse({
          ...data,
          id: attempt.current.id,
        });
        if (!parsed.success) {
          setError(parsed.error.issues[0].message);
          return;
        }
        setError("");
        if (!review) {
          setReview(true);
          return;
        }
        busy.current = true;
        try {
          const result = await submit.mutateAsync(parsed.data);
          setReceipt(result.id);
        } catch {
          setError(
            "We could not confirm delivery. Retry unchanged or call 210-859-6838 with reference " +
              attempt.current.id +
              ".",
          );
        } finally {
          busy.current = false;
        }
      }}
    >
      <fieldset
        disabled={submit.isPending}
        className="flex min-w-0 flex-col gap-5 text-[#eee9f3]"
        onChange={() => {
          setReview(false);
          setError("");
        }}
      >
        <legend className="mb-4 text-2xl text-[#e3bf70]">{label}</legend>
        <label>
          Service
          <select
            ref={select}
            className={input}
            value={service}
            onChange={(e) => change(e.target.value)}
          >
            {Object.entries(services).map(([key, s]) => (
              <option value={key} key={key}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        {!general && (
          <fieldset className="grid gap-2">
            <legend className="mb-2">
              What do you need? Select all that apply *
            </legend>
            {services[service].options.map((x) => (
              <label
                key={x}
                className="flex cursor-pointer items-center gap-3 rounded border border-white/20 p-3"
              >
                <input
                  type="checkbox"
                  checked={choices.includes(x)}
                  onChange={(e) =>
                    setChoices(
                      e.target.checked
                        ? x === crisis
                          ? [x]
                          : [...choices.filter((c) => c !== crisis), x]
                        : choices.filter((c) => c !== x),
                    )
                  }
                />
                {x}
              </label>
            ))}
          </fieldset>
        )}
        {urgent ? (
          <div role="alert" className="space-y-3">
            <h3 className="text-xl">Get help now</h3>
            <p>
              This form is not monitored for emergencies. In the US, call or
              text{" "}
              <a className="underline" href="tel:988">
                988
              </a>{" "}
              for immediate crisis support. For immediate danger call{" "}
              <a className="underline" href="tel:911">
                911
              </a>
              .
            </p>
            <a className="underline" href="https://988lifeline.org/">
              Chat with 988 Lifeline
            </a>
          </div>
        ) : (
          <>
            <p className="text-sm">
              {support
                ? "For scheduling only. Please keep personal health details private."
                : service === "bodyrepair"
                  ? "An inspection is needed before a final price."
                  : "We’ll review your request before confirming scope or price."}{" "}
              * Required
            </p>
            <div className="grid gap-4" key={service}>
              {fields(service).map((q, i) => (
                <label key={q}>
                  {q}
                  {required(service, i) ? " *" : " (optional)"}
                  {support ? (
                    <select name="a0" className={input} required>
                      <option value="">Choose a window</option>
                      {windows.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  ) : (
                    <textarea
                      rows={
                        general || i >= questions[service].length + 1 ? 3 : 1
                      }
                      name={"a" + i}
                      className={input}
                      required={required(service, i)}
                      maxLength={350}
                    />
                  )}
                </label>
              ))}
            </div>
            <label>
              Full name *
              <input
                className={input}
                name="name"
                autoComplete="name"
                minLength={2}
                maxLength={90}
                required
              />
            </label>
            <label>
              Reply by
              <select
                className={input}
                value={channel}
                onChange={(e) =>
                  setChannel(e.target.value === "Email" ? "Email" : "Phone")
                }
              >
                <option>Email</option>
                <option value="Phone">Phone call</option>
              </select>
            </label>
            <label>
              {channel === "Email" ? "Email address" : "US phone number"} *
              <input
                key={channel}
                className={input}
                name="reply"
                type={channel === "Email" ? "email" : "tel"}
                required
                maxLength={150}
              />
            </label>
            <input name="website" hidden tabIndex={-1} autoComplete="off" />
            <label>
              <input
                name="consent"
                type="checkbox"
                required
                key={channel + service}
              />{" "}
              I agree to a reply by{" "}
              {channel === "Email" ? "email" : "phone call"} about this request.
              *
            </label>
            <p className="text-sm">
              Please omit private medical, account and payment details.{" "}
              <a
                href="/privacy"
                className="underline"
                target="_blank"
                rel="noreferrer"
              >
                Privacy
              </a>{" "}
              ·{" "}
              <a
                href="/terms#terms"
                className="underline"
                target="_blank"
                rel="noreferrer"
              >
                Terms
              </a>
            </p>
            {review && (
              <p role="status" className="rounded border border-[#e3bf70] p-3">
                {services[service].title} · {choices.join(", ")} · {channel}.
                Review your answers above and confirm to send. No payment is
                due.
              </p>
            )}
            {error && (
              <p role="alert" className="break-words text-amber-200">
                {error}
              </p>
            )}
            <button type="submit" className={gold}>
              {submit.isPending
                ? "Sending…"
                : review
                  ? "Confirm and send"
                  : "Review request"}
            </button>
          </>
        )}
      </fieldset>
    </form>
  );
}
