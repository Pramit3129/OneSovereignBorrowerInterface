/*
 * Freedom Capital, whose incoming-call script Sova follows, and the chat's starter prompts.
 * The team members are who the script routes a file to; borrowers never see TEAM names. CONTACT
 * is the person they do see.
 */

export const COMPANY = { name: "Freedom Capital" };

export const TEAM = {
  specialist: { assignee: "Rosy", role: "mortgage specialist" },
  conventional: { assignee: "Terry", role: "conventional specialist" },
} as const;

// Placeholder person: replace with the real contact before launch.
export const CONTACT = {
  name: "Alex Morgan",
  role: "Mortgage specialist",
  phone: "+16045550142",
  phoneLabel: "(604) 555-0142",
  email: "alex.morgan@example.com",
};

export const STARTERS = [
  { title: "Buying a property", detail: "Tell us about the purchase", prompt: "I'm looking to buy a property and need a mortgage.", art: "cps" },
  { title: "Refinancing my home", detail: "Use the equity you've built", prompt: "I'd like to refinance my home.", art: "credit" },
  { title: "Declined by my bank", detail: "We look at the property first", prompt: "My bank declined my mortgage application. Can you help?", art: "applications" },
  { title: "How you're different", detail: "Equity-based lending, explained", prompt: "How is Freedom Capital different from a bank?", art: "appraisal" },
] as const;
