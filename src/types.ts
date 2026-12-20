export type UserRole = 'Student' | 'Academic Staff' | 'Non-Academic Staff' | 'Administrator';
export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'deactivated';
export type ItemStatus = 'Open' | 'Claim Pending' | 'Verified' | 'Returned' | 'Rejected';
export type ClaimStatus =
  | 'Pending'
  | 'Under Review'
  | 'Verification Passed'
  | 'Verification Failed'
  | 'Approved'
  | 'Rejected';

export const ITEM_CATEGORIES = [
  'ID Cards',
  'Books and Notes',
  'Mobile Phones',
  'Laptops and Electronics',
  'Bags',
  'Wallets',
  'Keys',
  'Water Bottles',
  'Clothing',
  'Accessories',
  'Other',
] as const;

export const UNIVERSITY_DEPARTMENTS = [
  'Faculty of Technological Studies',
  'Faculty of Applied Science',
  'Faculty of Business Studies',
  'Department of Information Technology',
  'Main Library Security Desk',
  'ICT Center & Student Affairs',
] as const;

export interface User {
  id: number;
  full_name: string;
  reg_number: string;
  email: string;
  department: string;
  role: UserRole;
  contact_number: string;
  account_status: AccountStatus;
  created_at: string;
}

export interface ItemRecord {
  id: number;
  reference_id: string;
  reporter_id: number;
  type: 'lost' | 'found';
  name: string;
  category: string;
  description: string;
  brand: string;
  colour: string;
  event_date: string;
  location: string;
  image_url: string | null;
  phash: string | null;
  additional_details?: string;
  status: ItemStatus;
  created_at?: string;
  updated_at?: string;
  reporter_department?: string;
  reporter_role?: string;
}

export interface MatchPair {
  rank: number;
  lostItem: ItemRecord;
  foundItem: ItemRecord;
  imageSimilarity: number | null;
  metadataScore: number;
  overallScore: number;
  hammingDistance: number | null;
  similarityLabel: 'High Similarity' | 'Medium Similarity' | 'Low Similarity';
  matchedFields: string[];
  usedImageWeight: number;
  usedMetadataWeight: number;
  breakdown: {
    category: number;
    colour: number;
    brand: number;
    location: number;
    description: number;
  };
}

export interface NotificationRecord {
  id: number;
  user_id: number;
  title: string;
  message: string;
  category: string;
  is_read: number;
  related_item_id: number | null;
  related_claim_id: number | null;
  created_at: string;
}

export interface ClaimRecord {
  id: number;
  reference_id: string;
  found_item_id: number;
  lost_item_id: number | null;
  claimant_id?: number;
  claimant_name?: string;
  claimant_reg?: string;
  claimant_email?: string;
  notes: string;
  status: ClaimStatus;
  matched_score: number;
  verification_passed_count: number;
  verification_total_count: number;
  admin_remarks: string;
  reviewed_at: string | null;
  created_at: string;
  found_item_name: string;
  found_reference_id: string;
  found_image_url: string | null;
  lost_item_name?: string | null;
  lost_reference_id?: string | null;
  lost_image_url?: string | null;
}

export interface AuditLogRecord {
  id: number;
  user_id: number | null;
  user_label: string;
  action: string;
  description: string;
  created_at: string;
}

export interface PublicStats {
  totalLost: number;
  totalFound: number;
  returned: number;
  active: number;
}

export interface MatchingSettings {
  imageWeight: number;
  metadataWeight: number;
  minScoreThreshold: number;
}
