// Feature flags = the "undo switch". A feature can be hidden again without a code change by setting
// its NEXT_PUBLIC_FLAG_* to "false" in .env.local or deploy.yml. Sprint 2 features are on by default.
const on = (v?: string) => v !== 'false';
export const flags = {
  waitlist: on(process.env.NEXT_PUBLIC_FLAG_WAITLIST),
  recurring: on(process.env.NEXT_PUBLIC_FLAG_RECURRING),
  quotas: on(process.env.NEXT_PUBLIC_FLAG_QUOTAS),
};
