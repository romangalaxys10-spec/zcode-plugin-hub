# SMM Pilot

Content pipeline for marketing posts with a hard human gate on publishing.
Use when the user wants a content calendar, a draft post for a platform, or
to log what was posted.

## Guardrails (never override these)

- Nothing is sent to any platform automatically. Every publish is either a
  copy-paste file under `.smm/out/<date>/` or, for a platform with a
  configured CLI, a command that requires an explicit in-session
  `--approved-by-human` confirmation from the user typed in this session.
- No invented metrics. If the draft says "5x faster", the user said that
  and can prove it. Numbers that are not in the brand file, git log,
  release notes, or user messages are forbidden.
- No engagement bait: no "tag a friend", no "drop a comment", no fake
  urgency, no recycled hot takes.
- Voice: short sentences, concrete facts, no corporate filler.

## State (all under the working directory)

- `.smm/brand.json` - brand intake (created in BRAND, reused after)
- `.smm/posted.jsonl` - one JSON object per manually logged post
- `.smm/out/<YYYY-MM-DD>/` - copy-paste-ready drafts and `manifest.json`
- `.smm/config.json` - optional cadence config for calendar_gen.py

## Steps

### 1. BRAND

If `.smm/brand.json` does not exist, run the intake once. Ask for, in one
message:

- product or project name, and what it does in one sentence
- audience: who this is for, what they already know
- tone: 2 to 3 adjectives plus a voice example (a past post or tweet of
  theirs, or "sounds like this sentence")
- banned phrases: list of words and constructions never to use
- competitor examples: links to posts they like, and one line on why

Write the answers to `.smm/brand.json` with keys `product`, `product_one_liner`,
`audience`, `tone`, `banned_phrases`, `likes`. If the file exists, read it
and confirm in one line that the brand profile is loaded.

### 2. CALENDAR

Generate a 2-week calendar with:

```
python3 skills/smm-pilot/scripts/calendar_gen.py --start <YYYY-MM-DD> --out .smm/out/<start>/calendar.json
```

Before running it:

- Pull recent project activity: `git log --since=14.days --oneline`, and
  release notes or CHANGELOG entries if present. Distill 4 to 8 themes,
  one phrase each (a shipped feature, a fixed bug worth mentioning, a
  lesson learned, a question for the audience).
- If no git history exists, themes come from the user's recent messages in
  this project; if that is thin, ask for 4 themes in one line.
- Write the themes to `.smm/config.json` under `"themes"` (list of
  {"name": ..., "kind": "feature|bugfix|lesson|question"}), and platform
  cadence under `"platforms"` (for example
  `{"x": 3, "linkedin": 1, "reddit": 1, "newsletter": 1}` per week).
- `calendar_gen.py` builds the two-week skeleton, skips themes that
  already appear in `.smm/posted.jsonl`, and prints a `platform x date`
  grid to stdout.

The calendar is drafts only. It does not post, schedule, or call anything.

### 3. DRAFT

For each calendar slot the user asks for, write one draft per platform,
in the user's voice from `brand.json`:

- **X thread**: 3 to 6 short posts, each under 200 characters, no hashtags
  past one, no "thread of".
- **LinkedIn post**: one idea, 6 to 12 lines, concrete fact first.
- **Reddit post**: respect the target subreddit's self-promo norms.
  Default when norms are unknown: lead with the problem, state the tool in
  one line near the end, no "I built this" energy, answer in the comments
  not in the post body.
- **Newsletter blurb**: 3 to 5 sentences, plain subject line.

Every draft gets a `Source:` footer naming exactly which fact came from
where (release note, git commit, user message, brand file). A draft with a
fact that has no source is not allowed.

### 4. GATE

Nothing ships without one of these two paths:

**Default path (no CLI configured):** write files under
`.smm/out/<YYYY-MM-DD>/`: one file per draft (`x.md`, `linkedin.md`,
`reddit.md`, `newsletter.md`) and a `manifest.json` listing each file, its
platform, its theme, and a `copy_paste: true` flag. Tell the user the
folder and stop. They paste manually.

**CLI path (documented optional integrations):** only for platforms the
user has already set up in `.smm/config.json` under `"publishers"` (for
example `{"mastodon": {"bin": "toot", "args": ["--content-id", ...]}}`).
Even then, the script is invoked with an explicit confirmation:

```
python3 skills/smm-pilot/scripts/calendar_gen.py --publish <file> --platform <p> --approved-by-human
```

`--approved-by-human` is only accepted when the user has typed the phrase
`--approved-by-human` in the current session after the draft was shown.
If the phrase was not typed, or the publisher is not in `config.json`,
fall back to the default copy-paste path and say which one applied.

### 5. LOOP

After the user confirms a post went out manually (or via a publisher),
append one line to `.smm/posted.jsonl`:

```json
{"date": "2026-10-29", "platform": "x", "theme": "shipped-sqlite-wal", "url": "<optional>"}
```

This is what keeps the next calendar from repeating the theme. Log the
line before ending the turn, not after.

## Limits

- The calendar is a schedule, not a content strategy: it does not judge
  whether a theme is good, only that it is fresh.
- Subreddit norms are read from the user's input or from the brand file;
  this plugin does not crawl subreddits to learn their rules.
- The human gate is procedural, not cryptographic: a bad session can be
  talked into skipping it. The copy-paste default exists so the gate does
  not depend on the model's honesty.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
