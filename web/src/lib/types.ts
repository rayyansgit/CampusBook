// SHARED FILE. Mirrors supabase/migrations. If the DB changes, Person A updates this in the same PR.
export type UserRole = 'student' | 'faculty' | 'society' | 'admin';
export type ApprovalMode = 'auto' | 'approval';
export type ResourceStatus = 'active' | 'out_of_service' | 'retired';
export type BookingStatus =
  | 'pending_approval' | 'confirmed' | 'rejected' | 'cancelled' | 'completed' | 'no_show' | 'expired';

export interface Profile {
  id: string; email: string; full_name: string | null; role: UserRole;
  society: string | null; is_active: boolean; phone: string | null;
  reminders_on: boolean; admin_alerts: 'each' | 'daily' | 'off';
}
export interface Category { id: string; name: string; default_approval: ApprovalMode; reminder_hours: number[] }
export interface Resource {
  id: string; category_id: string; name: string; building: string | null; location: string | null;
  capacity: number; description: string | null; rules_text: string | null; status: ResourceStatus;
  approval_mode: ApprovalMode | null; open_time: string; close_time: string;
  min_minutes: number; max_minutes: number; slot_minutes: number; advance_days: number;
  buffer_minutes: number; allowed_roles: UserRole[];
}
export interface Booking {
  id: string; reference: string; resource_id: string; user_id: string;
  start_at: string; end_at: string; attendees: number; purpose: string | null;
  status: BookingStatus; decided_by: string | null; decision_reason: string | null; created_at: string;
  changed_from: string | null; created_by: string | null; series_id: string | null;
  checked_in_at: string | null; is_block: boolean; decided_at: string | null; alerted_at: string | null;
}
export interface AvailabilitySlot { start_at: string; end_at: string; kind: 'booked' | 'hold' | 'blocked' }
export type WaitlistStatus = 'waiting' | 'offered' | 'accepted' | 'declined' | 'left' | 'expired';
export interface WaitlistEntry {
  id: string; resource_id: string; resource_name: string; start_at: string; end_at: string; status: WaitlistStatus;
  joined_at: string; offer_expires_at: string | null; queue_position: number;
}
export interface Review {
  id: string; booking_id: string; resource_id: string; user_id: string; rating: number; comment: string | null;
  hidden: boolean; created_at: string; updated_at: string;
}
export interface ComplaintType { id: string; name: string; is_safety: boolean; is_active: boolean; sort: number }
export type ComplaintStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export interface Complaint {
  id: string; reference: string; resource_id: string; booking_id: string; user_id: string; type_id: string;
  description: string; photo_path: string | null; status: ComplaintStatus; resolution_note: string | null;
  created_at: string; updated_at: string; resolved_at: string | null; duplicate_of: string | null;
}
export type ComplaintRow = Complaint & {
  resources: { name: string } | null; bookings: { reference: string } | null;
  complaint_types: { name: string; is_safety: boolean } | null; owner: { full_name: string | null; email: string } | null;
};
export interface ComplaintEvent {
  id: number; complaint_id: string; at: string; actor: string | null;
  kind: 'opened' | 'status' | 'type' | 'note' | 'duplicate' | 'out_of_service'; detail: string;
}
export interface AdminUser extends Omit<Profile, 'reminders_on' | 'admin_alerts'> { verified: boolean; created_at: string }
export interface Notification {
  id: number; user_id: string; kind: string; subject: string; body: string; link: string | null; created_at: string; read_at: string | null;
  email_status: 'pending' | 'sending' | 'sent' | 'failed' | 'none'; attempts: number; last_error: string | null;
}
export type QuotaMetric = 'hours_per_day' | 'hours_per_week' | 'bookings_per_week' | 'max_active';
export interface QuotaRule {
  id: string; name: string; resource_id: string | null; category_id: string | null; subject: 'user' | 'role' | 'society';
  role: UserRole | null; metric: QuotaMetric; max_value: number; is_active: boolean;
}
export interface QuotaExemption { id: string; rule_id: string; user_id: string | null; society: string | null }
export interface MyQuota { id: string; name: string; scope: string; subject: QuotaRule['subject']; metric: QuotaMetric; max_value: number; used: number }
export interface UsageRow { resource_id: string; name: string; category: string; bookings: number; booked_hours: number; bookable_hours: number }
export interface HeatCell { dow: number; hour: number; bookings: number }
export interface QualityRow {
  resource_id: string; name: string; attended: number; no_shows: number; rating_sum: number; rating_count: number;
  complaints_open: number; complaints_resolved: number; resolve_days: number; waitlisted: number;
  approved: number; rejected: number; undecided: number; decide_days: number;
}
