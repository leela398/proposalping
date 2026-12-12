export type ProposalStatus = 'draft' | 'sent' | 'viewed' | 'accepted' | 'declined';

export type ProposalEventType =
  | 'created'
  | 'published'
  | 'viewed'
  | 'accepted'
  | 'declined'
  | 'edited';

export interface User {
  id: number;
  email: string;
  password_hash: string;
  name: string;
  mcp_token: string;
  created_at: Date;
}

export interface SafeUser {
  id: number;
  email: string;
  name: string;
  mcp_token: string;
  created_at: Date;
}

export interface Proposal {
  id: number;
  user_id: number;
  slug: string;
  title: string;
  client_name: string;
  client_email: string | null;
  intro: string;
  scope: string;
  deliverables: string;
  price_amount: number;
  currency: string;
  timeline: string;
  terms: string;
  status: ProposalStatus;
  view_count: number;
  first_viewed_at: Date | null;
  accepted_at: Date | null;
  accepted_by_name: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface ProposalEvent {
  id: number;
  proposal_id: number;
  type: ProposalEventType;
  meta: Record<string, unknown>;
  created_at: Date;
}
