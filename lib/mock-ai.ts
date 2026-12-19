/*
 * Sova's answers, all mocked in the browser: a keyword match picks a canned reply, and the chat
 * streams it out word by word. Nothing is sent anywhere. Figures are illustrative (Canadian rules
 * as of 2026: GDS 39%, stress test at the greater of 5.25% or the contract rate plus 2%).
 *
 * Reply text uses a small Markdown subset that components/chat/chat-thread.tsx renders:
 * paragraphs, **bold**, "- " bullets, "1. " steps and "> " callouts.
 */

export type ReplyCard =
  | { kind: "status" }
  | { kind: "afford"; income: number; payment: number; mortgage: number; rate: number };

export type Reply = {
  text: string;
  card?: ReplyCard;
  suggestions: string[];
};

export type ReplyContext = { firstName: string };

export const BROKER = { name: "Daniel Ortiz", firstName: "Daniel", firm: "Northline Mortgage" };

// The borrower's file, as the broker side would see it (mock): four of six documents in.
export const FILE_STATUS = [
  { kind: "applications", label: "Mortgage application", state: "done", note: "Received Dec 2" },
  { kind: "credit", label: "Credit bureau", state: "done", note: "Pulled Dec 3" },
  { kind: "income", label: "T1 / Notice of Assessment", state: "done", note: "2024 and 2025" },
  { kind: "pnw", label: "Personal net worth", state: "done", note: "Optional" },
  { kind: "appraisal", label: "Appraisal", state: "busy", note: "Booked for Dec 19" },
  { kind: "cps", label: "Purchase contract", state: "todo", note: "Needed from you" },
] as const;

export const STARTERS = [
  { title: "What can I afford?", detail: "Estimate a budget from your income", prompt: "How much house can I afford on $120k a year?", art: "pnw" },
  { title: "Documents I need", detail: "The checklist your broker works from", prompt: "What documents do I need for my mortgage?", art: "applications" },
  { title: "Fixed or variable?", detail: "The trade-off, in plain words", prompt: "Should I choose a fixed or variable rate?", art: "credit" },
  { title: "Where's my application?", detail: "Your file, step by step", prompt: "What's the status of my application?", art: "appraisal" },
] as const;

const STRESS_FLOOR = 5.25;
const CONTRACT_RATE = 4.49;
const AMORTIZATION_YEARS = 25;
const TAX_AND_HEAT = 450; // a monthly allowance for property tax and heating

function money(value: number) {
  return "$" + Math.round(value).toLocaleString("en-CA");
}

// Canadian fixed-rate mortgages compound semi-annually.
export function affordability(income: number) {
  const rate = Math.max(STRESS_FLOOR, CONTRACT_RATE + 2);
  const monthlyRate = Math.pow(1 + rate / 100 / 2, 1 / 6) - 1;
  const months = AMORTIZATION_YEARS * 12;
  const payment = Math.max(0, (income / 12) * 0.39 - TAX_AND_HEAT);
  const mortgage = (payment * (1 - Math.pow(1 + monthlyRate, -months))) / monthlyRate;
  return { rate, payment, mortgage: Math.round(mortgage / 1000) * 1000 };
}

// "$120k", "120,000", "95 thousand" -> a yearly income, if it looks like one.
function findIncome(text: string) {
  const match = text.replace(/,/g, "").match(/\$?\s?(\d+(?:\.\d+)?)\s?(k|thousand)?\b/i);
  if (!match) return null;
  let value = Number(match[1]);
  if (match[2]) value *= 1000;
  return value >= 20000 && value <= 5000000 ? value : null;
}

type Topic = { test: RegExp; reply: (text: string, context: ReplyContext) => Reply };

const TOPICS: Topic[] = [
  {
    test: /\b(thank|thanks|thx|ty|appreciate|cheers)\b/i,
    reply: (_text, { firstName }) => ({
      text: `Anytime, ${firstName}! Buying a home is a lot to keep track of, so ask as often as you like. I'm right here.`,
      suggestions: ["What happens after I'm approved?", "What closing costs should I expect?"],
    }),
  },
  {
    test: /\b(afford\w*|budget|qualify|pre-?approv\w*|how much (house|home|mortgage|can i)|borrow)\b/i,
    reply: (text) => {
      const given = findIncome(text);
      const income = given ?? 120000;
      const result = affordability(income);
      return {
        text: [
          given
            ? `On a household income of **${money(income)}**, here's a rough picture of what a lender would approve.`
            : `Here's a rough picture for a household income of **${money(income)}**. Tell me your actual income and I'll redo it.`,
          `Lenders cap your housing costs (mortgage, property tax and heat) at about **39%** of your gross income, and they test you at a higher **qualifying rate** of ${result.rate.toFixed(2)}%, so you could still pay if rates rise.`,
          "A few things move this number:",
          "- **Debts** like car loans or credit card balances count against you (all debts together are capped near 44%)\n- **A bigger down payment** raises the price you can buy at, not the mortgage itself\n- **A longer amortization** (30 years for first-time buyers) lowers the payment",
          `> This is an estimate, not an approval. ${BROKER.firstName} can run the real numbers with your credit report.`,
        ].join("\n\n"),
        card: { kind: "afford", income, payment: result.payment, mortgage: result.mortgage, rate: result.rate },
        suggestions: ["How much down payment do I need?", "What closing costs should I expect?", "Should I choose a fixed or variable rate?"],
      };
    },
  },
  {
    test: /\b(documents?|docs|paperwork|papers|upload|proof|checklist|what do (you|i|they) need)\b/i,
    reply: () => ({
      text: [
        `Here's what ${BROKER.firstName} usually asks for. You've already sent most of it, so I've added your checklist below.`,
        `- **Photo ID** for everyone on the application\n- **Income**: two recent pay stubs and an employment letter. Self-employed? Your last two T1 Generals and Notices of Assessment\n- **Down payment**: 90 days of bank statements showing the funds, plus a gift letter if family is helping\n- **Property**: the accepted offer to purchase and the MLS listing\n- **Debts**: statements for any loans, lines of credit or leases`,
        "> Only the **purchase contract** is still missing from your file. Send it once your offer is accepted.",
      ].join("\n\n"),
      card: { kind: "status" },
      suggestions: ["What happens after I'm approved?", "What closing costs should I expect?"],
    }),
  },
  {
    test: /\b(after (i'?m )?approv\w*|closing day|get the keys|what happens)\b/i,
    reply: () => ({
      text: [
        "Once the lender approves you, here's how it usually goes:",
        "1. **Commitment letter**: you sign the lender's offer and meet its conditions\n2. **Lawyer**: they review the mortgage, search the title and register it\n3. **Closing day**: the lender sends the funds to your lawyer, who pays the seller\n4. **Keys**: you pick them up, usually the afternoon of closing",
        `> ${BROKER.firstName} will walk you through the commitment letter line by line before you sign.`,
      ].join("\n\n"),
      suggestions: ["What closing costs should I expect?", "How do I talk to my broker?"],
    }),
  },
  {
    test: /\b(status|progress|update|where('?s| is)? my|approved|hear back|how long|timeline|next step)\b/i,
    reply: () => ({
      text: [
        `Good news: your file is moving. ${BROKER.firstName} has your application, credit report and income documents, and is reviewing them now.`,
        "What's next:",
        "1. **Appraisal** on December 19, booked by the lender\n2. **Purchase contract**: send it as soon as your offer is accepted\n3. **Lender decision**, usually 2 to 3 business days after that",
      ].join("\n\n"),
      card: { kind: "status" },
      suggestions: ["What does the appraisal involve?", "How do I talk to my broker?"],
    }),
  },
  {
    test: /\b(gift|family|parents)\b/i,
    reply: () => ({
      text: [
        "Yes. Most lenders accept a gift from an immediate family member toward your down payment.",
        "You'll need:",
        "- A **gift letter** signed by the giver, saying the money doesn't need to be paid back\n- **Proof the funds are in your account**, usually at least 15 days before closing",
        `> ${BROKER.firstName} has a gift letter template. Ask for it when you're ready.`,
      ].join("\n\n"),
      suggestions: ["What documents do I need?", "How much down payment do I need?"],
    }),
  },
  {
    test: /\b(down ?payment|deposit|saving|save up|cmhc|insurance|20 ?%)\b/i,
    reply: () => ({
      text: [
        "In Canada, the minimum down payment depends on the price of the home:",
        "- **5%** of the first $500,000\n- **10%** of the part between $500,000 and $1.5 million\n- **20%** if the home costs $1.5 million or more",
        "With less than 20% down you'll need **mortgage default insurance** (from CMHC, Sagen or Canada Guaranty). The premium, 2.8% to 4% of the loan, is usually added to your mortgage rather than paid up front.",
        "> On a $650,000 home the minimum is **$40,000**: 5% of $500,000 plus 10% of the remaining $150,000.",
      ].join("\n\n"),
      suggestions: ["Can family gift my down payment?", "What closing costs should I expect?"],
    }),
  },
  {
    test: /\b(closing|fees|land transfer|lawyer|notary|costs?)\b/i,
    reply: () => ({
      text: [
        "Plan for closing costs of about **1.5% to 4%** of the purchase price, on top of your down payment:",
        "- **Land transfer tax**: set by your province (Toronto adds its own)\n- **Legal fees and title insurance**: about $1,500 to $2,500\n- **Home inspection**: $400 to $700\n- **Appraisal**: $300 to $500, often covered by the lender\n- **Adjustments**: property tax or condo fees the seller already prepaid",
        "> First-time buyers can get part or all of the land transfer tax back. Your lawyer applies for the rebate at closing.",
      ].join("\n\n"),
      suggestions: ["How much down payment do I need?", "What happens after I'm approved?"],
    }),
  },
  {
    test: /\b(apprais\w*|inspection|valuation)\b/i,
    reply: () => ({
      text: [
        "The **appraisal** is the lender checking that the home is worth what you're paying. An appraiser visits for 20 to 40 minutes, looks at the condition and size, and compares recent sales nearby.",
        "If it comes in **below** your price, the lender lends on the lower value and you cover the gap, or renegotiate with the seller.",
        "> Yours is booked for **December 19**. You don't need to be there, but the seller's agent will let the appraiser in.",
      ].join("\n\n"),
      suggestions: ["What's the status of my application?", "What closing costs should I expect?"],
    }),
  },
  {
    test: /\b(penalt\w*|break (my|the) mortgage|refinanc\w*|prepay\w*)\b/i,
    reply: () => ({
      text: [
        "If you end a mortgage before its term is up, the lender charges a **prepayment penalty**.",
        "- **Variable**: usually three months' interest\n- **Fixed**: the greater of three months' interest or the **interest rate differential** (IRD), which can be much larger",
        "Most mortgages also let you prepay 10% to 20% a year without any penalty.",
        "> Ask your broker how a lender calculates its IRD before you choose. It varies a lot between lenders.",
      ].join("\n\n"),
      suggestions: ["Should I choose a fixed or variable rate?", "How much can I afford?"],
    }),
  },
  {
    test: /\b(fixed|variable|rates?|interest|prime|term)\b/i,
    reply: () => ({
      text: [
        "Both have a place. It mostly comes down to how much certainty you want.",
        "**Fixed** keeps your rate and payment the same for the whole term, usually 5 years. You trade a slightly higher rate for a predictable budget.",
        "**Variable** moves with your lender's prime rate. It can start lower, but your payment, or how much of it goes to interest, can change.",
        "A simple way to choose:",
        "- Pick **fixed** if a steady budget matters most, or rate news would keep you up at night\n- Pick **variable** if you have room in your budget, or may sell or refinance before the term ends (the penalty is usually just three months' interest)",
        "> Sample rates for illustration: 5-year fixed from 4.49%, 5-year variable from 4.70%. Your broker can quote real ones.",
      ].join("\n\n"),
      suggestions: ["How much can I afford?", "What's a mortgage penalty?"],
    }),
  },
  {
    test: /\b(broker|daniel|talk to|call|human|person|contact|email|phone|reach)\b/i,
    reply: () => ({
      text: [
        `Your broker is **${BROKER.name}** at ${BROKER.firm}. He usually replies within one business day.`,
        "The quickest way to reach him is the email or phone number in your welcome email. For anything urgent, like a deadline on your offer, call rather than email.",
        "> I can't message him for you in this preview, but I can help you work out what to ask.",
      ].join("\n\n"),
      suggestions: ["What's the status of my application?", "What documents do I need?"],
    }),
  },
  {
    test: /^\s*(hi|hey|hello|hiya|yo|good (morning|afternoon|evening))\b/i,
    reply: (_text, { firstName }) => ({
      text: `Hi ${firstName}! I can estimate what you can afford, list the documents ${BROKER.firstName} needs, explain rates in plain words, or check where your application stands. What's on your mind?`,
      suggestions: ["What's the status of my application?", "How much can I afford?", "What documents do I need?"],
    }),
  },
];

export function replyTo(text: string, context: ReplyContext): Reply {
  const topic = TOPICS.find((candidate) => candidate.test.test(text));
  if (topic) return topic.reply(text, context);
  return {
    text: [
      "Good question. I'm a preview, so for now I answer a set of common mortgage questions with sample information. Soon I'll be able to answer from your own file.",
      "Here's what I can help with today:",
      "- **Affordability**: a rough budget from your income\n- **Documents**: what your broker needs, and what's still missing\n- **Rates**: fixed or variable, and what penalties mean\n- **Your application**: where it stands and what's next",
    ].join("\n\n"),
    suggestions: ["How much can I afford?", "What's the status of my application?", "Should I choose a fixed or variable rate?"],
  };
}

// The pieces the chat streams out: words with the whitespace after them, so line breaks survive.
export function tokenize(text: string) {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

// How long Sova "thinks" before answering, longer for longer answers.
export function thinkingTime(reply: Reply) {
  return 650 + Math.min(900, reply.text.length * 0.9) + Math.random() * 350;
}
