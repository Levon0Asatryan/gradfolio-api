# UI-18: one time zone for dates

**Repo:** gradfolio. **Depends on:** none. **Source:** QA round 2026-12-06, case REL-04.

## Problem

The same invitation shows two different dates. On the Teams page it read **5 Dec**; in the
notification it read **6 Dec, 00:34** (Armenian UI, viewer in UTC+4).

- `src/components/teams/InviteLists.tsx` formats `invitedAt` with `timeZone: "UTC"` for
  every language (`DATE_OPTIONS`).
- `src/components/notifications/NotificationItem.tsx` formats `createdAt` with no time zone,
  so the viewer's local zone is used.

Any event between 00:00 and 04:00 Yerevan time is shown on two different days.

## Goal

Every date and time a person sees is in one zone, the same on every page. Propose which (the
viewer's local zone is the usual choice) and find out why UTC was pinned on Teams (likely to
keep the server and client render identical) before changing it.

## Scope

- In: every `formatDate` / `formatDay` call that renders a moment in time (Teams,
  notifications, dashboard activity, suggestions). Calendar dates without a time (a project's
  start month, education years) are not moments and stay as they are.
- Out: what the API stores (UTC ISO strings stay).

## Acceptance

- The REL-04 case: an invitation created at 20:34 UTC shows the same day on Teams and in the
  notification for a viewer in Yerevan, in en/ru/hy.
- No hydration warning on those pages (a test, or a Playwright check of the console).
- A unit test per changed component that fails on the old behaviour.

## Needs Levon

Nothing, unless the proposal is to show UTC everywhere.
