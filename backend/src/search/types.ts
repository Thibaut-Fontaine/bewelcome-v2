/** Shared search response types for the BeWelcome v2 search API. */

export interface MemberSummary {
  id: string;
  username: string;
  name: string;
  age?: number;
  gender?: string;
  city?: string;
  country?: string;
  profile_picture_url?: string;
  languages?: string[];
  last_active?: string;
}

export interface MemberLocation {
  geoname_id?: string;
  name?: string;
  fullname?: string;
  latitude?: number;
  longitude?: number;
  country?: string;
  admin1?: string;
}

export interface MessageSummary {
  id: string;
  conversation_id?: string;
  sender?: MemberSummary;
  receiver?: MemberSummary;
  subject?: string;
  message?: string;
  message_type?: string;
  folder?: string;
  read?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SearchSnippet {
  text: string;
  count: number;
}
