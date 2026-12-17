---
name: roast-my-app
description: Use when the user wants their live web app scored and roasted ("rate my app", "roast my site", "how bad is my landing page"). Captures the app, scores 6 dimensions 1-5, probes security headers, and emits a blunt verdict plus a shareable scorecard.
---

# Roast My App

Score a live web app 1-5 across six dimensions, with the voice of a viral
"rate my app" thread: blunt, specific, no filler. Fairness rule: every roast
line must name the actual element that failed (the button, the header, the
missing viewport tag). No generic advice like "improve your UX".

## Inputs

- App URL (http/https).
- Optional: browser tool available (Playwright, chrome-devtools, or browser-use).
  Without one, fall back to user screenshots (step 2).
- Optional: target screen(s) to judge (landing page, signup flow, pricing).

## Workflow

### 1. Capture

1. If a browser tool is available: open the URL, take a full-page screenshot
   of the landing view and one mobile-width (390px) screenshot. Read the DOM
   only enough to quote real element text (buttons, headings, labels). Do NOT
   read source code or read the project repo before scoring: the first
   impression is a cold read.
2. No browser tool: ask the user for screenshots (landing at desktop and
   mobile widths, plus any flow they care about).
3. Run the header probe in parallel:

   ```
   python3 scripts/header_probe.py <URL>
   ```

   It prints a machine-readable JSON block (status code, security headers,
   title, meta description, viewport meta, first-bytes summary). Consume it
   for the performance-signals and security-smells dimensions.

### 2. Score 6 dimensions (each 1-5, one-line justification)

Write each as: `dimension N/5: <one sentence naming the concrete evidence>`.

1. **First impression** - does the landing state what the product is, who it
   is for, and what to do next within the first viewport? Judge the screenshot
   cold, before knowing what the product is.
2. **UX / flows** - are primary actions discoverable and do flows have
   dead-ends, jargon, or hidden steps? (If the user only screenshotted one
   page, score what is visible and say so.)
3. **Copywriting** - concrete verbs and real names vs. "world-class",
   "seamless", empty promises. Quote the worst line you saw.
4. **Performance signals** - from `header_probe.py`: payload size hints
   (first-bytes latency, no compression), cache headers, render-blocking
   hints visible on the page. This dimension is signals, not a Lighthouse
   run. State that limit.
5. **Security smells** - from `header_probe.py`: missing CSP / HSTS /
   X-Content-Type-Options / X-Frame-Options, plus anything visible like keys
   or secrets rendered in the client bundle or page source.
6. **Mobile-readiness** - viewport meta present, mobile screenshot legibility,
   tap targets, horizontal scroll.

Guardrails:
- Score must rest on observed evidence. A dimension with no evidence gets a
  score marked `(unverified)` and the verdict says which screens were missing.
- Score 5s are rare. 5 means "nothing I would change", and you should say
  what held up.

### 3. Verdict

Format:

```
SCORE: <sum>/30
1. <worse dimension> - <blunt one-liner naming the failing element>
2. <second>
3. <third>

TOP 3 FIXES (in order of expected lift):
1. <fix> - why it moves the score, one line
2. ...
3. ...
```

Voice rules:
- Name the element that failed: "your CTA says 'Submit' on a page about
  signing up", not "the CTA is confusing".
- No em dashes anywhere in the output.
- No "it's worth noting", no hedging stacks, no three-adjective openings.
- If the app is good, say good and stop. Do not manufacture criticism to hit
  a score.

### 4. SCORECARD

End with a fenced markdown block titled `SCORECARD` the user can paste to
Reddit or X:

```
SCORECARD

<app name / URL> - <total>/30 (date)

| Dimension | Score |
|---|---|
| First impression | N/5 |
| UX & flows | N/5 |
| Copywriting | N/5 |
| Performance signals | N/5 |
| Security smells | N/5 |
| Mobile-readiness | N/5 |

Worst hit: <one line>
Best move: <one line>
Roast in three: 1) ... 2) ... 3) ...
```

## Honest limits

- Performance signals come from header probing and visible payload hints, not
  Core Web Vitals. Do not claim Lighthouse scores.
- Security smells are smells: missing headers and visible secrets, not a pen
  test. An SPA that sets headers per-route or via CDN may look worse than it
  is.
- Screenshots-only runs miss flows the user did not capture; mark them
  `(unverified)` instead of guessing.

## Script

`scripts/header_probe.py` (Python 3 stdlib): curls the URL, checks security
headers (CSP, HSTS, X-Content-Type-Options, X-Frame-Options), title, meta
description, viewport meta, and prints a machine-readable JSON section.

```
python3 scripts/header_probe.py <URL>
```

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
