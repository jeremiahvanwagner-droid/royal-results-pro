import { z } from "zod";
export const services: Record<string, { title: string; options: string[] }> = {
  counseling: {
    title: "Counseling",
    options: [
      "Individual Sessions",
      "Group Therapy",
      "Crisis Support",
      "Life Coaching",
    ],
  },
  mentorship: {
    title: "Mentorship",
    options: [
      "1-on-1 Mentoring",
      "Career Planning",
      "Leadership Training",
      "Goal Setting",
    ],
  },
  events: {
    title: "Event Set-Up",
    options: [
      "Corporate Events",
      "Private Galas",
      "Community Events",
      "Full Logistics",
    ],
  },
  detailing: {
    title: "Car Detailing",
    options: [
      "Interior Detailing",
      "Exterior Polish",
      "Paint Protection",
      "Ceramic Coating",
    ],
  },
  bodyrepair: {
    title: "Car Body Repair",
    options: [
      "Dent Removal",
      "Collision Repair",
      "Paint Matching",
      "Frame Straightening",
    ],
  },
  webdev: {
    title: "Website Development",
    options: [
      "Custom Design",
      "E-Commerce",
      "SEO Optimization",
      "Mobile-First",
    ],
  },
  other: { title: "Other / General Inquiry", options: [] },
};
export const crisis = "Crisis Support";
export const questions: Record<string, string[]> = {
  counseling: ["Best callback window"],
  mentorship: [
    "Main goal",
    "Individual or team and group size",
    "Preferred frequency",
    "Remote or in person",
    "Desired start",
  ],
  events: [
    "Event date or possible dates",
    "Venue and ZIP",
    "Estimated guests",
    "Access, setup and teardown windows",
    "Décor, rentals and vendor needs",
  ],
  detailing: [
    "Vehicle year, make and model",
    "Size and condition",
    "Service location or ZIP",
    "Preferred date",
    "Finish or protection goals",
  ],
  bodyrepair: [
    "Vehicle year, make and model",
    "Damaged areas",
    "Location or ZIP",
    "Transport needs",
    "Insurance involvement and inspection timing",
  ],
  webdev: [
    "Business goal",
    "Pages, products or catalog size",
    "Integrations and content available",
    "Current website if any",
    "Target launch date",
  ],
  other: ["How can we help?"],
};
export const windows = [
  "Weekday morning",
  "Weekday afternoon",
  "Any business hour",
];
export const fields = (s: string) =>
  s === "other" || s === "counseling"
    ? questions[s]
    : [...questions[s], "Budget range", "Additional information"];
export const required = (s: string, i: number) =>
  i === 0 ||
  (s === "events" && i < 3) ||
  (["detailing", "bodyrepair"].includes(s) && i < 3);
export const quoteSchema = z
  .strictObject({
    id: z.string().uuid(),
    name: z
      .string()
      .trim()
      .min(2)
      .max(90)
      .regex(/^[^<>\n]+$/),
    channel: z.enum(["Email", "Phone"]),
    reply: z.string().trim().max(150),
    service: z.string().max(20),
    choices: z.array(z.string().max(50)).max(4),
    answers: z.array(z.string().trim().max(350)).max(7),
    website: z.literal(""),
    consent: z.literal(true),
  })
  .superRefine((v, ctx) => {
    function fail(message: string) {
      ctx.addIssue({ code: "custom", message });
    }
    if (!Object.hasOwn(services, v.service)) return fail("Select a service.");
    const { options } = services[v.service];
    if (
      v.channel === "Email"
        ? !z.string().email().safeParse(v.reply).success
        : !/^(?:\+?1)?\d{10}$/.test(v.reply.replace(/[ ().-]/g, ""))
    )
      fail("Check your reply address or US phone number.");
    if (
      (options.length && !v.choices.length) ||
      v.choices.includes(crisis) ||
      v.choices.some((x) => !options.includes(x)) ||
      new Set(v.choices).size !== v.choices.length
    )
      fail("Select a valid option.");
    if (
      v.answers.length !== fields(v.service).length ||
      v.answers.some((x, i) => required(v.service, i) && !x)
    )
      fail("Complete the required details.");
    if (v.service === "counseling" && !windows.includes(v.answers[0]))
      fail("Choose a callback window.");
  });
export type Quote = z.infer<typeof quoteSchema>;
