// Paste your prompts here. Both are sent as the *system* prompt.

// PROMPT_1 — event extraction.
// User message = the event page text (and nothing else).
// Must make Claude return ONLY JSON shaped like:
// {
//   "title": string,
//   "topic": string,
//   "speakers_listed": boolean,
//   "speakers": [{ "name": string, "company": string | null, "role": string | null }],
//   "host_companies": string[],
//   "sponsors": string[]
// }
export const PROMPT_1 = `PLACEHOLDER: paste PROMPT_1 here.`;

// PROMPT_2 — brief writer.
// User message = the event JSON, the user's optional names/companies, and the
// numbered sources ([S1], [S2], ...). Must return the brief in markdown, with
// "## Who's speaking" and "## Companies to know" sections, and an [S#] tag
// after every sourced fact.
export const PROMPT_2 = `PLACEHOLDER: paste PROMPT_2 here.`;
