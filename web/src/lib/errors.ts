// SHARED FILE. Turns database error codes into plain language (SRS NFR-USE-03).
import { quotaAmount, quotaText } from './quota';
import { fmtDate } from './time';
import type { QuotaMetric } from './types';

const MESSAGES: Record<string, string> = {
  NOT_AUTHENTICATED: 'Please sign in first.',
  ACCOUNT_INACTIVE: 'Your account is deactivated. Contact the Facilities Office.',
  DOMAIN_NOT_ALLOWED: 'Only IBA email addresses can register.',
  PHONE_INVALID: 'Enter a Pakistani mobile number, such as 0300-1234567.',
  PHONE_TAKEN: 'Another account already uses that phone number.',
  SOCIETY_REQUIRED: 'Name the society this person organises for.',
  CANNOT_CHANGE_SELF: 'You cannot remove your own admin access. Ask another admin.',
  REGISTER_REFUSED: 'We could not create the account. Use an IBA email address and a phone number that no other account uses.',
  RESOURCE_UNAVAILABLE: 'This resource is not available for booking right now.',
  ROLE_NOT_ALLOWED: 'Your account type is not allowed to book this resource.',
  INVALID_RANGE: 'The end time must be after the start time.',
  IN_PAST: 'You cannot book a time in the past.',
  BEYOND_ADVANCE_WINDOW: 'This is too far ahead. Pick a nearer date.',
  DURATION_LIMITS: 'The booking is shorter or longer than this resource allows.',
  SLOT_ALIGNMENT: 'Start and end times must fall on the resource\'s slot boundaries (e.g. every 30 minutes).',
  OUTSIDE_HOURS: 'This resource is not bookable at those hours.',
  OVER_CAPACITY: 'Too many attendees for this resource.',
  BLACKOUT: 'This time is blocked (maintenance, exams or an event).',
  PURPOSE_REQUIRED: 'This resource needs admin approval - please describe the purpose.',
  SLOT_TAKEN: 'Someone else just booked that slot. Pick another time.',
  NOT_FOUND: 'We could not find that booking.',
  FORBIDDEN: 'You are not allowed to do that.',
  NOT_CANCELLABLE: 'This booking can no longer be cancelled.',
  ALREADY_STARTED: 'This booking has already started.',
  NOT_PENDING: 'This request has already been decided.',
  REQUEST_EXPIRED: 'This request has passed its start time and can no longer be decided.',
  REASON_REQUIRED: 'Please write a reason when rejecting.',
  NO_CHANGE: 'That is the same time as your current booking.',
  CHECKIN_NOT_CONFIRMED: 'Only a confirmed booking can be checked in.',
  CHECKIN_TOO_EARLY: 'It is too early to check in.',
  CHECKIN_CLOSED: 'The check-in window for this booking has closed.',
  USER_NOT_FOUND: 'No account uses that email address.',
  BLOCK_REASON_REQUIRED: 'Please say why this time is blocked.',
  CANCEL_REASON_REQUIRED: 'Please give a reason. The user will see it.',
  WAITLIST_OWN_BOOKING: 'You already have a booking in that slot.',
  WAITLIST_SLOT_FREE: 'That slot is free now. Go back and book it.',
  WAITLIST_ALREADY_JOINED: 'You are already on the waitlist for this slot.',
  OFFER_EXPIRED: 'This offer has run out and passed to the next person.',
  WAITLIST_NOT_ACTIVE: 'You are no longer on this waitlist.',
  REVIEW_NOT_COMPLETED: 'You can only rate a booking that you attended and that has ended.',
  REVIEW_WINDOW_CLOSED: 'The time to rate this booking has passed.',
  REVIEW_RATING: 'Choose between 1 and 5 stars.',
  REVIEW_TOO_LONG: 'Keep the comment to 500 characters.',
  REVIEW_EDIT_CLOSED: 'The time to change this review has passed.',
  REVIEW_EXISTS: 'You have already rated this booking.',
  COMPLAINT_NOT_ALLOWED: 'You can only report an issue on a booking you held.',
  COMPLAINT_TOO_EARLY: 'You can report an issue once the booking has started.',
  COMPLAINT_WINDOW_CLOSED: 'The time to report an issue on this booking has passed.',
  COMPLAINT_DESCRIPTION: 'Please describe the issue.',
  COMPLAINT_TYPE: 'Choose an issue type.',
  COMPLAINT_STATUS: 'Choose a status.',
  RESOLUTION_REQUIRED: 'Write a resolution note first. The user will see it.',
  NOTE_REQUIRED: 'Write the note first.',
  DUPLICATE_INVALID: 'Pick an original complaint about the same resource that is not itself a duplicate.',
  AFFECTED_CHANGED: 'The bookings in that period just changed. Check them again.',
  LOOKUP_REASON: 'Say why you need this. It goes in the audit log.',
  REPORT_RANGE: 'Pick a period of at most one year, ending after it starts.',
  SETTING_INVALID: 'That value is not allowed.',
  QUOTA_EXCEEDED: 'This goes over a usage limit for this resource.',
  INVALID_SERIES: 'Check the repeat settings: pick at least one weekday and an end date after the first date.',
  SERIES_EMPTY: 'There are no dates left to book in this series.',
  SERIES_CONFLICT: 'One of the dates was taken while you were deciding.',
};

// Supabase Auth error codes (sign-in, sign-up, verification, password reset).
const AUTH_MESSAGES: Record<string, string> = {
  invalid_credentials: 'Wrong email or password.',
  email_not_confirmed: 'Verify your email first: enter the 6-digit code from the Register page.',
  otp_expired: 'That code is wrong or has expired. Request a new one.',
  over_email_send_rate_limit: 'Too many emails sent. Wait a few minutes and try again.',
  over_request_rate_limit: 'Too many attempts. Wait a minute and try again.',
  weak_password: 'That password is too weak. Use at least 8 characters.',
  user_already_exists: 'An account with this email already exists. Sign in instead.',
  email_exists: 'An account with this email already exists. Sign in instead.',
  same_password: 'Your new password must be different from the old one.',
  user_banned: 'Your account is deactivated. Contact the Facilities Office.',
};

export function friendlyError(err: unknown): string {
  const authCode = (err as { code?: string })?.code;
  if (authCode && AUTH_MESSAGES[authCode]) return AUTH_MESSAGES[authCode];
  if ((err as { status?: number })?.status === 429) return AUTH_MESSAGES.over_request_rate_limit;
  const msg = (err as { message?: string })?.message ?? String(err);
  // 'SERIES_CONFLICT 2026-12-14 SLOT_TAKEN' -> name the date, then the reason.
  const series = /SERIES_CONFLICT (\d{4}-\d{2}-\d{2}) (.+)/.exec(msg);
  if (series) return `${fmtDate(series[1])}: ${friendlyError(series[2])}`;
  // 'QUOTA_EXCEEDED {"rule": ..., "left": ...}' -> name the rule and what is left (FR-QUO-04).
  const quota = /QUOTA_EXCEEDED (\{.*\})/.exec(msg);
  if (quota) {
    try {
      const q = JSON.parse(quota[1]) as { rule: string; metric: QuotaMetric; max: number; left: number };
      return `This goes over the limit "${q.rule}" (${quotaText(q.metric, q.max)}). You have ${quotaAmount(q.metric, q.left)} left.`;
    } catch { return MESSAGES.QUOTA_EXCEEDED; }
  }
  // longest match first: CANCEL_REASON_REQUIRED also contains REASON_REQUIRED
  const code = Object.keys(MESSAGES).filter((c) => msg.includes(c)).sort((a, b) => b.length - a.length)[0];
  if (code) return MESSAGES[code];
  if (/Database error saving new user/i.test(msg)) return MESSAGES.REGISTER_REFUSED; // Supabase hides the real code
  return 'Something went wrong. Please try again.';
}
