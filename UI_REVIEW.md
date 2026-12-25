# Six-role UI review

This change is confined to the web app and review documentation. The working tree also contains earlier Phase 1–3 changes. Existing API routes, database, authorization checks and approval actions were left as they were.

## Where to look

| Role | Main sidebar | Home focus |
| --- | --- | --- |
| Director | Dashboard, Applications, Sports, Competitions, Reports & analytics, Administration, Settings | Four metrics, attendance chart, next five events, application queue, three recent administrative actions |
| Administrator | Dashboard, Administration, OD status, Sports, Competitions, Reports & analytics | Manage users, four counts, recent imports and activity |
| HOD | Dashboard, Applications, Sports, Competitions, Reports & analytics | Assigned sports, attendance, events and recent applications |
| Coach | Dashboard, Applications, Sports, Competitions, Reports & analytics | New session, today's sessions and student requests. Open a competition for Team OD. |
| Gym Trainer | Dashboard, Athletes, Gallery, Reports & analytics | Find an athlete and today's gym schedule. Use the filter under Athletes for athletes you plan for. |
| Student | Dashboard, My applications, My sports, My performance | New application, next sessions, meetings when present and recent applications |

## Options that moved

- Notifications are in the header bell, including mobile. The theme switch and sign-out remain available in the sidebar.
- Director applications include OD status. Expand **All application totals** for new, under review, meeting requested and approved counts. Use the dashboard queue selector to switch between new and under review.
- Sports includes Gym for authorized staff. The exercise library is under Sports for the Director and Athletes for trainers. Students open My sports for My gym and Gallery.
- Competitions includes Gallery for staff with competition access. Trainers keep a separate Gallery link.
- Reports & analytics contains Analytics and Reports. Directors and HODs also get Competition intelligence and Department overview. The latter preserves the detailed attendance, alerts and coach breakdown.
- Administration contains Users, Bulk import, Import history, Departments & years and Summary. Summary retains the extra counts and account shortcuts. The Director manages privileged accounts through Users.
- Director Settings contains the profile, appearance switch and Audit log. It does not introduce future Phase 4 controls.

## Code map

- [Navigation rules](apps/web/src/components/navigation.ts) and [layout](apps/web/src/components/Layout.tsx) define the groups, route highlighting, tabs, settings and notification bell.
- [Routes](apps/web/src/App.tsx) add the department overview and settings pages. The existing administration route handles the summary.
- [Dashboard](apps/web/src/pages/Dashboard.tsx) and [dashboard widgets](apps/web/src/components/ModernDashboard.tsx) remove repetitive shortcuts, share the main metrics between themes and provide the application queue. The event count reflects the five-item API limit, including ongoing competitions.
- [Applications](apps/web/src/pages/ApplicationsList.tsx) loads status totals only on expansion. [Administration](apps/web/src/pages/Administration.tsx) separates the home summary from the full summary.
- [Styles](apps/web/src/modern.css) cover the tab layout, wrapping, print visibility and shared dashboard colors.
- [Role tests](apps/web/test/navigation.test.cjs) cover destinations and active links. Run from the repository root.

```powershell
node --import tsx --test apps/web/test/navigation.test.cjs
npm.cmd run build -w apps/web
```

## Manual review

Try both themes at desktop and phone widths. Check that nested pages highlight their parent section, the bell opens notifications, the Director can reach audit history, and selecting a dashboard queue opens the correct application. Check the trainer filter and student meeting state with populated demo records. Static rendering checks do not test browser interactions or visual spacing.
