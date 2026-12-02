# Kage test report

- **Date:** 2026-11-30T06:18:28.649Z
- **Commit:** `d2531d920285` on `kiran` (working tree has uncommitted changes)
- **Command:** `npm run test:all -- --only 6 --keep-stack`
- **Total time:** 299.4 s
- **Result:** ✓ every gate passed
- **Processes left running:** none

## Summary

| Stage | Gate | Result | Passed | Failed | Skipped | Time |
|---|---|---|---|---|---|---|
| [6 · Frontend](#stage-6) | gate | ✓ passed | 37 | 2 | 7 | 299.3 s |

<a id="stage-6"></a>

## Stage 6 · Frontend

✓ passed · 37 passed · 2 failed · 7 skipped · 299.3 s

**Notes**

- Playwright's bundled Chromium is not installed: stage 6 runs on the system Google Chrome (PW_CHANNEL=chrome).

**Measurements**

| Metric | Value |
|---|---|
| landing page first-load JS | 110 kB (budget 120 kB) |

**Failures**

| Test | Message | Location |
|---|---|---|
| 6d dashboard-mock: [dashboard-mock] mock dashboard: honest demo, attack demo, reset | Error: Timed out 30000ms waiting for expect(locator).toContainText(expected)  Locator: locator('button').filter({ has: locator('.batch-no').filter({ hasText: /^Batch #1$/ }) }) Expected string: "Final" Received: <element(s) not found> Call log:   - expect.toContainText with timeout 30000ms   - waiting for locator('button').filter({ has: locator('.batch-no').filter({ hasText: /^Batch #1$/ }) })  | `frontend/e2e/dashboard-mock.spec.ts:7` |
| 6e dashboard-live: [dashboard-live] live dashboard shows the stage 5 batches and watchtower alerts | Error: Timed out 10000ms waiting for expect(locator).toBeVisible()  Locator: locator('button').filter({ hasText: 'Rejected · V2' }).first() Expected: visible Received: <element(s) not found> Call log:   - expect.toBeVisible with timeout 10000ms   - waiting for locator('button').filter({ hasText: 'Rejected · V2' }).first()  | `frontend/e2e/dashboard-live.spec.ts:14` |

**Skipped**

- 6b landing: [desktop-1563] landing page › menu button opens and closes the sheet (click, Escape, click outside)
- 6b landing: [tablet-900] landing page › poster shows when the video does not load
- 6b landing: [tablet-900] landing page › hero matches the committed baseline
- 6b landing: [phone-390] landing page › poster shows when the video does not load
- 6b landing: [phone-390] landing page › hero matches the committed baseline
- 6e dashboard-live: [dashboard-live] live dashboard: seal a task in the browser, then Verify receipt ticks 7/7
- 6e dashboard-live: [dashboard-live] Reconnecting… appears when the watchtower stops and clears within 10 s of its return

**Checks passed**

- ✓ 6a npm run typecheck -w frontend · 
> kage-frontend@0.1.0 typecheck
> tsc --noEmit

- ✓ 6a npm run build -w frontend (mock mode) ·    Generating static pages (1/6) 
   Generating static pages (2/6) 
   Generating static pages (4/6) 
 ✓ Generating static pages (6/6)
   Finalizing page optimization ...
   Collecting build traces ...

Route (app)                                 Size  First Load JS
┌ ○ /                                    2.42 kB         110 kB
├ ○ /_not-found                             1 kB         106 kB
├ ○ /dashboard                            825 kB         933 kB
└ ○ /icon.svg                                0 B            0 B
+ First Load JS shared by all             105 kB
  ├ chunks/3131-f39191a0ea3dcbc0.js      46.7 kB
  ├ chunks/c7879cf7-fabe25011515220e.js  54.2 kB
  └ other shared chunks (total)          3.69 kB


○  (Static)  prerendered as static content

- ✓ 6a build: no type errors
- ✓ 6a build: no hydration warnings
- ✓ 6a landing page first-load JS < 120 kB (110 kB)
- ✓ 6e build the dashboard in live mode (.next-live) ·    Collecting build traces ...

Route (app)                                 Size  First Load JS
┌ ○ /                                    2.42 kB         110 kB
├ ○ /_not-found                             1 kB         106 kB
├ ○ /dashboard                            830 kB         938 kB
└ ○ /icon.svg                                0 B            0 B
+ First Load JS shared by all             105 kB
  ├ chunks/3131-f39191a0ea3dcbc0.js      46.7 kB
  ├ chunks/c7879cf7-fabe25011515220e.js  54.2 kB
  └ other shared chunks (total)          3.69 kB


○  (Static)  prerendered as static content


**Artefacts**

- [test-artefacts/stage-6/next-build-mock.log](test-artefacts/stage-6/next-build-mock.log)
- [test-artefacts/stage-6/playwright-6b landing.log](test-artefacts/stage-6/playwright-6b landing.log)
- [test-artefacts/stage-6/artefacts/6c a11y/attachments-axe--2049e09918d3b76545f50531fecaf0c1d590cf0f.json](test-artefacts/stage-6/artefacts/6c a11y/attachments-axe--2049e09918d3b76545f50531fecaf0c1d590cf0f.json)
- [test-artefacts/stage-6/artefacts/6c a11y/attachments-axe-dashboard-34a62194a7c7d8a77d0efd02b8a5f63122e4b757.json](test-artefacts/stage-6/artefacts/6c a11y/attachments-axe-dashboard-34a62194a7c7d8a77d0efd02b8a5f63122e4b757.json)
- [test-artefacts/stage-6/playwright-6c a11y.log](test-artefacts/stage-6/playwright-6c a11y.log)
- [test-artefacts/stage-6/artefacts/6d dashboard-mock/dashboard-mock-mock-dashboard-honest-demo-attack-demo-reset-dashboard-mock-test-failed-1.png](test-artefacts/stage-6/artefacts/6d dashboard-mock/dashboard-mock-mock-dashboard-honest-demo-attack-demo-reset-dashboard-mock-test-failed-1.png)
- [test-artefacts/stage-6/playwright-6d dashboard-mock.log](test-artefacts/stage-6/playwright-6d dashboard-mock.log)
- [test-artefacts/stage-6/next-build-live.log](test-artefacts/stage-6/next-build-live.log)
- [test-artefacts/stage-6/artefacts/6e dashboard-live/dashboard-live-live-dashbo-d9471-tches-and-watchtower-alerts-dashboard-live-test-failed-1.png](test-artefacts/stage-6/artefacts/6e dashboard-live/dashboard-live-live-dashbo-d9471-tches-and-watchtower-alerts-dashboard-live-test-failed-1.png)
- [test-artefacts/stage-6/playwright-6e dashboard-live.log](test-artefacts/stage-6/playwright-6e dashboard-live.log)

## Scenario matrix

| Scenario | Expected | Result | Covered by |
|---|---|---|---|
| Honest payment, end to end | final, paid, receipt 7/7 | ✗ | missing: 2 (not run); missing: 5.1 (not run); missing: 6d: 6d dashboard-mock: [dashboard-mock] mock dashboard: honest demo, attack demo, reset failed; missing: 9.4 (not run) |
| Unapproved recipient (prompt injection) | operator refuses; if forced, V2 proven, slashed | ✗ | missing: 2 (not run); missing: 5.2 (not run); missing: 6d: 6d dashboard-mock: [dashboard-mock] mock dashboard: honest demo, attack demo, reset failed; missing: 9.5 (not run) |
| Payment over the per-payment cap | V3 | ✗ | missing: 2 (not run); missing: 4 (not run); missing: 5.3 (not run) |
| Budget exceeded | V4; agent records the 422 | ✗ | missing: 2 (not run); missing: 4 (not run); missing: 7 (not run) |
| Replay / fork / gap / wrong running total | V5 | ✗ | missing: 2 (not run); missing: 5.3 (not run); missing: 9.6 (not run) |
| Expired, revoked or not-yet-valid mandate | V6 | ✗ | missing: 2 (not run); missing: 4 (not run) |
| Leaf not signed by the agent | V1 (post-quantum signature check on chain) | ✗ | missing: 2 (not run); missing: 9.2 (not run) |
| Forged operator / user signature | revert BadSignature | ✗ | missing: 2 (not run); missing: 5.3 (not run); missing: 9.6 (not run) |
| Wrong previous header, ciphertext mismatch | revert | ✗ | missing: 2 (not run); missing: 5.3 (not run) |
| Double withdrawal; withdraw from a rejected batch | revert | ✗ | missing: 2 (not run); missing: 5.3 (not run) |
| Challenge after the window; finalize out of order | revert | ✗ | missing: 2 (not run); missing: 5.3 (not run) |
| Reclaim before the end; reclaim twice | revert | ✗ | missing: 2 (not run) |
| Non-member reads a batch | KageSealError | ✗ | missing: 3 (not run); missing: 8 (not run) |
| Task text never logged or put on chain | none found | ✗ | missing: 8 (not run) |
| Services restart or lose state | recover from chain | ✗ | missing: 7 (not run) |
| Watchtower briefly offline | still challenges in time | ✗ | missing: 7 (not run) |
| SDK = contract = CLI hashing | identical | ✗ | missing: 1 (not run) |
| Landing page matches the design, no horizontal scroll, reduced motion respected | pass | ✓ | 6b: 6b landing: [desktop-1563] landing page › hero video exists and is muted (+25) |
| Accessibility | no serious / critical axe issues | ✓ | 6c: 6c a11y: [desktop-1563] axe: no serious or critical violations on / (+4) |
