# Ask: spec and plan

A visitor asks a question about trades or the salary cap. Claude reads it, calls the site's own trade engine, and explains the result. A second page shows how often the assistant was right on a fixed set of questions, with every failure.

Written 2026-12-29.

## Who decides what

| Part | Decided by |
| --- | --- |
| Is the trade legal? | `engine/tradeRules.ts` |
| Rule lines, arithmetic, trade link, data date, "not checked" list | Code, from the tool results |
| Suggested fixes | Code that searches small changes and keeps only trades the engine passes |
| Which tool to call, and the wording of the explanation | Claude |

The verdict on the page is drawn from the engine's result, never from the answer text. If the text opens with a verdict that the engine did not return, the reader sees no text (see "Checks on the answer").

## Tools

All tools are plain functions over the same loaded data as the rest of the site (`lib/data/load.ts`). Each result carries the data date.

| Tool | Returns |
| --- | --- |
| `find_players` | Team, salary by year and contract type for each name. Every match when a name fits more than one player. |
| `get_team` | Payroll, status, distance to each cap line, exceptions left, players and salaries. |
| `list_teams` | All 30 teams with payroll, status and distance to each line. |
| `check_trade` | The engine's verdict and rule lines for a two-team trade, and which rules were not checked. |
| `find_trade_fixes` | Up to five small changes that make an illegal trade legal. |
| `get_rules` | Cap lines and limits, the rules the engine checks, and what it does not cover. |

`check_trade` takes names, not ids, and finds each player's team itself. A name that fits two players, a player on another team, or a name with no match comes back as an error that lists the candidates.

## Checks on the answer

The server holds each sentence until it passes, then streams it.

1. **Figures.** Each dollar figure and calendar date in the sentence must occur in this answer's tool results. A rounded figure such as `$49.0M` passes when a tool figure rounds to it. A date that only the question gives does not pass, because it can be wrong.
2. **Verdict.** An answer about a trade starts with "Legal" or "Not legal". That word must match a verdict that the engine returned for this answer. The same holds for a few plain phrases later in the text, such as "this trade is legal" or "the engine passes it". A sentence with a word such as "if", "with" or "after" is skipped, because it can speak of another version of the trade. So a wrong verdict in other words can pass. After two trade checks with different verdicts, code can't tell which one a sentence belongs to. The page then still shows both results of the engine.
3. **Distances to a cap line.** A real figure can still carry a wrong label. An amount given as the distance to a cap line must be one that a tool returned for the line that the sentence names, on the same side of it. A sentence with no figure is not checked: "Minnesota is over the second apron" passes, also when that is true only after the trade.

When a check fails, Claude gets one chance to rewrite. If the second text fails too, the page hides it, says so, and still shows the engine's result.

## Limits

- One question at a time, 300 characters at most. The route accepts the question only: no history, model choice or ids from the browser.
- Caps on output length, tool rounds and total time per question.
- The money limit is the monthly spend limit on the API key's own workspace. The site has no shared counter, so it promises no per-visitor limit.
- When Claude is unavailable or the limit is reached, the page shows recorded answers to the example questions with their date, and the trade machine still works. A recording made on older data is dropped, so `npm run evals:record` belongs to each data update.
- The site does not store or log questions. They go to Anthropic's API to be answered.
- Not covered: three-team trades, second-round picks, follow-up questions, and the rules listed in the README.

## Scores

The questions sit in `evals/questions.json` in two parts. The development part is for tuning. The held-out part was written and committed before the first change to the prompt, and it is the reported score.

- The expected verdicts, teams and figures come from the engine and the data (`npm run evals:freeze`). Questions without such a value, for example about a player on no roster, have expected words written by hand. The score measures the assistant: the right tool, the right players and picks, a true report. It does not measure whether the engine models the cap rules correctly.
- The grader is code, not a model. It reads the tool calls and the answer, and looks for known faults. A wrong remark beside a right answer can pass, so a reader who did not build the assistant also reads every answer.
- The runner calls the same function as the site and saves every answer, tool call, token count, cost and time in `evals/results/`.
- A request that fails for a network or rate reason is listed as an error. It is not a wrong answer, and it is not hidden.
- The same questions run on `claude-opus-5-6`, `claude-sonnet-5-6` and `claude-haiku-5-5`. The site uses the cheapest of the models with the best score.
- After a data update, the expected answers no longer fit. Freeze them again and run the evals again. Until then the score page keeps the date and the commit of the old run, and the tests that compare old results with current data are skipped.

The questions include trades that are legal, trades that are not, wrong premises, players on a team the model may not expect, names that fit two players, names that fit nobody, rules the engine does not check, and attempts to make the assistant ignore its rules.

## Plan

1. `lib/ask/`: tools, answer checks and the loop, with the client and the data passed in, so tests run with a fake client.
2. `POST /api/ask` streams events. `/ask` shows the answer and the work. First working version.
3. `evals/questions.json`, held-out part committed. Then the grader, the freeze script and the runner.
4. `find_trade_fixes`.
5. Rebase on the data branch, freeze the expected answers, tune on the development part only.
6. Run the held-out part once per model. Choose the model. (Done a second time after the reviews led to a stricter grader, a stricter check on the text and changes in two tools. The first run is in `evals/results/first-run/`.)
7. `/ask/scores` from the committed result files. Recorded answers. README section.
8. Check at 375 px and desktop, independent review, pull request.
