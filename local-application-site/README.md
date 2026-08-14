# JobGoblin local application site

This is the controlled browser-automation target for Milestone 2. It looks and behaves like a realistic multi-step application, but it is local-only and sends nothing to an employer.

Start it in a separate PowerShell terminal:

```powershell
cd D:\Dev\JobGoblin\local-application-site
npm start
```

Open <http://127.0.0.1:4400>.

## Scenarios

- `/` or `/?scenario=happy` — supported five-step application flow.
- `/?scenario=unknown` — adds a sensitive security-clearance question that must pause automation.
- `/?scenario=login` — exposes a deterministic login-required state.
- `/?scenario=captcha` — exposes a deterministic CAPTCHA-required state.

The final form posts to `/api/submit`. Worker tests must assert that `/api/test-state` reports an empty `submissions` array. Use `POST /api/reset` between tests. This creates an enforceable guard against accidental final submission.

Run fixture checks with:

```powershell
npm run check
npm test
```
