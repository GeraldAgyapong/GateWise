# GateWise

**Smarter access. Safer communities.**

GateWise is a residential estate access management platform for vehicle identification, visitor telephone authorization, and auditable gate operations.

## Workspace

- Product specification: `docs/Estate Access - Product Requirements and Technical Specification.txt`
- Product clarifications: `docs/Estate Access - Product Clarifications.txt`
- Design references: `docs/design-references/`
- Supabase migrations: `supabase/migrations/`
- Supabase seed: `supabase/seed.sql`

## Development

```powershell
npm install
npm run dev
```

Configure `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` using `.env.example`. The Supabase client forwards the current Clerk session token; the Clerk third-party integration must also be enabled in Supabase.

Never put a database password, Supabase secret/service-role key, or Clerk secret key in a `VITE_` variable. The Clerk identity migration adds a `clerk_user_id` mapping to profiles; apply database migrations only after confirming the remote migration history.
