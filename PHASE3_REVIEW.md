# Phase 3 review — analytics and reports

Open [Analytics](http://localhost:5173/analytics) after signing in. Students see My performance. Existing Reports and Competition intelligence remain available under their original permissions.

## Code map

| Work | Files | Review |
| --- | --- | --- |
| 3A Dashboard and charts | [Analytics](apps/web/src/pages/Analytics.tsx), [styles](apps/web/src/pages/analytics.css) | Participation bars, monthly attendance line, recorded-day attendance heatmap, medal and OD distributions, athlete and team rankings |
| Navigation | [Routes](apps/web/src/App.tsx), [sidebar](apps/web/src/components/Layout.tsx), [dashboard](apps/web/src/pages/Dashboard.tsx) | Shared route in Classic and Modern, personal navigation for students |
| 3B Filters and role access | [Queries](apps/api/src/modules/reports/analytics.ts) | Academic year, date range, academic-year half, sport, coach, athlete, department, gender and competition level |
| 3C Exports | [Reports API](apps/api/src/modules/reports/reports.routes.ts), [existing renderer](apps/api/src/modules/reports/render.ts) | GET /api/v1/reports/analytics returns dashboard data. With table and format it rechecks scope, renders the selected report and records the export. Browser print shows all rows of that report. |
| 3D Athlete reports | [Report definitions](apps/api/src/modules/reports/analytics.ts) | Select an athlete to narrow the view. Students are restricted to their own records. Use the report selector for attendance, entries, medals, achievements, gym and OD history where permitted. |
| 3E Annual report | [Summary calculations](apps/api/src/modules/reports/analytics.ts) | Institution, sports and department totals. Compares the previous available academic year for full years and corresponding halves. Custom ranges omit comparison. |
| Tests | [Integration suite](apps/api/test/administration.test.cjs) | Uses a temporary PostgreSQL schema. Follow the build and test commands in [Phase 1](PHASE1_REVIEW.md). |

## How to interpret the numbers

- Roster counts use distinct enrolled students for the year. Active requires an active account and at least one active matching enrollment. Historical reports use present account status and department. Dates narrow activities in India time. There is no stored semester calendar. Use exact dates for official semesters.
- Attendance counts present and late over present, late and absent. Excused records are excluded. A dash means there were no counted records.
- Only verified results contribute medals. One competition, event and team earns one institutional medal. Each player gets individual credit. A team spanning departments may contribute to multiple departmental totals.
- Coach selection uses assigned sports and sessions led. Sport medals in the coach report are shared sport totals. The level filter applies only to competitions. OD is grouped by submission date. Pending includes submitted and under review.
- Director and Administrator have institution-wide operational reports. HODs are restricted to assigned sports and their department when configured. Coaches see assigned sports. Trainers see gym data for currently eligible athletes. OD reporting is limited to Director, Administrator and the individual student. No medical documents or application reasons are queried.

## Checks before rollout

1. Compare the Director annual report and a filtered athlete report in both themes. Check the prior-year column with two configured academic years.
2. Compare a student's own report against the matching Director filter. Verify a coach cannot export OD and that trainers see gym reports only.
3. Check print pagination, branded PDF layout and Excel values with representative data. Automated checks verify a PDF header and parse the Excel workbook. They do not validate every printed page.
4. Load-test a full year before deployment. Analytics currently returns all permitted tables together. Activity queries reject oversized results above 100,000 attendance rows or 20,000 entries per other capped dataset. Narrow the range if needed.

Phase 3 adds no database migration or external chart dependency.
