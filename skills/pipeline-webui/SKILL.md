---
name: pipeline-webui
description: >-
  Prove the interface the way a person meets it: a browser suite over every flow, an agent that drives each
  new control by hand, and a recording of the flow the change added. Use when the repository renders a page
  someone clicks, or when `slopbuster pipeline` reports webui as missing.
license: MIT
---

A test that fires a click handler proves the handler runs. It says nothing about whether the button is
reachable behind a modal, whether the empty state is readable, whether escape closes the dialog, or whether
the form survives a name with forty characters in it. Those are the failures an interface actually produces,
and they are the ones no other capability can see: `contract` owns the field the two halves disagree about,
`statechart` owns the transition, `fuzz` owns the input. This one owns what a click does and what the screen
shows afterwards.

## Three things, and only one of them is a test

| Thing | Its job | What it cannot do |
| --- | --- | --- |
| the browser suite | regression: the flows somebody wrote a requirement for keep working | meet the flow nobody wrote a requirement for |
| the walkthrough | discovery: the agent drives every flow and control the change added | prove anything tomorrow |
| the recording | evidence: the operator sees the screen instead of a description of it | assert |

They are not interchangeable, and the failure this runbook exists to prevent is an agent running
`playwright test`, reading green, and calling the feature verified. A green suite means the suite met the
flows it was told about. The flow that breaks is the one nobody told it about, and a person finds that by
clicking, not by asserting.

## Two moments

```mermaid
flowchart LR
  subgraph setup[once, per repository]
    CFG[playwright.config.ts] --> SPEC[e2e: a spec per flow]
    SPEC --> DEMO[scripts/demo.mjs]
  end

  subgraph always[every change that renders something]
    NEW[the control the change added] --> WALK[the agent drives it<br/>in a real browser]
    WALK -->|a flow is broken| FIX[it is a Blocker]
    FIX --> WALK
    WALK -->|the flow works| REC[record it once<br/>the code has stopped moving]
    REC --> GIF[the gif and the record's Walkthrough]
  end

  SPEC --> NEW
  GIF --> PR[the pull request]
```

The walkthrough happens while the change is still moving, because a flow you cannot click should cost
nothing to find. The recording happens once it has stopped, because a recording taken before the last fix
shows a flow that is not in the pull request.

## Decide first

Adopt when the repository renders a page, a view or a screen that a person clicks. A server-rendered page
with one form is enough; so is a single-page app with forty routes.

Waive when nothing is rendered: a library, a CLI, a daemon, an MCP server, an API whose consumer is somebody
else's frontend. That is a factual claim, so read the tree before writing it, and remember that an OpenAPI
document is not an interface. A tool with an `index.html` that ships to users does have one.

## Pick the cheapest level that can fail

| Level | What it can own | What it costs |
| --- | --- | --- |
| jsdom, or a component test with no browser | a handler, a prop, a render, a validation message computed from state | no layout, so nothing about reachability, focus, routing or network |
| a headless browser, Playwright by default | routing, a request, hydration, focus order, a download, a click that has to land on a real element | a browser to install, seconds per flow |
| the agent, driving the built page | the flow nobody specified, the state the tests never reach, the screen as a person meets it | the agent's environment, and its honesty about what it could not drive |

The line between the first two rows, because "we do not think we need a full browser" is a judgement every
agent resolves in its own favour: an assertion that would still pass with the stylesheet removed and the
element covered by an overlay belongs in jsdom, and it proves nothing about the interface. Anything that has
to be *seen* or *clicked* belongs to the browser.

## Set it up: TypeScript

```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  reporter: [['dot']],
  retries: process.env['CI'] === undefined ? 0 : 2,
  use: { baseURL: 'http://127.0.0.1:3000', trace: 'retain-on-failure', video: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:3000', reuseExistingServer: true },
});
```

One spec per flow, named for the promise it makes rather than the page it opens:

```ts
import { expect, test } from '@playwright/test';

test('a failed payment can be retried without a second charge', async ({ page }) => {
  await page.goto('/invoices/42');
  await page.getByRole('button', { name: 'Retry payment' }).click();
  await expect(page.getByRole('status')).toHaveText('Retried once');
  await expect(page.getByRole('button', { name: 'Retry payment' })).toHaveCount(0);
});
```

Then the recorder, which replays a route and a list of selectors and leaves a video behind:

```js
import { chromium } from '@playwright/test';

const base = process.env['DEMO_BASE_URL'] ?? 'http://127.0.0.1:3000';
const [route, label, ...selectors] = process.argv.slice(2);

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: '.planning/demo/raw', size: { width: 1280, height: 800 } },
});
const page = await context.newPage();
const video = page.video();

await page.goto(`${base}${route}`);
for (const selector of selectors) {
  await page.locator(selector).click();
  await page.waitForTimeout(700);
}

await context.close();
await video?.saveAs(`.planning/demo/raw/${label}.webm`);
await browser.close();
```

Install the browser once per machine and once per CI job, because a suite that skips because it has no
browser reports a pass that never happened:

```bash
npx playwright install --with-deps chromium
```

## Set it up: Python

```python
import pytest

@pytest.fixture(scope="session")
def browser_context_args(browser_context_args):
    return {
        **browser_context_args,
        "record_video_dir": ".planning/demo/raw",
        "record_video_size": {"width": 1280, "height": 800},
    }
```

```python
from playwright.sync_api import Page, expect


def test_a_failed_payment_can_be_retried(page: Page) -> None:
    page.goto("/invoices/42")
    page.get_by_role("button", name="Retry payment").click()
    expect(page.get_by_role("status")).to_have_text("Retried once")
```

The recorder is the same idea with the sync API: open a context with `record_video_dir`, drive the page,
close the context, and rename the file.

## Walk it, in the order that finds bugs

Drive it with whatever the environment gives you: a browser tool you pilot by hand, or a Playwright script
you write, run and throw away. A script you keep is a spec the next change inherits; a browser tool is
faster for the state nobody will ever assert. Either way the walk is finished when you have seen the screen,
not when the runner has.

1. The flow the change added, once, end to end, starting where a person starts. Not a deep link.
2. The states around it: empty, loading, error, and a value too long for the box it lives in.
3. The keyboard: tab to every new control, then enter and escape.
4. The back button, and a reload in the middle of the flow.
5. The thing you did twice: a double click on the control that charges money.

Rules, and they are the whole capability:

- **Every new button, link, toggle and form is clicked once.** Not the page it lives on. The control.
- **A flow you cannot reach is a Blocker**, not a note for later. Path, symptom, and what you expected.
- **What you could not drive is `not run`.** No browser in the environment is a fact to write down, not a
  reason to claim the flow works because the suite is green.
- **Write down what you drove** in the planning record's `## Walkthrough`: the flows, the browser, and
  anything you could not reach.

## Record it, once

After the loop reports no Blocker, drive the flow again with the recorder on and keep the file under
`.planning/demo/`:

```bash
ffmpeg -i .planning/demo/raw/retry.webm -vf "fps=10,scale=960:-1:flags=lanczos" \
  .planning/demo/2026-12-17-retry-payment.gif
```

- **One flow per clip, twenty to thirty seconds.** Two features in one gif is two features nobody watched.
- **Under 5 MB.** `fps=10` and 960 wide gets a normal flow there. Over it, link the `.webm` instead; a gif
  that takes a minute to load is not evidence, it is a download.
- **Record the page, not the desktop.** A capture of the operator's screen shows their tabs and their
  unread mail, and the reviewer learns nothing about your feature.
- **In the pull request body**, with the full URL rather than a relative path:

  ```
  ![the retry flow as built](https://github.com/OWNER/REPO/blob/BRANCH/.planning/demo/2026-12-17-retry-payment.gif?raw=true)
  ```

  A relative path in a pull request body resolves against the default branch, so it 404s for the whole life
  of the branch. The branch-pinned URL renders today and dies with the branch, which is the right trade for
  a review artifact. A demo that has to outlive the branch goes to a release asset or the docs site, and the
  record says which one you chose.

## Declare it

```json
{
  "pipeline": {
    "required": ["webui"],
    "webui": {
      "evidence": ["playwright.config.ts", "e2e", "scripts/demo.mjs"],
      "check": ["npx", "playwright", "test", "--project=chromium", "--reporter=dot"]
    }
  }
}
```

Run it at deep tier, where the expensive checks already live: `slopbuster pipeline` and
`slopbuster check --tier deep`. The check has to fail when the evidence goes: delete `e2e/`, and Playwright
exits non-zero because it found no tests. If your runner treats an empty suite as a pass, put a wrapper in
front of it that asserts the spec count, because a check that passes with the artifact removed is worse than
no check.

## Done means

- A browser suite with one spec per flow, and a recorder that leaves a video on disk.
- Every new control driven by hand in a real browser, and the flows named in the record's `## Walkthrough`.
- A recording of the flow, under the size cap, referenced from the pull request body.
- The flows that could not be driven written down as `not run`, with the reason.

## Boundary

`webui: proven` means the suite exists and passes. It never means the interface works; the walkthrough is a
fact about a conversation, so it lives in the record and nothing in the tool can check it. A screenshot, a
snapshot test and a visual diff are not this capability: they compare pixels and call a different failure a
regression. And a recording is evidence for a human, not an assertion, so a change that ships only the gif
and no spec has shipped a demo.
