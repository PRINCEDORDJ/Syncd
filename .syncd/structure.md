# Syncd (Social Sync Connect)

Syncd is an AI-powered social media management and content orchestration platform. It streamlines the workflow for creators and social media managers by providing a centralized workspace to generate, draft, schedule, and publish content across platforms, with a focus on high-quality AI assistance and direct integrations.

## Key Features

- **AI-Powered Generation**: Integrated AI tools to generate post ideas and full drafts from raw input, with pluggable provider support (OpenAI-compatible & Google Gemini).
- **Cross-Platform Publishing**: Direct publishing and scheduling, starting with LinkedIn.
- **Drafts Library**: Centralized, searchable library of saved drafts with preview, inline editing, and publishing.
- **Media Management**: Multi-image carousel, document attachments, and private Cloudflare R2 video uploads in all video formats (direct browser multipart/presigned uploads, previews, quota reservations, and streamed LinkedIn video publishing for MP4) with tier-based storage quotas.
- **Scheduling**: Schedule posts for future publication via an inline date/time picker; auto-published by a scheduler worker.
- **Credits System**: Per-plan monthly credit allowances with daily caps, top-ups, and real-time balance tracking.
- **Team Collaboration**: Team workspace with shared drafts and invite flow (Teams plan).
- **Subscription Management**: Tiered access and payment processing integrated via Polar.
- **Modern Workspace**: Reddit-inspired, compact UX for managing multiple drafts and media attachments.
- **Scalable Backend**: Built on Supabase for real-time data, authentication, secure media storage, and RBAC.

# Project Structure

```text
ssyncd/
├── .syncd/                   # Syncd internal planning and documentation
│   ├── plan/                 # Planning documents
│   └── structure.md          # This file
├── db-export/                # Database schema exports and restore instructions
│   ├── schema.sql
│   └── restore.md
├── docs/                     # Developer documentation
│   ├── ai-providers.md       # AI provider configuration guide
│   └── r2-video-setup.md     # Private R2 video storage/migration/CORS/lifecycle setup
├── public/                   # Static assets
│   ├── favicon.ico
│   ├── favicon.png
│   └── robots.txt
├── scripts/                  # Utility scripts
│   └── export-db.sh          # Database export script
├── src/                      # Main source code
│   ├── assets/               # Images, fonts, and other assets
│   │   └── brand-icon.png
│   ├── components/           # React components
│   │   ├── ui/               # shadcn/ui shared components (47 primitives)
│   │   ├── skeletons/        # Loading skeleton components
│   │   │   ├── DraftsSkeleton.tsx
│   │   │   ├── SettingsSkeleton.tsx
│   │   │   └── WorkspaceSkeleton.tsx
│   │   ├── settings/         # Settings page components
│   │   │   ├── ui-primitives.tsx
│   │   │   ├── WritingInstructionsSection.tsx # Free-form writing rules (all plans)
│   │   │   └── WorkspacesSettingsPanel.tsx
│   │   ├── workspace/        # Workspace workspace UI
│   │   │   ├── AiChatPanel.tsx
│   │   │   ├── AppShell.tsx
│   │   │   ├── Canvas.tsx
│   │   │   ├── ChatInputBar.tsx
│   │   │   ├── DraftList.tsx
│   │   │   ├── MobileTabs.tsx
│   │   │   ├── Sidebar.tsx
│   │   │   ├── SidebarShell.tsx
│   │   │   └── WritingRulesPill.tsx      # Composer status pill → settings section
│   │   ├── BrandMark.tsx     # Brand logo component
│   │   ├── ConfirmDialog.tsx # Reusable confirmation dialog
│   │   ├── CreditBanner.tsx  # Credit-limit banner in workspace
│   │   ├── CreditIndicator.tsx # Nav credit balance indicator
│   │   ├── SchedulePicker.tsx # Date/time picker for scheduling
│   │   ├── SiteFooter.tsx    # Global site footer
│   │   ├── SiteNav.tsx       # Main navigation header
│   │   └── WorkspacePreview.tsx # Dashboard workspace card
│   ├── hooks/                # Custom React hooks
│   │   ├── useCredits.ts     # Re-exports useCredits from credits-context
│   │   ├── useStorage.ts     # Storage usage hook
│   │   └── use-mobile.tsx    # Mobile breakpoint hook
│   ├── integrations/         # External service integrations
│   │   ├── lovable/          # Lovable AI Gateway integration
│   │   │   └── index.ts
│   │   └── supabase/         # Supabase client, types, auth middleware
│   │       ├── auth-attacher.ts
│   │       ├── auth-middleware.ts
│   │       ├── client.server.ts  # Server-side admin client (service role)
│   │       ├── client.ts         # Browser client
│   │       └── types.ts          # Generated DB types
│   ├── lib/                  # Utility functions and shared logic
│   │   ├── ai-provider.server.ts # AI provider abstraction (OpenAI/Gemini)
│   │   ├── auth.tsx          # Authentication logic/context
│   │   ├── avatar-upload.ts  # Avatar upload/remove helpers
│   │   ├── credits-context.tsx # Real-time credit state provider
│   │   ├── image-validation.ts # Media processing and validation
│   │   ├── linkedin-publish.server.ts # LinkedIn publishing logic (image + streamed R2 video)
│   │   ├── media-auth.server.ts # Bearer auth, workspace access/plan helpers for media APIs
│   │   ├── media.server.ts   # Media assets, draft exclusivity, R2 verification/deletion/cleanup
│   │   ├── r2.server.ts      # R2 S3 client (aws4fetch): presign, multipart, head, range reads, delete
│   │   ├── video-media.ts    # Shared video constants/types, broad video validation, formatting
│   │   ├── video-sniff.server.ts # Video container signature sniffing (MP4/MOV/WebM/MKV/AVI/WMV/etc.)
│   │   ├── video-upload-client.ts # Browser direct-to-R2 upload/list/delete/preview client
│   │   ├── plans.ts          # Subscription tier definitions
│   │   ├── realtime.ts       # Supabase realtime subscriptions
│   │   ├── require-auth.ts   # Server-side auth middleware
│   │   ├── subscription.functions.ts # Subscription management server functions
│   │   ├── supabase-admin.server.ts # Service-role Supabase client (lazy)
│   │   ├── supabase-env.server.ts   # Server-side env resolution (APP_* overrides)
│   │   ├── theme.ts          # Light/dark theme hook
│   │   ├── utils.ts          # Tailwind merger and helpers
│   │   ├── workspace-access.ts     # Workspace access control
│   │   ├── workspace-context.tsx    # Workspace state provider
│   │   └── workspace-onboarding.ts  # Onboarding flow logic
│   ├── routes/               # TanStack Router page components
│   │   ├── __root.tsx        # Root layout wrapper
│   │   ├── index.tsx         # Landing page
│   │   ├── login.tsx         # Auth page (email + Google OAuth)
│   │   ├── onboarding.tsx    # User onboarding flow
│   │   ├── app.tsx           # Main workspace / AI generation
│   │   ├── drafts.tsx        # Drafts library with preview/edit/publish
│   │   ├── settings.tsx      # Tabbed settings (Profile, LinkedIn, Billing, Team, Account, Danger)
│   │   ├── pricing.tsx       # Pricing table with monthly/annual toggle
│   │   ├── methodology.tsx   # Product explanation
│   │   ├── privacy.tsx       # Privacy policy
│   │   ├── terms.tsx         # Terms of service
│   │   ├── auth.tsx          # Auth callback handler
│   │   ├── api.generate.ts   # AI generation endpoint (SSE streaming)
│   │   ├── api.linkedin.start.ts      # LinkedIn OAuth start
│   │   ├── api.linkedin.callback.ts   # LinkedIn OAuth callback
│   │   ├── api.linkedin.publish.ts    # LinkedIn publish endpoint
│   │   ├── api.linkedin.disconnect.ts # LinkedIn disconnect endpoint
│   │   ├── api.polar.checkout.ts      # Polar checkout session creation (product_id format)
│   │   ├── api.polar.portal.ts        # Polar customer portal session
│   │   ├── api.public.polar.webhook.ts # Polar webhook handler
│   │   ├── api.public.scheduler.ts    # Scheduler worker for scheduled posts + video cleanup
│   │   ├── api.media.upload.ts        # Presign direct R2 uploads after quota/access checks
│   │   ├── api.media.complete.ts      # Verify uploaded R2 object/video container, commit quota usage
│   │   ├── api.media.abort.ts         # Abort an upload session and release its reservation
│   │   ├── api.media.list.ts          # List workspace/draft R2 + legacy videos with previews
│   │   ├── api.media.preview.ts       # Mint short-lived signed preview URL
│   │   ├── api.media.attach.ts        # Attach a ready video to a draft (one per post)
│   │   ├── api.media.delete.ts        # Delete R2 video + free quota
│   │   ├── api.media.delete-legacy.ts # Remove legacy inline video payload
│   │   ├── api.drafts.delete.ts       # Delete draft with R2 cleanup
│   │   ├── api.workspaces.delete.ts   # Owner workspace deletion with R2 cleanup
│   │   ├── api.account.delete.ts      # Account data deletion with R2 cleanup
│   │   └── sitemap[.]xml.ts           # XML sitemap endpoint
│   ├── routeTree.gen.ts      # Auto-generated TanStack route tree
│   ├── router.tsx            # Router instance configuration
│   ├── start.ts              # TanStack Start entry
│   └── styles.css            # Global Tailwind & base styles
├── supabase/                 # Backend configuration
│   ├── config.toml           # Supabase project settings
│   └── migrations/           # SQL database migrations (47 files)
├── .env                      # Environment variables (gitignored)
├── .env.example              # Example environment variables
├── .gitignore                # Git ignore rules
├── .prettierignore           # Prettier ignore rules
├── .prettierrc               # Prettier configuration
├── bun.lockb                 # Bun lockfile
├── bunfig.toml               # Bun configuration
├── components.json           # shadcn/ui configuration
├── eslint.config.js          # Linting rules
├── package.json              # Dependencies and scripts
├── tsconfig.json             # TypeScript configuration
├── vite.config.ts            # Vite build tool configuration
└── wrangler.jsonc            # Cloudflare Pages/Workers config
```

# Database Schema Overview

- **profiles**: User profiles (display name, avatar, preferences). Also holds `writing_instructions` (free text, ≤1,500 chars, default `''`) — the user's standing rules for every generated post, applied on all plans. Owner-only RLS; removed with the account via `ON DELETE CASCADE`.
- **drafts**: Generated and saved posts with title, content, media, publish status, schedule metadata, `media_bytes`, and `workspace_id`.
- **images**: LinkedIn-ready uploaded images (legacy path + alt text).
- **subscriptions**: User subscription records with plan, status, billing metadata, and period info.
- **user_credits**: Per-user real-time credit balances (subscription, top-up, daily usage).
- **workspace_credits**: Workspace-level credit balances and usage tracking.
- **user_storage**: Cumulative workspace media storage usage (inline draft media + counted R2 videos).
- **workspace_storage**: Workspace-level storage usage tracking.
- **media_assets**: Server-only R2/legacy video metadata (provider, storage key, declared/verified size/mime, status, bytes_counted, draft link).
- **media_upload_sessions**: Server-only upload sessions/reservations (single/multipart, upload id, reserved bytes, expiry).
- **credit_transactions**: Immutable ledger of credit grants, usage, refunds, and plan changes.
- **teams**: Team workspace metadata.
- **team_members**: Membership rows linking users to teams with role.
- **workspace_members**: Workspace-level membership with role-based access.
- **user_roles**: RBAC roles (`admin`, `moderator`, `user`) for privileged access.
- **linkedin_connections**: OAuth tokens and profile info for connected LinkedIn accounts (with expiry).
- **linkedin_oauth_states**: CSRF state tokens for the LinkedIn OAuth flow.
- **has_role / get_user_plan / get_team_role / is_team_member**: Security definer helpers for server-side authorization.
- **consume_credit / refund_credit / handle_plan_change / grant_subscription_credits / grant_topup_credits**: Credit accounting RPCs.
- **check_storage_quota / increment_storage / decrement_storage / sync_draft_storage**: Storage accounting RPCs and trigger (updated to lock quota and respect active upload reservations).
- **reserve_media_upload / commit_media_upload / mark_media_delete_pending / finalize_media_deletion / attach_media_to_draft / workspace_storage_limit**: Service-role-only transactional media quota/attachment RPCs.
- **cleanup_linkedin_oauth_states / expire_linkedin_connections**: OAuth state and connection cleanup RPCs.
- **publish_scheduled_post**: Scheduler RPC invoked by the public scheduler route.

# Recent Changes

## 2026-12-31

- **Private R2 Video Pipeline**: Added migration `20261231000000_r2_video_media.sql` (server-only `media_assets`/`media_upload_sessions`, quota-reservation/commit/delete/attach RPCs, locked storage accounting, legacy provider backfill). New videos upload any video format directly from the browser to Cloudflare R2 via short-lived presigned single/multipart URLs; Workers only sign and verify (size + video container signature), never proxy upload bytes. Non-MP4 videos can be stored and previewed, while publishing/scheduling to LinkedIn is limited to verified MP4 with a clear guard. Canvas/saved-posts gained video picker, drag/drop, progress, cancel/retry, signed preview, remove, and legacy video display/removal. One video per post, mutually exclusive with images/attachments, legacy videos cannot publish/schedule. Manual and scheduled LinkedIn publishing stream R2 byte ranges through the current `/rest/videos` API and post via `/rest/posts`. Draft/workspace/account deletes go through server routes that remove R2 objects before database cascade; scheduler cleans abandoned sessions/uploads and retries pending deletes. Manual R2 bucket/CORS/secrets/lifecycle setup documented in `README.md`.

## 2026-12-10

- **Writing Instructions**: Added `profiles.writing_instructions` (free text, max 1,500 chars, default `''`) via migration `20261210000000_profiles_writing_instructions.sql`. Settings → Profile gained a "How should Syncd write your posts?" section (`WritingInstructionsSection.tsx`) with a live counter and Save, available on every plan including Free; an empty box turns the feature off. `ChatInputBar` shows a quiet "Writing rules: On" / "Add writing rules" pill linking to it. `api.generate.ts` reads the authenticated caller's own instructions server-side (never from the request body), strips control characters, and appends them to the **post-mode** system prompt only — Ask mode and empty instructions leave requests unchanged. Privacy Policy updated.
- **Voice Map Removed**: Dropped the structured voice map (`profiles.voice_profile`), legacy `voice_notes`, the settings "Voice map" section, `src/lib/voice-profile.ts`, and `POST /api/voice/calibrate` (migration `20261210000100_drop_voice_map_columns.sql`, destructive). Also removed the `voiceMapping` plan flag, voice gating in `api.generate.ts` (which no longer resolves the plan or roles per generation), and the voice-map bullets/claims in pricing, `PlanTiers`, `WorkspacePreview`, and the README. Chat voice dictation/transcription (`/api/transcribe`) is unchanged.

## 2026-09-17

- **Workspace-Scoped Credits & Storage**: Added workspace-level credit tracking and storage accounting. Credits are now tracked per-workspace, and storage quotas are workspace-scoped. New migrations: `20260917100000_workspace_scoped_credits_and_storage.sql`, `20260917110000_update_handle_plan_change_workspace_scoped.sql`.
- **Pricing Update**: Revised pricing — Studio $12/month ($115/year), Teams $15/seat/month ($144/seat/year). Studio: 150 credits/month, single workspace. Teams: 350 credits/seat (pooled), 1 workspace per user. Top-up packs unchanged ($4/50, $10/150, $25/500).
- **Plan Limits Update**: Studio `monthlyCredits` 100→150, `maxWorkspaces` 999→1. Teams `maxWorkspaces` 999→1. Both plans now limited to 1 workspace per user.

## 2026-09-12

- **Workspace Migration**: Removed projects table; added `workspace_id` to drafts for workspace-based organization. Fixed workspace member insert RLS policy. New migrations: `20260912000000_remove_projects_add_workspace_to_drafts.sql`, `20260908182800_fix_workspace_member_insert_rls.sql`.

## 2026-08-23

- **Daily Credits Cron**: Added daily credit allowance cron job migration (`20260823000000_daily_credits_cron.sql`).

## 2026-08-22

- **AI Provider Abstraction**: Added `ai-provider.server.ts` supporting both OpenAI-compatible (default `gpt-5.6`) and Google Gemini (default `gemini-2.5-flash`) providers via `AI_PROVIDER` env var. Refactored `api.generate.ts` to stream SSE responses, support image inputs (up to 4), and refund credits on provider errors. Added `docs/ai-providers.md` documenting configuration.
- **Polar Payment Integration**: Added `api.polar.checkout.ts` and `api.polar.portal.ts` routes. Refactored `api.public.polar.webhook.ts` to use explicit types, support both raw and `whsec_` secrets, log delivery outcomes, and derive event IDs reliably. Added `.env.example` with all Supabase, Polar, and LinkedIn env vars.
- **LinkedIn OAuth & Publishing**: Added `linkedin_connections` and `linkedin_oauth_states` tables with realtime support. Added `api.linkedin.start.ts`, `api.linkedin.callback.ts`, `api.linkedin.publish.ts`, and `api.linkedin.disconnect.ts` routes. Added `linkedin-publish.server.ts` for shared publishing logic. Added `expire_linkedin_connections` RPC and scheduler cleanup.
- **Server-Side Auth & Env**: Added `supabase-admin.server.ts` (lazy service-role client), `supabase-env.server.ts` (resolves `APP_SUPABASE_*` overrides), and `require-auth.ts` (server middleware for bearer-token auth). Updated `auth.tsx` to validate sessions via `getUser()` after project migration.
- **Sitemap**: Added `sitemap[.]xml.ts` route generating XML sitemap from `APP_URL`.
- **Responsive Fix**: Adjusted `CreditIndicator` visibility in `SiteNav` for mobile/desktop breakpoints.

## 2026-07-25

- **Brand Rename**: Renamed the product from **SocialSync** to **Syncd** across all UI components, page `<title>` and SEO meta tags, the AI system prompt (`api.generate.ts`), and planning documentation. Contact emails updated to the `@syncd.app` domain. Deployment URLs (`sociosync.lovable.app`) left unchanged.

## 2026-07-24

- **Credit & Subscription Model**: Hardened credit accounting with `consume_credit`, `refund_credit`, and `handle_plan_change` RPCs. Implemented real-time credit balance via `useCredits` and `CreditIndicator` in `SiteNav`. Added `CreditBanner` to the workspace to block/warn generation at plan limits.
- **Storage Quotas**: Added `user_storage` table, `media_bytes` on `drafts`, and RPCs for quota checks and atomic increments/decrements. Enforced tier limits (Free 200 MB / Studio 5 GB / Teams 20 GB) and per-file size limits. Integrated `useStorage` hook into settings and drafts UI.
- **Scheduling UI**: Built `SchedulePicker` component and wired it into the drafts modal. Added scheduled-post badges, cancel-schedule action, and one-minute scheduler worker (`/api/public/scheduler`).
- **Teams Foundation**: Added `teams` and `team_members` tables with shared RLS policies for drafts.
- **Google OAuth**: Added native Supabase Google sign-in on the auth route with same-origin callback.
- **Theme Toggle**: Added light/dark mode toggle in the profile dropdown and mobile menu, persisted to `localStorage`.
- **Settings Redesign**: Converted `settings.tsx` into a tabbed interface (Profile, LinkedIn, Billing, Account, Danger) with avatar upload, voice dictation, storage usage, and plan-specific billing actions.
- **Drafts Enhancements**: Enabled full title/content editing in the draft preview modal, added confirmation dialogs for destructive actions, and improved media carousel/attachment UX.
- **Security**: Restricted security-definer helpers to `service_role` only; kept bucket RLS user-scoped; validated all destructive actions through `ConfirmDialog`.

## 2026-07-12

- **Navbar Redesign**: Cleaned navbar to show only logo + profile. Moved Methodology and Pricing into profile dropdown / settings. Added account dropdown with settings, theme toggle, and sign-out.
- **Avatar Upload**: Replaced avatar URL with file upload and preview modal in settings.
- **Admin RBAC**: Added `user_roles` table and `has_role` helper; promoted `kinlion00@gmail.com` to admin for unlimited access.

## 2026-05-14

- **Documentation**: Created `structure.md` and added comprehensive project description and feature list.
- **Workflow**: Established a pattern to record all future code changes in this file for persistent context.
- **Drafts Management**: Enhanced the drafts route (`/drafts`) with improved media management capabilities.
- **Media UX**: Implemented a horizontal scrollable view for images and file attachments in the drafts modal, aligning it with the main workspace experience.
- **Header Actions**: Relocated media upload buttons to the modal header and removed redundant UI elements like image counts and footer upload buttons for a cleaner interface.
- **Persistence**: Updated draft saving and LinkedIn publishing logic to support both images and file attachments in the drafts library.
- **Legal Infrastructure**: Added dedicated `Privacy Policy` and `Terms of Service` pages to the landing page and footer to ensure transparency and compliance for LinkedIn OAuth and data handling.
- **Dynamic Pricing**: Updated the pricing page (`/pricing`) to dynamically reflect the user's current subscription status and admin privileges, highlighting active plans and granting full access to admin users.
