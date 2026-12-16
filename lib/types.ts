export type Speaker = {
  name: string;
  company?: string | null;
  role?: string | null;
};

export type EventInfo = {
  title: string;
  date?: string | null;
  topic: string;
  speakers_listed: boolean;
  speakers: Speaker[];
  host_companies: string[];
  sponsors: string[];
};

export type Source = {
  id: string; // "S1"
  title: string;
  url: string;
  text: string;
};

export type BriefResponse = {
  brief: string; // markdown, tags already turned into links
  flagged: string[]; // sentences with no [S#] tag
  removedTags: string[]; // tags that matched no source
  sources: { id: string; title: string; url: string }[];
  event: EventInfo;
};
