# Solo Leveling RPG – Product Requirements Document (v1)

Dec 1, 2026 · @Tejas Kumbhar

## 1. Product vision

**A real-life Solo Leveling System that turns daily self-improvement into character progression, with trading discipline as the primary attribute.** The user is the Hunter. Each day the System issues quests across five attributes, and the character grows only through real, measured improvement.

| # | Attribute | Real-life domain | Role |
| --- | --- | --- | --- |
| 1 | **Discipline (DIS)** | Trading, 5–8 PM IST window | **Primary.** Higher XP weight, its own dashboards, caps Hunter Rank, and doubles as Trading Rank for Dollar SL scaling |
| 2 | Strength (STR) | Exercise | Core |
| 3 | Communication (COM) | English | Core |
| 4 | Intelligence (INT) | NeetCode / DSA | Core |
| 5 | Analytical Thinking (ANA) | Aptitude | Core |

**Design principles.** When two rules conflict, the one higher on this list wins.

1. **Discipline over outcome.** P&L never enters any formula, gate, check or achievement. It is only displayed, in reviews. A profitable rule break is a failure, and a losing trade that follows every rule is a success. A correct no-trade day is disciplined behaviour.
2. **Honesty over streaks.** Logging a violation must never cost more than hiding it would. Violations hit only the Discipline quest and streak, while a logged session keeps the overall Hunter streak alive.
3. **Improvement over activity.** Level measures effort. Stats and ranks measure ability and require quality metrics and trials.
4. **Balance with priority.** Discipline weighs about 26% of quest XP, not 20%, and no single attribute can carry the Hunter Rank.
5. **Consistency without guilt.** Nothing earned is ever taken away. Misses cost streaks and weekly results only, with a floating rest day and recovery quests.
6. **Predictable rewards.** No random drops or loot boxes, and the daily XP cap stops grinding.

7) **Scaling is a permission, not a reward.** A higher Dollar SL is never rewarded with XP and never unlocked by profit. It is only ever an option you approve after a deliberate review, and stepping down is always allowed.

**Out of scope as product goals:** maximising trading profit, rewarding trade frequency, social features, and multiple users. The data model stays multi-user-ready.

## 2. User stories

One persona: **the Hunter**, a working engineer who trains five attributes daily, trades gold 5–8 PM IST, and uses the app mainly on mobile.

| ID | As the Hunter, I want to… | So that… |
| --- | --- | --- |
| US-01 | create my character and enter baseline benchmarks (push-ups, plank, squats, 2 km) | progress is measured against my real starting point |
| US-02 | configure Minimum / Standard / Bonus targets per category | quests match my real capacity |
| US-03 | see today's quest board with tiers, XP and progress | I know exactly what to do today |
| US-04 | log each activity in under 60 seconds | logging never becomes the reason I quit |
| US-05 | log NeetCode problems with difficulty, topic and independence | Intelligence reflects real solving ability |
| US-06 | learn words, take a spaced-repetition review quiz and log grammar and sentence practice | Communication reflects retention, not exposure |
| US-07 | log aptitude sessions with attempted, correct, time and topics | Analytical reflects accuracy and speed |
| US-08 | complete a trading discipline checklist after each session, or log a no-trade day | Discipline reflects rule-following, not P&L |
| US-09 | write a pre-session plan before 5 PM | I enter the window with intent |
| US-10 | see a dedicated Trading Discipline dashboard and weekly discipline report | I can spot patterns in my violations |
| US-11 | see Discipline prominently on my character dashboard | my primary attribute is always in front of me |
| US-12 | gain XP, level up, and see animated rewards | progress feels like a game |
| US-13 | rank up attributes by passing gates and Reassessment Trials | ranks mean real ability |
| US-14 | use one floating rest day per week | I can rest without breaking streaks |
| US-15 | recover a broken streak with a recovery quest | one bad day doesn't erase weeks of work |
| US-16 | keep my overall streak when I log a violation honestly | honesty is never punished more than hiding |
| US-17 | see weekly and monthly reports comparing all five attributes | I know what's improving and what I'm neglecting |
| US-18 | browse any past day | my history is preserved and reviewable |
| US-19 | unlock achievements and equip titles | milestones feel rewarding |
| US-20 | export all my data | my history is never locked in |

**Trading progression stories**

| ID | As the Hunter, I want to… | So that… |
| --- | --- | --- |
| US-21 | set my approved Dollar SL and my max daily loss as separate limits | per-trade and per-day risk are each exact |
| US-22 | record each trade's Dollar SL and size my quantity myself | risk is controlled in dollars, the way I actually trade |
| US-23 | configure the Dollar SL for each tier | future limits are my decision, not the app's |
| US-24 | take a Scaling Assessment once my Trading Rank allows | a higher Dollar SL is earned through consistent risk control |
| US-25 | approve, postpone or decline an increase, and step down any time | I'm never pushed into more exposure |
| US-26 | see my approved Dollar SL history | I can review my scaling decisions honestly |
| US-27 | have weekends free of trading quests but still train my other attributes | weekends build me up without touching my trading streak |
| US-28 | complete a Weekly Hunter Review that surfaces recurring patterns | I fix the same mistake once, not every week |

## 3. Gamification rules and Hunter XP

The System uses three separate measures, and none of them can substitute for another.

| Measure | Earned from | Drives | Never affected by |
| --- | --- | --- | --- |
| **Hunter XP** | Quest tiers, Daily Clear, streak multiplier, weekly challenges, achievements | Level | P&L, trade count |
| **Attribute XP (AXP)** | Quality of logged work (section 4) | Stats and part of attribute rank | Quest tier alone |
| **Gates + Trials** | Mastery metrics and timed assessments | Attribute rank-ups | XP amount alone |

### 3.1 Day templates

Every day has exactly **five quests, one per attribute**, drawn from that day's template. The trading schedule is configurable; the default is **Mon–Fri, 17:00–20:00 IST**. **Saturday and Sunday are automatically non-trading days:** there is no trading session, no journal is due, no violation can be recorded, and the Discipline streak is frozen.

| Day type | STR | COM | INT | ANA | DIS |
| --- | --- | --- | --- | --- | --- |
| **Trading day** (Mon–Fri) | Workout | New words + practice | New problems | Practice | **Trading Session** |
| **Saturday – Training Day** | Workout | Revise the week's vocabulary | Revise solved problems | Aptitude puzzles | **Discipline Study** (trading psychology / concepts) |
| **Sunday – Strategy & Recovery** | Recovery / stretching / light activity | Weekly English Assessment | Struggled DSA topic | Aptitude session | **Weekly Hunter Review** |
| **Market holiday** (on a weekday) | Workout | New words + practice | New problems | Practice | Discipline Study |
| **Rest day** (floating) | — | — | — | — | — |

**Rest on Sunday:** the Weekly Hunter Review can't be skipped, so it moves to Saturday and replaces Discipline Study that day.

### 3.2 Quest tiers and Hunter XP

Tiers replace each other rather than stacking. **Every Discipline quest pays 15 / 35 / 45 XP; every other quest pays 10 / 25 / 35 XP**, on every day type.

**Trading days**

| Quest | Minimum | Standard | Bonus |
| --- | --- | --- | --- |
| **\[DIS\] Trading Session** | Report submitted, zero major violations | Zero violations of any kind + journal. A disciplined abstention qualifies | Standard + pre-session plan before the window |
| \[STR\] Workout | 15 min of activity | Planned workout | Standard + extra session |
| \[COM\] Words + practice | Vocabulary revision quiz on 5 learned words | Vocabulary revision quiz (5+ learned words) + 5 new words with meaning and example usage + 1 grammar exercise + 3 professional sentence rewrites | Standard + 3 more new words, or a short professional writing piece |
| \[INT\] New problems | 1 problem | 5 problems | 7+ problems, or 5 + 2 revisions |
| \[ANA\] Practice | 10 min | 10 questions | 20 questions or a timed test |

**Saturday – Training Day**

| Quest | Minimum | Standard | Bonus |
| --- | --- | --- | --- |
| **\[DIS\] Discipline Study** | 15 min of study | 30 min + 3 key takeaways recorded | Standard + one takeaway linked to a past journal entry |
| \[STR\] Workout | 15 min of activity | Planned workout | Standard + extra session |
| \[COM\] Weekly vocabulary revision | Review 10 of this week's words | Quiz on all of this week's words | Standard + use 5 of them in sentences |
| \[INT\] Revision | 1 solved problem revised | 3 revised | 5 revised, or 3 + 1 new |
| \[ANA\] Puzzles | 10 min | 10 puzzles | 20 puzzles or a timed set |

**Sunday – Strategy & Recovery**

| Quest | Minimum | Standard | Bonus |
| --- | --- | --- | --- |
| **\[DIS\] Weekly Hunter Review** (5.6) | Auto-summary acknowledged + 1 written answer | All 8 review items done, mistakes tagged, next week's focus set | Standard + one rule or process change recorded, and last week's focus graded |
| \[STR\] Recovery | 10 min of stretching / mobility | 20–30 min of recovery or light activity | Standard + a 45-min walk or light session |
| \[COM\] Weekly English Assessment | Vocabulary quiz on the week's words | Quiz + grammar test + one short paragraph | Standard + rubric self-grade of the paragraph |
| \[INT\] Struggled topic | 1 problem on a weak topic | 3 problems on a topic the System flags (highest hint / solution rate) | 5 problems |
| \[ANA\] Aptitude session | 10 min | 10 questions | Timed test |

Discipline is **26%** of a Standard day's quest XP (35 ÷ 135) on every day type, against 18.5% for each other attribute. Weekend Discipline quests reward review and study, not trading, so no trading XP is earned or expected on weekends.

### 3.3 Daily Hunter XP formula

```latex
\text{DailyHXP} = \Big(\sum_{q \in \text{active quests}} \text{TierXP}_q + \text{ClearBonus}\Big) \times \text{StreakMult}(\text{Hunter streak})
```

- **ClearBonus:** +30 if every active quest is at Standard or better. +15 if every active quest is at Minimum or better. Otherwise 0. **A major violation forfeits the Clear Bonus**, because the Discipline quest is not completed.
- **StreakMult** uses the overall Hunter streak: 1–2 days ×1.00, 3–6 ×1.05, 7–13 ×1.10, 14–29 ×1.15, 30+ ×1.20. It applies only to daily quest Hunter XP and the Clear Bonus (weekend Discipline quests included). It never applies to one-off rewards or to AXP. Screens show base Hunter XP for each quest and show the multiplier once, against the day's quest total. One-off rewards (7.2) award Hunter XP only, never AXP. Rounding (OD-1): the day's Hunter XP is rounded half up to a whole number at reward finalization (165 × 1.05 = 173.25 → 173), and no fraction is ever stored. Timing (OD-2): the multiplier is calculated and applied only when the day's rewards finalize, never to an incomplete or provisional day. At finalization the Hunter streak is updated first, then the day's multiplier is read from the updated streak.
- **Daily ceiling:** (4 × 35 + 45 + 30) × 1.20 = **258 XP**. Extra work beyond Bonus earns AXP (within the AXP caps) but no extra Hunter XP. One-off rewards (weekly challenges, achievements, Reassessment Gates, Return of the Hunter, Dormant revival) are paid separately and are listed in section 7.

| Scenario | Calculation | Hunter XP |
| --- | --- | --- |
| Standard day, 5-day streak | (4×25 + 35 + 30) × 1.05 | **173** |
| All Minimum, 9-day streak | (4×10 + 15 + 15) × 1.10 | **77** |
| Perfect day, 30+ streak | (4×35 + 45 + 30) × 1.20 | **258** |
| Revenge trade, everything else Standard, 16-day streak | (4×25 + 0 + 0) × 1.15. The overall streak continues; Discipline streak resets | **115** |
| Correct no-trade day, everything else Standard, 5-day streak | (4×25 + 35 + 30) × 1.05, same as a trading day | **173** |

## 4. Character progression

### 4.1 Attribute XP (AXP)

A solid Standard day earns about 30 AXP per attribute. Quality, not time, sets the amount.

| Attribute | AXP formula | Daily cap |
| --- | --- | --- |
| **DIS** | Clean session or correct no-trade day = **30**. Minor violations only = **15**. Any major violation = **0**. Pre-session plan = **+5**. **Discipline Study = 5 / 10 / 15 and Weekly Hunter Review = 10 / 20 / 25 (Min / Std / Bonus). Weekend Discipline AXP never counts as a trading session. There is one Weekly Hunter Review per trading week and one Discipline Study per day; editing or redoing either never pays again** | 35 |
| STR | min(minutes, 90) ÷ 1.5 × intensity (light 0.5 / moderate 1.0 / hard 1.5) | 90 |
| COM | 2 per new word + 1 per correct review answer + 10 × grammar accuracy + 2 per sentence rewrite (max 5) | 60 |
| INT | Per problem: Easy 4 / Medium 8 / Hard 14, × independence (Independent 1.0 / Hint 0.6 / Solution 0.25). A revision solved independently pays 0.5 × base | 80 |
| ANA | Per correct answer: Level 1 = 3 / Level 2 = 5 / Level 3 = 8. Session accuracy ≥ 80% gives ×1.2 | 70 |

**Rank-adjusted AXP.** Work below your rank pays less AXP. Hunter XP is unaffected.

| Attribute rank | INT Easy / Medium / Hard | ANA Level 1 / 2 / 3 |
| --- | --- | --- |
| E–D | ×1.0 / 1.0 / 1.0 | ×1.0 / 1.0 / 1.0 |
| C | ×0.5 / 1.0 / 1.0 | ×0.5 / 1.0 / 1.0 |
| B | ×0.25 / 0.75 / 1.0 | ×0.25 / 0.75 / 1.0 |
| A–S | ×0.1 / 0.5 / 1.0 | ×0.1 / 0.5 / 1.0 |

**Stat value:** Stat = 10 + floor(√AXP). Every stat starts at 10. 900 AXP gives 40, and 10,000 gives 110.

### 4.2 Levels

```latex
\text{XP to next}(L) = 100 + 20(L-1) \qquad \text{Total to reach } L = 100(L-1) + 10(L-1)(L-2)
```

| Level | Total XP | Pace at \~179 XP/day (re-simulated with these rules) |
| --- | --- | --- |
| 10 | 1,620 | \~9 days |
| 25 | 7,920 | \~6 weeks |
| 45 | 23,320 | \~4.5 months |
| 70 | 53,820 | \~10 months |
| 100 | 106,920 | \~20 months |

### 4.3 Attribute ranks (E → S)

An attribute ranks up when **all three locks** open: AXP threshold, mastery gates, and a Reassessment Trial from C-Rank upward. When locks 1 and 2 open, the System spawns a **Reassessment Gate** quest worth 100 Hunter XP. A failed trial costs nothing and can be retried after 7 days.

|  | D | C | B | A | S |
| --- | --- | --- | --- | --- | --- |
| **AXP** | 600 | 2,000 | 5,000 | 10,000 | 20,000 |
| **DIS gates** | 10 disciplined sessions | 30 disciplined sessions, ≥85% adherence (last 20), 0 revenge trades (last 10) | 60 disciplined, ≥90% adherence (last 40), ≤1 major violation in 30 days | 120 disciplined, ≥95% adherence (last 60) | 250 disciplined, ≥97% adherence (last 100) |
| **DIS trial** | — | 10 disciplined sessions in a row | 20 in a row | 40 in a row | 60 in a row |
| **INT gates** | 30 solved, 10 independent | 100 solved, 40 Mediums independent, ≥50% independent (last 30) | 200 solved, 10 Hards independent, ≥65% independent (last 50), all 18 NeetCode topics | NeetCode 150 done, 25 Hards independent, ≥80% revision retention | 400 solved, 60 Hards independent |
| **INT trial** | — | 2 unseen Mediums ≤45 min each | 2 Mediums ≤25 min + 1 Hard ≤45 min | 2 Mediums + 1 Hard in 90 min | 3 contest problems in 90 min |
| **COM gates** | 100 words, ≥70% review accuracy | 300 words, ≥75% retention (30-day-old words), 10 grammar topics | 600 words, ≥80% retention, 25 grammar topics | 1,000 words, ≥85% retention | 1,500 words, ≥85% retention held 90 days |
| **COM trial** | — | 25-word random recall ≥80% | Rubric trial: professional email + rewrite set | Rubric trial: 2-min recorded explanation | Rubric trial: 5-min technical talk |
| **STR gates** | 20 Standard workouts | 60 workouts, ≥4/week over 8 weeks | 150 workouts, ≥4/week over 16 weeks | 300 workouts | 500 workouts |
| **STR trial** | — | Improvement Index ≥15% | ≥30% | ≥50% | ≥75% |
| **ANA gates** | 100 questions, ≥60% accuracy | 400 questions, ≥70% at Level 2, 4 of 6 areas | 1,000 questions, ≥75% at Level 2–3, all 6 areas | 2,000 questions, ≥80% at Level 3 | 3,000 questions, ≥85% at Level 3 |
| **ANA trial** | — | 20-question timed test ≥70% | 30 questions timed ≥75% | Full mock ≥80% | Hardest-tier timed test ≥85% |

A **disciplined session** is a verified session with status Disciplined (5.4). Only Mon–Fri trading sessions can be disciplined sessions; Unverified sessions never count. Weekend Discipline AXP helps the AXP lock but never counts toward session gates. Adherence % is defined in section 5.

**Strength Improvement Index.** Baselines are entered at onboarding: max push-ups, plank hold (seconds), max bodyweight squats, and 2 km run/walk time. A Strength Assessment quest appears every 4 weeks. The index is the average % improvement across the four tests; for the 2 km, improvement = (baseline time − new time) ÷ baseline time.

**Communication rubric (self-graded in MVP).** Grammar, Clarity, Vocabulary and Sentence construction are each scored 1–4. 1 = frequent errors, unclear. 2 = some errors, mostly understandable. 3 = minor errors, clear and professional. 4 = polished, precise, natural. A pass needs an average of ≥3.0 with no criterion below 2 (B-Rank), or ≥3.5 with none below 3 (A and S).

### 4.4 Hunter Rank

```latex
\text{HunterRank} = \min\big(\text{LevelRank},\ \text{MedianAttrRank},\ \text{WeakestAttrRank} + 1,\ \text{DisciplineRank}\big)
```

- **LevelRank:** Level 10 = D, 25 = C, 45 = B, 70 = A, 100 = S.
- **MedianAttrRank** and **Weakest + 1** together form Hunter Balance: they enforce balanced development across all five attributes.
- **DisciplineRank** (no +1) makes Discipline primary: **you can never be a higher-rank Hunter than your Discipline.** Other attributes are allowed one rank of slack; Discipline is allowed none. Discipline rank is also your Trading Rank (5.7), so the Hunter can never outrank the trader.
- The status screen always names the binding cap, for example *"Hunter Rank capped by DIS (D)"*.

Example: Level 50 (LevelRank B), with INT B, COM C, STR C, ANA C and DIS D. Median C, weakest + 1 = C, DisciplineRank = D. **Hunter Rank: D**, so Discipline is what's holding the Hunter back.

**Re-simulated first 30 days under these rules:** Level 20, 5,376 Hunter XP, **D-Rank Hunter**. STR, COM and DIS reach D-Rank, and INT and ANA end just under 600 AXP. The overall streak reaches 25 days because the day-17 revenge trade reset only the Discipline streak.

## 5. Trading Discipline and trading progression

**Every eligible trading day is one session, judged only on rule adherence and risk control. Dollar SL is the single risk parameter that scales, and it increases only through an optional assessment and your explicit approval.**

### 5.1 Trading schedule and session flow

- **Default schedule:** Monday–Friday, window 17:00–20:00 IST. Both are configurable, and market holidays can be added.
- **Saturday and Sunday are automatically non-trading days.** No session is created, no journal is due, nothing can become Unverified, no violation can be recorded, and the Discipline streak is frozen.
- **Off-schedule trade:** if you choose to report a trade on a non-trading day, it is recorded as an off-schedule incident, not a trading session, with status Violation (R1). It resets the Discipline streak and the scaling run, cancels eligibility, and counts in violation totals and major-violation gates. It doesn't change that day's quests or the Hunter streak, and it is left out of adherence % because no session exists. It stays in trading history (session calendar and violation log) and appears in that Mon–Sun week's Weekly Trading Discipline Report and Weekly Hunter Review. It fails that week's Unbroken Blade challenge, because it is a major violation. It can be reported from the Saturday and Sunday screens and from the Discipline dashboard. Late report (OD-4): there is no reporting deadline (OD-10), so an incident from any past week is accepted and recorded. If that week's Weekly Hunter Review was already submitted, the review is reopened and amended to include the incident. The original submission time is kept and the amendment is recorded, no extra review XP is paid, and the Discipline streak and scaling eligibility history are recalculated from the incident onward.

**Historical recalculation after a late incident (OD-8, OD-10).** Reward history and current status are kept separately.

- Reward history is never rewritten. Hunter XP, AXP and completed weekly rewards (including Unbroken Blade, 75, and Raid Clear, +100) are never subtracted or clawed back, and reward transactions are never edited or deleted.
- Current status is corrected. Affected weekly reports, the Discipline streak history and future scaling eligibility are recalculated from the incident onward.
- If an achievement's criteria are no longer met after recalculation, it is marked **Historically invalidated**. It keeps its original unlock date and reward record and is never deleted. If its criteria are met again later it is marked Restored, with no second reward (D34).
- Ranks already reached are kept (invariant 1).
- If scaling eligibility is invalidated, the OD-9 rules in 5.7 apply.

On each eligible trading day:

1. **Pre-session plan** (optional, before 17:00; earns the Bonus tier and +5 AXP): bias, key levels, setups allowed, max trades, and the Dollar SL you'll use.
2. **Trading window:** a countdown and an "in window" state.
3. **Post-session report:** the rule checklist, the **Dollar SL of each trade**, an optional stop reason and optional P&L. Editable until the day finalizes (6.1).
4. **Journal:** a short note, required for the Standard tier.

### 5.2 Risk parameters: Dollar SL and max daily loss

There are two separate concepts, both set by you and versioned.

| Parameter | Meaning | Current setting |
| --- | --- | --- |
| **Approved Dollar SL** | The most you may lose on **one trade** if its stop is hit. **You choose your quantity to fit it**; the app never calculates quantity | **Tier 1.** Maximum approved Dollar SL: $20. Lower amounts are allowed |
| **Max daily loss** | The most you may lose **in one day** across all trades | **Not set.** R3c is inactive until you set it, and only Dollar SL scaling stays locked until then. Discipline XP, AXP, ranks, achievements, Hunter Rank and weekly reviews all work normally |

- **Compliance:** every trade's Dollar SL must be ≤ the approved upper bound. Any lower amount is allowed and is never a violation; there is no minimum.
- **A higher Dollar SL is not an improvement.** Widening a stop after entry raises that trade's Dollar SL and is always a major violation (R3b).
- **The two limits are independent.** Several trades that each respect the Dollar SL can still breach the daily limit.
- **Changing limits:** raising the approved Dollar SL always goes through the scaling flow (5.7). Lowering either limit takes effect immediately. Setting max daily loss for the first time is immediate; raising it later always needs a trading review, a 24-hour cooling-off and explicit confirmation, but not a full Scaling Assessment.

* **Planned risk, not a guarantee:** Dollar SL is the risk you plan at entry. Slippage and gaps can make the realized loss larger. R3a checks the planned Dollar SL; slippage alone is never a Dollar SL violation (see Planned risk vs actual loss, 5.3).

### 5.3 Rule checklist (defaults, configurable)

| ID | Rule (answered Yes / No) | Severity |
| --- | --- | --- |
| R1 | All trades were on a scheduled day, inside the window | **Major** |
| R2 | Every trade matched my strategy / playbook setups | **Major** |
| R3a | Every trade's planned Dollar SL (stop placed at entry) ≤ my approved Dollar SL | **Major** (risk) |
| R3b | Stop loss set at entry and never widened or removed | **Major** (risk) |
| R3c | I never opened a trade whose planned Dollar SL could take the day's loss past my max daily loss (active once set) | **Major** (risk) |
| R4 | No impulsive trades (no FOMO, no chasing, no entry without my checklist) | **Major** |
| R5 | No revenge trades | **Major**, also tracked as its own counter |
| R6 | I stopped when required (daily loss limit reached or breached, even by slippage; max trades; or the plan said stop) | **Major** |
| R7 | I managed trades according to plan (no fear exits, no unplanned changes) | Minor |
| R8 | I didn't skip a valid playbook setup out of hesitation | Minor ("Hesitation") |
| J | Journal written | Minor; affects the quest tier only |

**Planned risk vs actual loss (decision OD-3).** Each trade records its planned Dollar SL and, optionally, its actual loss.

- A correctly placed stop that fills worse because of slippage or a gap is **not** a Dollar SL violation. The slippage is recorded on the trade.
- Widening or removing a stop is a violation (R3b).
- If the day's actual trading loss exceeds the max daily loss, the System records a **risk overrun** (OD-11). Then: (1) you acknowledge it; (2) trading stops for the rest of that trading day; (3) a short risk review is required before the next trading session, and that session is blocked until it is done (D33; trading anyway is logged as a risk-control bypass, a major risk-management violation); (4) the reason and whether slippage contributed are recorded. A risk overrun is not itself a violation and doesn't reset the Discipline streak. The violation rules apply only to behavior: continuing to trade after the limit is reached (R6), widening or removing a stop (R3b), or deliberately bypassing or manipulating risk controls (major risk violation). It stays visible in trading history, the risk panel, the weekly review and System Analysis.
- Trading on after the daily loss limit has been reached or breached is a violation (R6).

R3a–R3c are the **risk-management rules** used by the scaling checks. Rules can be added, edited or retired with a severity each, and past sessions keep the rule set that applied at the time.

### 5.4 Session statuses and outcomes

Every eligible session ends in exactly one of three **statuses**: **Disciplined**, **Violation** or **Unverified**. Non-trading days have no session and therefore no status.

| Outcome | Status | Condition | Quest tier | DIS AXP | Discipline streak | Patient Hunter credit |
| --- | --- | --- | --- | --- | --- | --- |
| Clean | Disciplined | Traded, all rules Yes | Standard (Bonus with plan) | 30 (+5) | +1 | — |
| Abstention – no valid setup / setup didn't meet strategy criteria / market conditions unclear | Disciplined | No trade, check-in inside the window, R8 = Yes | Standard (Bonus with plan) | 30 (+5) | +1 | **Yes** |
| Abstention – other reason (daily loss limit reached, or another legitimate reason written in one line, such as planned activity complete or not in the right state to trade) | Disciplined | No trade, reason recorded | Standard (Bonus with plan) | 30 (+5) | +1 | No |
| Minor slip (including Hesitation or a missing journal) | Disciplined | Only minor rules broken | Minimum | 15 | +1 | No |
| Violation | Violation | Any major rule broken | Failed (0 XP) | 0 | **Reset, unrecoverable** | No |
| Unverified | Unverified | No report on an eligible day by finalization | Failed (0 XP) | 0 | **Reset at finalization, unrecoverable** | No |

- A profitable trade with any major violation is a **Violation**. A losing trade with all rules followed is **Clean**.
- A disciplined abstention earns exactly what a clean trading session earns, so trade frequency is never rewarded.
- **Fear vs patience:** every abstention asks *"Did a valid playbook setup appear that you didn't take?"* Yes means R8 = No, which makes it a Minor slip (Hesitation) with no Patient Hunter credit.
- **Unverified is not a violation.** It is excluded from violation and revenge counts and from adherence. It still resets the Discipline streak and the scaling run.

### 5.5 Adherence

```latex
\text{Session adherence} = \frac{\text{rules followed}}{\text{rules applicable}} \qquad \text{Period adherence} = \text{mean over verified sessions}
```

### 5.6 Weekly Hunter Review (Sunday)

**The Weekly Hunter Review closes every trading week and pays Discipline XP (15 / 35 / 45) even though no trading happens on Sunday.** Friday finalizes at Sunday 03:00, so the review always sees a complete week.

| # | Review item | Source |
| --- | --- | --- |
| 1 | Trading sessions completed (verified / eligible) | Auto |
| 2 | Sessions that followed every rule | Auto |
| 3 | Revenge trades | Auto |
| 4 | Trades outside the window or schedule, including off-schedule incidents in that Mon–Sun week | Auto |
| 5 | Risk management: Dollar SL compliance (planned), stops widened or removed, daily loss vs limit, slippage and risk overruns (recorded, not violations) | Auto |
| 6 | Mistakes I made, tagged (FOMO, early entry, late entry, moved stop, overtrading, revenge, ignored plan, hesitation, custom) | You |
| 7 | What I learned this week | You |
| 8 | **Next week's focus**: one improvement, pinned to the Discipline dashboard all week and graded next Sunday | You |

**Pattern detection** (rule-based in MVP; a pattern is shown only when its evidence threshold is met):

- **Recurring mistake:** the same tag in ≥2 of the last 4 weeks.
- **Most-broken rule** over the last 4 weeks.
- **Day-of-week cluster:** ≥50% of violations on one weekday (minimum 3 violations).
- **Window timing:** violations concentrated in the first or last 30 minutes of the window.
- **After a stop-out:** violations in trades that followed a stopped-out trade the same session. This uses the trade's exit type (stop / target / manual), not P&L.
- **Focus follow-through:** the % of weekly focuses you graded as achieved.

The auto part (items 1–5 plus patterns) is the **Weekly Trading Discipline Report**. Tiers are defined in 3.2.

### 5.7 Trading Rank and Dollar SL scaling

**Trading Rank is the Discipline attribute rank.** Each step is separate:

1. A rank unlocks the *right to take* a Scaling Assessment.
2. Passing it unlocks only the *option* of the next Dollar SL tier.
3. Only your explicit approval changes your approved Dollar SL.

| Trading Rank | Stage | Scaling meaning (default; configurable) |
| --- | --- | --- |
| E | Beginner | Tier 1. Build the reporting and rule habits |
| D | Consistency | Hold your current Dollar SL. No scaling |
| C | Advanced Consistency | May take the **Tier 2** assessment |
| B | Controlled Scaling | May take the **Tier 3** assessment |
| A | Advanced Trader | May take the **Tier 4** assessment |
| S | Master Trader | May take the **Tier 5** assessment |

**Discipline and exposure are two independent dimensions.** Discipline rank (Trading Rank) and Hunter Rank are earned through behaviour only, and **no rank ever requires a higher Dollar SL tier**. S-Rank Discipline and S-Rank Hunter are fully reachable while staying at Tier 1 ($20 Dollar SL) forever. A rank only makes the next tier *available*; it never expects you to take it.

**Dollar SL tiers.** You configure them. Only Tier 1 is prefilled, and future amounts are never invented.

| Tier | Approved Dollar SL | Max daily loss | Required rank | Consistency period |
| --- | --- | --- | --- | --- |
| 1 | **Maximum $20; lower amounts allowed** (current) | Your setting (Not set) | E | — |
| 2 | You set (higher than Tier 1) | You set | C | 30 consecutive disciplined sessions |
| 3 | You set | You set | B | 40 |
| 4 | You set | You set | A | 60 |
| 5 | You set | You set | S | 80 |

Each tier's Dollar SL must be higher than the tier below; the app validates this. Max daily loss is set per tier, separately.

**Scaling Assessment.** It becomes available when your Trading Rank ≥ the tier's required rank **and** max daily loss is set.

*Automatic checks* (continuous; all must pass):

- A run of **consecutive disciplined, verified sessions at the current tier** ≥ the tier's consistency period. Weekends and holidays don't break the run, because it counts sessions, not days.
- That run implies 0 revenge trades, 0 risk-management violations (R3a–R3c), full strategy adherence (R2) and 0 Unverified sessions. Minor slips are allowed.

*Deliberate review* (required, self-attested). The System shows:

- the run's statistics, Dollar SL compliance, and stop-out frequency
- your P&L curve and drawdown, if you logged P&L (for **review only, never a gate**)
- the new tier in plain dollars: *"three full stop-outs in a row = $X; one max-loss day = $Y"*

You answer three prompts:

1. Can I accept those losses?
2. What will change in my execution at a larger Dollar SL?
3. What is my step-down trigger?

**Outcomes and approval:**

- **Pass** gives *Eligible for Tier N*, which lasts as long as the consecutive run stays unbroken (no day-based expiry). Any major violation or Unverified session cancels it.
- **Fail** shows which checks failed. There is no cooldown, because the checks run continuously.
- **Approve:** one explicit approval on a full-screen summary of the new Dollar SL and daily limit in $, then a **24-hour cooling-off**. The tier activates at the first 03:00 after cooling-off and can be cancelled until then. **"Not now" is always available, and staying at your current Dollar SL indefinitely is fully supported.** You get one eligibility notice, then no nagging.
- **Probation:** the first 10 eligible trading sessions at a new tier. A risk-management violation prompts a one-tap step-down recommendation. It is never automatic. What counts (OD-6): a verified session without a major violation counts, including a disciplined no-trade session with a check-in inside the approved window, the report submitted and the reason recorded. An Unverified session, an off-schedule incident or a Violation doesn't count.
- **Step down:** any time. It is immediate for future trades and needs no assessment. Returning to a tier within 60 calendar days of the date you stepped down from it needs a shortened run of 10 consecutive disciplined eligible trading sessions (OD-7). After 60 days, the full assessment applies. All other scaling requirements count eligible trading sessions, not days.

**Eligibility invalidated by a late incident (OD-9).** The System never keeps a higher Dollar SL tier whose eligibility has been invalidated.

- **During cooling-off:** the pending upgrade is cancelled and the current scaling run is reset. You are notified, with the incident that invalidated eligibility named.
- **After activation (including probation):** the tier reverts immediately to the previous approved Dollar SL and the current scaling run is reset. You are notified with the reason. Hunter XP, AXP, attribute ranks and other progression are unchanged.
- The revert is not a new trading violation. It is marked as a System revert in the tier history and doesn't start a 60-day re-entry window, so the normal requirements for that tier apply.

**Scaling safety rules** (they override everything else):

1. Raising your Dollar SL, passing an assessment or changing tiers earns **0 Hunter XP, 0 AXP and no achievements or titles**.
2. P&L never enters any check. Profit cannot unlock a tier, and losses cannot remove one.
3. A losing day, week or month never reduces level, XP, stats, ranks or tier. A tier changes only by your own choice.
4. Any risk-management violation, revenge trade or Unverified session resets the run and cancels eligibility.
5. A higher Dollar SL is never mandatory and is never applied automatically, and the System never suggests it beyond the single eligibility notice.
6. Every increase needs a deliberate review, explicit approval and a cooling-off period.
7. Stepping down is always available and never penalised.
8. Raising the approved Dollar SL anywhere, including in Settings, is a scaling request.

### 5.8 Trading Discipline dashboard

- **Header:** Trading / Discipline rank, stat, Discipline streak (sessions), days since the last revenge trade.
- **Today:** trading day or non-trading day, window countdown, plan and report status.
- **This week's focus**, from the last Weekly Hunter Review.
- **Adherence:** 7-session and 30-session %, with a trend.
- **Violations by rule** for the last 30 sessions. Unverified sessions are shown separately.
- **Risk panel:** each trade's planned Dollar SL vs the approved amount, actual loss and slippage where entered, daily loss vs limit, risk overruns, stops widened or removed.
- **Session calendar** colored by outcome, with weekends shown as non-trading days.
- **Patterns**, from 5.6.
- **Outcome vs P&L matrix** (only if P&L is logged). Disciplined losses are labeled successes.

### 5.9 Trading Progression screen

**Banner, always visible:** *"A higher Dollar SL is a permission you grant yourself, not a measure of skill. Staying where you are is always a valid choice."*

- Current Trading Rank and tier
- **Current approved Dollar SL** and max daily loss (or "Not set")
- **Next available Dollar SL tier** ("Not configured" if you haven't set it)
- **Requirements for the next tier**, each with its status
- **Scaling Assessment progress:** the consecutive disciplined run vs the required count
- Eligibility status: Not eligible (with reason) / Eligible until a date / Cooling off / Probation
- Discipline streak and total disciplined sessions
- **History chart:** a step line of approved Dollar SL and max daily loss over time, with every approval, step-down and System revert (OD-9) marked
- Actions: start review, approve, not now, step down, edit tiers

## 6. Streaks, rest day and recovery

### 6.1 Day boundary and finalization

- A day is a calendar day in the configured timezone (default **Asia/Kolkata**). It resets at a configurable time, default **03:00 IST, so a trading day runs 03:00–03:00 and late-night journals stay with that day's session**.
- **Day D stays editable until the end of D+1**, then it is **finalized**. Until day D finalizes, its quest rewards (Hunter XP and AXP), streak changes and challenge results are pending. Screens show them as pending next to the last finalized streak. At finalization they are calculated, multiplied, rounded and credited once, so an edit during the grace period never has to take back credited XP. This gives late logging a 24-hour grace period.
- A timezone change applies from the next day onward. Past days are never re-bucketed.

### 6.2 Streak types

| Streak | A day or session counts when… | Breaks when… | Frozen on |
| --- | --- | --- | --- |
| **Hunter streak** (overall) | Every active non-DIS quest is at Minimum or better **and** the Discipline quest is **logged** (any outcome, including a Violation) | Any active quest is missing at finalization (including an Unverified session) | Rest day |
| **Discipline streak** | A trading session is disciplined (Clean, Abstention or Minor slip) | A **Violation**, or an Unverified session once its grace period expires **(both reset it, and neither can be recovered**) | Weekends, market holidays, rest day |
| **STR / COM / INT / ANA streaks** | That quest is at Minimum or better | That quest is missed | Rest day |

**Each streak follows its own schedule.** The Hunter streak and the STR / COM / INT / ANA streaks follow the day templates in 3.1, so Saturday's Discipline Study and Sunday's Weekly Hunter Review count like any other quest for the Hunter streak. The **Discipline streak counts eligible trading sessions only**: disciplined sessions Monday to Friday make a streak of 5. Saturday and Sunday neither add to it nor break it, and a disciplined Monday makes it 6.

The Hunter streak drives the XP multiplier. The Discipline streak drives Discipline achievements and the C+ Discipline trials. A record of the best streak is kept for every streak type.

### 6.3 Floating rest day

- **One per week (Mon–Sun)**, on any day you choose. Unused rest days don't carry over.
- You must declare it **before that day resets** and before any quest is logged that day. It cannot be applied retroactively during the grace period.
- Effects: all streaks freeze, the day doesn't count as failed, and it pays no quest XP or Clear Bonus.
- **Rest on a trading day** means no session is expected. If you do trade on a declared rest day, the session must be logged and is judged normally; only the Discipline part of the rest day is cancelled.

### 6.4 Missed day

The Hunter streak resets to 0, and the streak of each missed attribute resets too. Quests you did complete still pay XP. Nothing previously earned is removed.

### 6.5 Recovery quest: "Arise"

- **Offered** on the first active day after the Hunter streak breaks.
- **Condition:** every active quest at Standard or better that day. For Discipline, that means a Clean session or a correct abstention, plus the journal.
- **Effect:** the Hunter streak is restored to its pre-break value, +1. Attribute streaks broken on the missed day are restored too. The **Discipline streak is never restored. Otherwise, skipping the log would protect it better than logging a violation honestly.**
- **Limit:** once per 14 days. A break inside that window is final.

### 6.6 Return of the Hunter

After 3 or more consecutive missed days, the first day back needs only Minimum on all active quests to count as a Daily Clear. It pays a one-time **+50 Hunter XP**, at most once per 30 days.

### 6.7 Dormant attributes (no decay)

An attribute with 0 AXP for 4 consecutive active days becomes **Dormant**: its panel dims and the System flags it. The first quest completed in that attribute pays a **+15 Hunter XP** revival bonus. Stats and ranks never decrease.

## 7. Weekly challenges, achievements and one-off rewards

### 7.1 Weekly challenges (Mon–Sun, settled when Sunday finalizes)

Each completed challenge pays **75 Hunter XP**. Completing all five pays a further **+100** (Weekly Raid Clear), so the maximum is **475 per week**.

| Challenge | Target (default Standards) | Quality bar |
| --- | --- | --- |
| **Unbroken Blade (DIS)** | Every trading session of the week verified | Zero major violations |
| Iron Week (STR) | 5 workouts at Standard | — |
| Lexicon Hunt (COM) | 25 new words | Review accuracy ≥75% |
| Dungeon Sweep (INT) | 25 problems | ≥30% independent |
| Mind Gate (ANA) | 5 sessions | ≥65% accuracy |

- Targets are calculated from your Standard settings × 5 days, leaving room for one rest day and one Minimum-only day. Unbroken Blade uses the actual trading sessions in the week, excluding market holidays and a weekday rest day.
- The quality bars rise with attribute rank: +5 percentage points per rank above D.

### 7.2 One-off Hunter XP rewards (outside the daily ceiling)

| Source | Hunter XP |
| --- | --- |
| Weekly challenge | 75 each, +100 for all five |
| Achievement | Common 25 / Rare 50 / Epic 100 |
| Reassessment Gate passed (rank-up) | 100 |
| Return of the Hunter | 50, max once per 30 days |
| Dormant revival | 15 |

### 7.3 Achievements

Discipline achievements come first. **None of them uses P&L.** They reward the behaviour, and the weekly XP stays modest.

| Achievement | Condition | Tier | Title |
| --- | --- | --- | --- |
| **Master of Discipline** | Discipline streak reaches 30 sessions | Epic | "Master of Discipline" |
| **Emotionless Hunter** | 30 calendar days with no revenge trade and ≥15 logged sessions in that span | Rare | "Emotionless" |
| **Rule Keeper** | 20 Clean sessions (every rule Yes), cumulative | Rare | — |
| **Patient Hunter I / II / III** | 1 / 10 / 25 abstentions that earned Patient Hunter credit (5.4) | Common / Rare / Epic | "Patient Hunter" at III |
| **Unbroken Weeks I / II / III** | 1 / 4 / 12 Unbroken Blade weeks | Common / Rare / Epic | "Unbroken" at III |
| **Planned Hunter** | 20 pre-session plans saved before the window | Rare | — |
| First Blood | First quest completed | Common | — |
| The Weakest Hunter | Onboarding and baselines complete | Common | "Awakened" |
| Unstoppable / Relentless | Hunter streak of 7 / 30 days | Common / Epic | "Relentless" |
| Arise | Streak restored with a recovery quest | Common | — |
| Double Dungeon | Every active quest at Bonus on one day | Rare | — |
| Iron Body I / II / III | 20 / 100 / 300 Standard workouts | Common / Rare / Epic | "Iron Body" at III |
| Wordsmith I / II / III | 100 / 500 / 1,000 words at ≥75% retention | Common / Rare / Epic | "Silver Tongue" at III |
| Problem Solver I / II / III | 100 / 300 / 500 problems | Common / Rare / Epic | — |
| Lone Solver | 50 Mediums solved independently | Rare | "Solo Player" |
| Sharp Mind | Timed aptitude test ≥90% | Rare | — |
| Balanced Hunter | All five attributes at D-Rank or higher | Rare | — |
| Monarch's Domain | All five attributes at B-Rank or higher | Epic | "Monarch" |

Titles are cosmetic: you equip one, and it shows on your profile. No title ever names a rank, so a title can't be confused with your Hunter Rank. No achievement, title or XP is ever tied to position size, tier changes or Scaling Assessments (5.7).

## 8. Consistency matrix

**This table is the source of truth: every event has exactly one effect on each system.** Engineering tests are written directly from its rows (section 13).

| Event | Hunter XP | AXP | Hunter streak | Discipline streak | Other attribute streak | Clear Bonus | Scaling run |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Non-DIS quest at Min / Std / Bonus (any day template) | 10 / 25 / 35 | Per formula | Counts | — | +1 | Eligible | — |
| Non-DIS quest missed | 0 | 0 | **Breaks** | — | Resets | Lost | — |
| Clean session (Mon–Fri) | 35 (45 with plan) | 30 (+5) | Counts | +1 | — | Eligible | +1 |
| Disciplined abstention (Mon–Fri) | 35 (45 with plan) | 30 (+5) | Counts | +1 | — | Eligible | +1 |
| Minor slip (incl. Hesitation, no journal) | 15 | 15 | Counts | +1 | — | Eligible (Min level) | +1 |
| **Violation**, including a profitable one | 0 | 0 | **Counts** (reported honestly) | **Resets, unrecoverable** | — | Lost | **Resets; cancels eligibility** |
| Risk-management violation (R3a–R3c) | Same as Violation. During probation it also triggers a step-down recommendation |  |  |  |  |  |  |
| Revenge trade | Same as Violation, plus the revenge counter +1 and the Emotionless Hunter timer reset |  |  |  |  |  |  |
| **Unverified** session (eligible day, grace expired) | 0 | 0 | **Breaks** | **Resets, unrecoverable** | — | Lost | **Resets; cancels eligibility.** Not counted as a violation |
| Saturday / Sunday / holiday with no trade report | **No effect** (no session exists) | — | — | **Frozen** | — | — | **Frozen** |
| Discipline Study or Weekly Hunter Review at Min / Std / Bonus | 15 / 35 / 45 | 5 / 10 / 15 or 10 / 20 / 25 | Counts | **Unchanged** | — | Eligible | Unchanged |
| Discipline Study or Weekly Hunter Review missed | 0 | 0 | **Breaks** | **Unchanged** | — | Lost | Unchanged |
| Off-schedule trade reported (weekend or holiday) | Incident, not a session: no XP change, that day's quests and the Hunter streak unaffected, Discipline streak and scaling run reset (unrecoverable), counted as a major violation |  |  |  |  |  |  |
| Floating rest day | 0 | 0 | Frozen | Frozen | Frozen | n/a | Frozen |
| Arise success | Normal day XP | Normal | Restored + 1 | Not restored | Restored | Normal | Not restored |
| Trial failed | 0 | 0 | — | — | — | — | — |
| Assessment passed, Dollar SL increase approved, or step down | **No effect** | **No effect** | **No effect** | **No effect** | **No effect** | **No effect** | Tier and limits only |
| P&L entered, or a losing day, week or month | **No effect** | **No effect** | **No effect** | **No effect** | **No effect** | **No effect** | **No effect** (shown in reviews only) |

**Invariants**, which must hold in every state:

1. No event ever decreases Hunter XP, level, AXP, stats or ranks. The Dollar SL tier changes only by your own action, with one exception: the System reverts a tier whose eligibility a late incident has invalidated (OD-9, 5.7). That revert never removes Hunter XP, AXP, stats or ranks.
2. Reporting honestly is never worse than not reporting. A reported violation keeps the Hunter streak, and an Unverified session breaks it. The Discipline streak and the scaling run reset either way.
3. A disciplined abstention and a clean trading session produce identical effects.
4. Non-trading days can never create a session, an Unverified status, a violation or a Discipline streak change, unless you report an off-schedule trade.
5. Daily quest Hunter XP never exceeds 258. One-off rewards are listed in 7.2 and paid separately.
6. Hunter Rank ≤ Discipline rank = Trading Rank.
7. A higher Dollar SL never earns XP, AXP, achievements or titles. P&L never enters any check.
8. No Dollar SL increase happens without all of: the rank requirement, the automatic checks, the deliberate review, explicit approval and the 24-hour cooling-off.
9. Changes to rules, targets and limits apply forward. Raising the approved Dollar SL anywhere is a scaling request, and finalized days are never silently recalculated. The one recorded exception is a late incident report (OD-4), which amends Discipline streak and scaling history with timestamps.

10) No rank, achievement or quest requires a Dollar SL tier above Tier 1. Exposure and discipline are independent.
11) An unset max daily loss locks only Dollar SL scaling; every other system works normally.

## 9. Screens, dashboards and reports

Requirement-level only. Layouts and the visual system are defined in Stage 4. The app is mobile-first, with a bottom navigation of five tabs: **Status, Quests, Discipline, Reports, Profile**.

| Screen | Must show |
| --- | --- |
| **Status** (home) | Character name, title, level + XP bar, Hunter Rank and its binding cap, **Discipline panel first and largest** (rank, stat, Discipline streak, today's session state), the other four stats, Hunter streak, today's quest progress |
| **Quest Board** | Today's active quests with tier progress (Min / Std / Bonus), XP per tier, one-tap logging, rest day control, Arise or Return banners when active |
| **Log flows** (one per category) | STR: type, minutes, intensity. COM: words, review quiz, grammar, rewrites. INT: problem, difficulty, topic, independence, revision flag. ANA: attempted, correct, time, level, topics. DIS: plan, checklist, Dollar SL per trade, abstention or stop reason, hesitation question, journal, optional P&L |
| **Trading Discipline dashboard** | Everything in section 5.8. It sits on the Discipline tab next to Trading Progression |
| **Attribute detail** (per attribute) | Stat, AXP, rank, gate checklist with progress, trial status, attribute streak, 30-day AXP trend |
| **Achievements** | Unlocked with dates, locked with progress bars, title selector. An achievement a late incident has invalidated shows a "Historically invalidated" tag with its original unlock date (OD-8) |
| **History** | Calendar. Tapping any day shows its quests, logs, XP and outcomes. Finalized days are read-only |
| **Reports** | Weekly System Report, Weekly Trading Discipline Report, Monthly Report |
| **Onboarding** | Name, timezone, day reset time, trading window, rule checklist, trading schedule (default Mon–Fri), Tier 1 maximum approved Dollar SL ($20; lower amounts allowed), optional max daily loss, Standards per category, Strength baselines, starting vocabulary list |
| **Settings** | Targets, trading rules and severities, window, rest day preference, market holidays, reminders, export / backup |

**Trading Progression** (Discipline tab, second view) must show everything in section 5.9, including the limits history chart and the always-visible banner that a higher Dollar SL is optional and is not itself improvement. The approval flow is a full-screen, explicit approval screen that shows the new limits in $ and needs a deliberate confirm, never a passive tap.

**Quest Board** shows the day's template name (*Trading Day*, *Saturday – Training Day* or *Sunday – Strategy & Recovery*). On weekends it says plainly that there is no trading today and the Discipline streak is paused. **Weekly Hunter Review** is a guided Sunday screen: auto-filled items 1–5, detected patterns, mistake tags, learnings, and next week's focus (5.6).

**System feedback events** (animated, skippable): quest complete, tier up, level up, rank up, achievement unlocked, streak milestone, and Weekly Raid Clear. Violations get a calm, non-celebratory System message and never a penalty animation.

### Reports

| Report | When | Contents |
| --- | --- | --- |
| Weekly Trading Discipline Report | Sunday, at finalization | Section 5.6 |
| Weekly System Report | Sunday, at finalization | Hunter XP and levels gained, challenge results, quest completion by tier per attribute, streaks, neglected attributes, suggested target changes (accept / reject) |
| **Monthly Report** | 1st of each month | Per attribute: AXP gained, stat change, rank progress %, gate progress, quest completion rate by tier, and comparison to last month. **Discipline section first**: adherence trend, violations by rule, revenge-free days, abstentions. A Hunter Balance view of all five attributes on one chart, plus two callouts based on Standard quest completion rate (OD-5). Most improved consistency is the largest percentage-point gain vs the previous month, needing ≥8 eligible quest opportunities in both months. Most neglected is the lowest rate this month, needing ≥8 opportunities this month. Either shows "Insufficient data" below its minimum. A trading section covers the current tier, scaling run progress and any limit changes that month (shown neutrally, never as achievements) |

### System Analysis (Reports tab, rule-based in MVP)

**SYSTEM ANALYSIS turns your history into plain-language findings for every attribute.** Each finding shows a status (Improving, Declining, Needs attention or Insufficient data), the evidence, sample size and observation period it is based on, and an optional suggested quest. Insights never change XP, AXP, streaks or ranks.

| Finding | Rule | Minimum data | Example |
| --- | --- | --- | --- |
| Vocabulary retention trend | Review accuracy over the last 4 weeks vs the 4 weeks before; reported when the change is ≥5 points | 40 reviews in each window | "Retention down 72% → 64%. 18 words are due for review." |
| DSA difficulty needing revision | Hint + solution rate by difficulty, last 20 problems at that difficulty; flagged at ≥50% | 10 problems at that difficulty | "Medium problems need revision: 11 of 18 needed help." |
| DSA topic gap | Topic with the highest help rate | 5 problems in the topic | "Graphs: 60% needed help." |
| Trading discipline trend | Adherence over the last 20 sessions vs the 20 before (≥3 points), plus the change in violation count | 10 sessions in each window | "Discipline improved: 88% → 95%, violations 4 → 1." |
| Exercise consistency | Standard workouts per week, last 4 weeks vs the 4 before, plus the latest Improvement Index | 4 weeks in each window | "Up from 3.5 to 4.5 workouts per week." |
| Aptitude accuracy and speed | Accuracy and seconds per question, last 4 weeks vs the 4 before | 100 questions in each window | "Accuracy 58% → 66%, 10 s faster per question." |
| Balance | The attribute with the lowest AXP growth this month, or any Dormant attribute | — | "Analytical gained the least AXP this month." |

## 10. Functional requirements

Priorities: **Must** = MVP blocker. **Should** = MVP if time allows. **Could** = post-MVP.

| ID | Requirement | Priority |
| --- | --- | --- |
| **Onboarding & settings** |  |  |
| FR-01 | Onboarding captures name, timezone, day reset time, trading window, risk limits, rule checklist + severities, Standards per category, Strength baselines | Must |
| FR-02 | Edit targets, rules, window and holidays in Settings; changes apply from the next day | Must |
| FR-03 | Categories, quests and rules are stored as data, not hard-coded, so new categories can be added without schema changes | Must |
| **Quests & logging** |  |  |
| FR-04 | Generate each day's five quests from its template (trading day, Saturday Training Day, Sunday Strategy & Recovery, market holiday, rest) per 3.1, with configurable templates and trading schedule | Must |
| FR-05 | Tier evaluation (Min / Std / Bonus) from logged data, with live progress | Must |
| FR-06 | Log flows for all five categories, completable in ≤60 s for a typical entry | Must |
| FR-07 | Vocabulary bank with a spaced-repetition review quiz (Leitner boxes at 1 / 3 / 7 / 21 days) | Must |
| FR-08 | NeetCode log with problem name/link, difficulty, topic, independence, revision flag | Must |
| FR-09 | Aptitude session log with attempted, correct, time, level, topic areas | Must |
| FR-10 | Edit or delete any log until the day finalizes | Must |
| **Trading Discipline** |  |  |
| FR-11 | Pre-session plan, post-session checklist, abstention flow with reason, window check-in timestamp and hesitation question, journal, optional P&L | Must |
| FR-12 | Session status (Disciplined / Violation / Unverified) and outcome classification per section 5.4 | Must |
| FR-13 | Trading Discipline dashboard per section 5.8 | Must |
| FR-14 | Weekly Trading Discipline Report per section 5.6 | Must |
| FR-15 | Configurable rule set with versioning, so past sessions keep their original rules | Must |
| **Progression engine** |  |  |
| FR-16 | Hunter XP, Clear Bonus, streak multiplier and daily ceiling per section 3 | Must |
| FR-17 | AXP per section 4.1, including rank-adjusted multipliers and daily caps | Must |
| FR-18 | Levels, stats, attribute ranks (AXP + gates + trials) and Hunter Rank with its binding cap | Must |
| FR-19 | Reassessment Trials: spawn when eligible, record pass/fail, 7-day cooldown | Must |
| FR-20 | All streak types, floating rest day, finalization, Arise, Return of the Hunter, Dormant per section 6 | Must |
| FR-21 | Weekly challenges and Weekly Raid Clear per section 7.1 | Must |
| FR-22 | Achievements and titles per section 7.3 | Must |
| FR-23 | Every XP and AXP change is written to a ledger with its reason, so every number is explainable | Must |
| **Reports & history** |  |  |
| FR-24 | History calendar with a full day view | Must |
| FR-25 | Weekly System Report with accept/reject target suggestions | Must |
| FR-26 | Monthly Report comparing all five attributes | Must |
| FR-27 | Strength Assessment quest every 4 weeks; Improvement Index chart | Must |
| **Experience** |  |  |
| FR-28 | Solo Leveling–style System notifications and animations for the feedback events in section 9 | Must |
| FR-29 | Reminders: pre-session plan (16:30), window open (17:00), checklist (20:15), evening log nudge (21:30); all configurable | Should |
| FR-30 | Export all data (JSON + CSV) and import from backup | Must |
| FR-31 | Self-graded rubric trials for COM | Must |
| FR-32 | Shadow Army (failed problems and words extracted on independent recall) | Could |
| FR-33 | MT5 / Gold Trade Journal integration that auto-verifies R1, R3 and R6 | Could |
| FR-34 | Built-in aptitude question bank and LLM grading | Could |

**Trading progression and risk (all Must)**

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-35 | Two separate, versioned limits: approved Dollar SL (per trade) and max daily loss (may be "Not set") | Must |
| FR-36 | Trading schedule (default Mon–Fri) and market holidays. Non-trading days never create sessions, Unverified statuses or violations | Must |
| FR-37 | Dollar SL entered per trade; R3a is auto-checked against the approved Dollar SL, and the user confirms R3b/R3c | Must |
| FR-38 | User-configured Dollar SL tiers 1–5 (Dollar SL, max daily loss, required rank, consistency period); Dollar SL must rise tier over tier | Must |
| FR-39 | Scaling Assessment: unlocks on rank + daily loss set; continuous run check; deliberate review with the three prompts; pass/fail with reasons | Must |
| FR-40 | Approval flow: single explicit approval, 24-hour cooling-off, activation at the next 03:00, cancellable; "Not now" with no nagging | Must |
| FR-41 | Probation tracking for 10 eligible trading sessions, with a step-down recommendation on a risk violation (never automatic) | Must |
| FR-42 | Step down any time; shortened re-entry within 60 days | Must |
| FR-43 | Trading Progression screen with the Dollar SL and daily-loss history step chart (5.9) | Must |
| FR-44 | Weekly Hunter Review: auto items 1–5, mistake tags, learnings, next week's focus, focus grading | Must |
| FR-45 | Rule-based pattern detection per 5.6, shown in the review and on the dashboard | Must |
| FR-46 | Engine guard: tier, limit and assessment events can never create XP, AXP, achievement or title ledger entries | Must |
| FR-47 | Raising the approved Dollar SL anywhere routes into the scaling flow. Raising max daily loss after first setting it needs a trading review, 24-hour cooling-off and explicit confirmation | Must |

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-48 | System Analysis: rule-based findings per section 9, recomputed when each day finalizes, each with status, evidence, window and an optional suggested quest | Must |
| FR-49 | Dedicated trading session report flow and a separate no-trade report flow (reason, window check-in, hesitation question, note) | Must |
| FR-50 | Profile & Settings: schedule, trading days, Dollar SL tiers, daily loss limit, quest targets per tier, rest day preference, notifications, export / backup | Must |

## 11. Non-functional requirements and data persistence

| ID | Area | Requirement |
| --- | --- | --- |
| NFR-01 | Platform | Mobile-first responsive web app, installable as a PWA. Works on current Chrome (Android) and Safari (iOS) as well as desktop |
| NFR-02 | Offline | Logging works offline and syncs on reconnect. Conflicts resolve last-write-wins per log entry |
| NFR-03 | Speed | Quest Board interactive in <2 s on 4G. Saving a log takes <300 ms perceived |
| NFR-04 | Logging effort | A typical entry takes ≤60 s and ≤6 taps for STR, ANA and DIS. Each NeetCode problem takes ≤30 s |
| NFR-05 | Time correctness | All day bucketing uses the configured timezone and reset time. Timestamps are stored in UTC along with the timezone in effect |
| NFR-06 | Determinism | The progression engine is a pure function of (logs + rule version). Replaying the logs reproduces every XP, streak and rank exactly |
| NFR-07 | Auditability | Every XP/AXP change has a ledger entry with its source event and rule ID. Totals = sum of the ledger |
| NFR-08 | Durability | No data loss across app restarts, device changes or deploys. Automated daily backup plus manual export (FR-30) |
| NFR-09 | Security & privacy | Single user, private by default, HTTPS only, simple auth (passcode or magic link). No third-party analytics on trading data |
| NFR-10 | Multi-user readiness | Every record carries a user\_id. No global singletons in the schema |
| NFR-11 | Extensibility | New categories, quests, rules and achievements are added as data or config, without engine rewrites |
| NFR-12 | Accessibility | WCAG AA contrast on the dark theme, reduced-motion mode that disables animations, tap targets ≥44 px |
| NFR-13 | Cost | Runs on free or low-cost tiers. Target: under ₹500/month at single-user scale |
| NFR-14 | Testability | Every row of the consistency matrix (section 8) and every invariant has an automated test |

### Data model (logical)

| Entity | Purpose |
| --- | --- |
| User, Settings (versioned) | Profile, timezone, reset time, window, preferences |
| Category, QuestDefinition (versioned targets) | Data-driven categories and tier thresholds |
| DayRecord | Day type, rest flag, finalization state, active quests |
| ActivityLog + typed details (Workout, VocabEntry, ReviewEvent, GrammarExercise, ProblemAttempt, AptitudeSession) | Raw user input, the source of truth |
| TradingRuleSet (versioned), Rule, TradingSession, ChecklistAnswer, SessionPlan | The discipline system |
| StrengthBaseline, StrengthAssessment | The Improvement Index |
| XpLedgerEntry | Every Hunter XP / AXP change, with its reason |
| StreakState, RankState, TrialAttempt | Derived progression state, rebuildable from logs |
| Achievement, AchievementUnlock, Title | Rewards |
| ReportSnapshot | Frozen weekly and monthly reports |

Added for trading progression: **TradingSchedule** (trading weekdays, window, holidays), **RiskProfile** (versioned approved Dollar SL and max daily loss), **TradeEntry** (Dollar SL, exit type stop / target / manual, optional P&L), **DollarSlTier** (user-configured, versioned), **ScalingAssessment** (run snapshot, checks, review answers, result), **TierChange** (from, to, type approve / step down / limit edit, approved at, effective at; append-only, drives the history chart), **WeeklyReview** (auto snapshot, mistake tags, learnings, focus, focus grade), **DayTemplate** (quest set per day type).

**Persistence rule:** raw logs are the source of truth. All derived state (XP, streaks, ranks) can be rebuilt from them, so a bug fix can be replayed safely. Finalized days are only recomputed through an explicit, logged recompute.

## 12. MVP scope and future enhancements

**MVP = every Must in section 10.** That means the full progression engine, all five log flows, the complete Trading Discipline system, weekly and monthly reports, and export. It runs for one user on mobile.

| In MVP | Not in MVP (and why) |
| --- | --- |
| Five fixed categories, but defined as data | A UI for creating custom categories. The data model supports it; the editor comes later |
| Manual trading checklist with optional P&L | MT5 auto-verification and Gold Trade Journal sync (FR-33) |
| Self-graded COM rubric trials | LLM grading (FR-34) |
| Aptitude session logging | A built-in question bank and timed tests inside the app (FR-34) |
| Vocabulary spaced-repetition quiz | AI-generated words and example sentences |
| Reminders (Should) | Smart reminders based on behaviour |
| — | Shadow Army (FR-32). The fields it needs (independence, revision, quiz misses) are captured from day one |

**Trading progression is fully in MVP:** Dollar SL and daily-loss limits, user-configured Dollar SL tiers, Scaling Assessments, the approval and step-down flows, the history chart, weekend templates, and the Weekly Hunter Review with rule-based patterns. It runs on manually reported trade data, so nothing waits on MT5.

**Future enhancements, in suggested order:**

1. **MT5 integration** (FR-33). It reads trades from the account read-only and never places or modifies orders.
   - Auto-fill each trade's Dollar SL (from stop and volume), entry and exit times, exit type and P&L.
   - Auto-verify R1 (schedule and window), R3a (Dollar SL ≤ approved), R3b (stop set at entry and never widened), and R3c and R6 (daily loss, trading after the limit).
   - Flag possible revenge trades (a re-entry within N minutes of a loss) for your confirmation. These are never auto-classified as violations.
   - Where MT5 data exists it overrides self-report, and mismatches are shown in the weekly review.
   - Scaling Assessments use verified data when available.
2. **Gold Trade Journal link:** sessions open their trades and screenshots.
3. **AI-based learning and assessment** (FR-34). The AI never awards XP directly; it only grades against the published rubric.
   - LLM rubric grading for COM trials and writing practice.
   - AI-generated vocabulary with professional example sentences.
   - An adaptive aptitude trainer: question bank, difficulty scaling, timed tests.
   - A NeetCode coach: hint ladder, explaining mistakes on failed problems.
   - Journal pattern detection, for example "3 of 4 violations came after a loss", plus a weekly review narrative and LLM-written System Analysis findings.
4. **Shadow Army** and the revision quests it drives.
5. **Custom categories** editor: journaling, AI projects, job search.

## 13. Acceptance criteria

Each criterion becomes an automated test. Section 8 is the reference for any case not listed here.

Test fixtures: approved Dollar SL = Tier 1 (maximum approved Dollar SL $20; lower amounts allowed), max daily loss = Not set unless stated, schedule Mon–Fri 17:00–20:00 IST.

| ID | Given | When | Then |
| --- | --- | --- | --- |
| **Trading discipline** |  |  |  |
| AC-01 | A trading day | I report a trade with P&L +$40 and R5 = No (revenge) | Status Violation. DIS quest 0 XP, DIS AXP 0, Discipline streak 0, scaling run 0, revenge counter +1. Hunter streak continues. P&L changes nothing |
| AC-02 | A trading day | I report a losing trade with every rule Yes and a journal | Disciplined (Clean). DIS quest 35 XP, 30 AXP, Discipline streak +1, run +1 |
| AC-03 | A trading day | Abstention "no valid setup" with a check-in at 18:10, no valid setup skipped | Disciplined, same effects as AC-02. Patient Hunter +1 |
| AC-04 | A trading day | Abstention "market conditions unclear" with a check-in inside the window | Same as AC-03, including Patient Hunter +1 |
| AC-05 | A trading day | Abstention "daily loss limit reached", "planned activity complete" or "chose not to trade" | Disciplined, same XP as AC-02. Patient Hunter unchanged |
| AC-06 | Any abstention | I answer Yes to "a valid setup appeared that I didn't take" | Minor slip (Hesitation): 15 XP, 15 AXP, streak +1, no Patient Hunter credit |
| AC-07 | A trade at 20:25 | I answer R1 = No | Violation |
| AC-08 | A trading day with no report by the end of the grace period | The day finalizes | Unverified. Hunter streak breaks, Discipline streak and run reset, and Arise cannot restore them. **Not** counted in violations, revenge or adherence |
| **Weekends and schedule** |  |  |  |
| AC-09 | Saturday or Sunday | Nothing trading-related is reported | No session, no Unverified status, no violation. Discipline streak and run unchanged |
| AC-10 | Disciplined sessions Mon–Fri, nothing on Sat/Sun | Monday's session is disciplined | Discipline streak = 6 |
| AC-11 | A Saturday | I report a trade anyway | An off-schedule incident is recorded (no session is created). Discipline streak and scaling run reset; Saturday's quests and the Hunter streak are unchanged |
| AC-12 | A Sunday | Weekly Hunter Review completed at Standard | 35 Hunter XP, 20 DIS AXP. Discipline streak unchanged |
| AC-13 | A Sunday | Weekly Hunter Review not done by finalization | The Hunter streak breaks (a quest was missed). Discipline streak unchanged |
| AC-14 | Sunday declared as the rest day | Saturday begins | The Weekly Hunter Review replaces Discipline Study on Saturday |
| AC-15 | The "moved stop" tag in weeks 1 and 3 of the last 4 | The Sunday review opens | A "Recurring mistake: moved stop" pattern is shown |
| AC-16 | The review opens on Sunday | Items 1–5 display | Values exactly match Mon–Fri's finalized sessions |
| **Risk (Dollar SL)** |  |  |  |
| AC-17 | A trading day | A trade with Dollar SL $18 | R3a passes |
| AC-18 | A trading day | A trade with Dollar SL $24 | R3a fails, so the session is a Violation, whatever the quantity |
| AC-19 | A trading day | A trade with Dollar SL $12 (below the maximum) | Not a violation |
| AC-20 | A stop moved further away after entry | I answer R3b = No | Violation |
| AC-21 | Max daily loss Not set | Any trading day | R3c is inactive. The Scaling Assessment is locked: "Set a max daily loss first" |
| AC-22 | Max daily loss set to $X | I raise it | The deliberate review + 24-hour cooling-off is required. Lowering applies immediately |
| **Scaling** |  |  |  |
| AC-23 | Trading Rank D, 45 consecutive disciplined sessions | I open Trading Progression | Tier 2 is locked: "Requires C-Rank" |
| AC-24 | Rank C, daily loss set, 30 consecutive disciplined verified sessions spanning 6 weekends, **net P&L negative** | Checks run | Automatic checks pass (weekends don't break the run, and no profit is needed). The review becomes available |
| AC-25 | Rank C, P&L +$2,000, a risk violation 5 sessions ago | Checks run | Run = 5, so not eligible |
| AC-26 | Assessment passed and review answered | I explicitly approve | The Tier 2 Dollar SL is scheduled for the first 03:00 after 24 hours, and can be cancelled until then. **0 XP, 0 AXP, no achievement** is written |
| AC-27 | Eligible | I choose "Not now" for 90 days | No further prompts. Tier 1 stays active |
| AC-28 | Tier 2, probation session 4 | A risk violation | A step-down recommendation is shown. No automatic change |
| AC-29 | Tier 2 active | I step down | The Tier 1 Dollar SL applies to the next trade. XP, streaks and ranks are unchanged, and a TierChange is logged |
| AC-30 | Tier 1 active | I edit the approved Dollar SL to $25 in Settings | Blocked, and routed into the scaling flow |
| AC-31 | A losing month | The month closes | Level, XP, ranks and tier are unchanged |
| **XP, progression & streaks** |  |  |  |
| AC-32 | A 5-day Hunter streak | Every quest is at Standard (any day template) | Day Hunter XP = 173 |
| AC-33 | A 30+ streak | Every quest is at Bonus | Day Hunter XP = 258 |
| AC-34 | All other attributes at B, DIS at C | Hunter Rank is computed | C, and DIS is named as the cap |
| AC-35 | Reset at 03:00 IST | I submit Monday's journal at 01:30 Tuesday | It is recorded under Monday |
| AC-36 | Rest already used this week | I try to declare another | Blocked |
| AC-37 | Day D missed (Hunter streak 10; Discipline streak 8, broken as Unverified) | D+1 at Standard | Hunter streak = 11. Discipline streak = 1 |
| **Data** |  |  |  |
| AC-38 | Any history | Export, then re-import into an empty instance | All totals, tier history, reviews and assessments are identical |
| AC-39 | Any XP total | I open its breakdown | Ledger entries sum to it exactly, and none come from tier or scaling events |

**Added with the final decisions**

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-40 | Tier 1 active for 2 years, every Discipline gate and trial met | Discipline rank is computed | S-Rank is granted. No rank, achievement or quest checks the tier |
| AC-41 | Max daily loss Not set | Disciplined sessions, weekly reviews and trials are completed | Discipline XP, AXP, rank-ups, achievements and Hunter Rank all progress normally. Only the Scaling Assessment shows as locked |
| AC-42 | A trading day | Abstention "setup didn't meet strategy criteria" with a check-in inside the window, no valid setup skipped | Disciplined, with Patient Hunter +1 |
| AC-43 | Max daily loss set | I raise it | A trading review, a 24-hour cooling-off and explicit confirmation are all required before it takes effect |
| AC-44 | Returned to Tier 1 from Tier 2 40 days ago | I request Tier 2 again | A 10-session consistency run is required instead of 30 |

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-45 | 30 Medium problems logged with 11 of the last 18 needing help | System Analysis recomputes | "Medium problems need revision" is shown with that evidence |
| AC-46 | Only 25 vocabulary reviews in the last 4 weeks | System Analysis recomputes | The vocabulary finding shows "Insufficient data" with the sample still needed, not a trend |
| AC-47 | Any System Analysis finding | It is shown | Hunter XP, AXP, streaks and ranks are unchanged |
| AC-48 | No-trade report with "Other legitimate reason" and a written one-line reason | Submitted | Disciplined: 35 base Hunter XP and 30 AXP pending, streak +1 when the day finalizes, no Patient Hunter credit |

**Acceptance criteria added for D22–D28 (v1.2, decisions OD-1 to OD-7)**

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-49 | Base quest total + Clear Bonus = 165, Hunter streak becomes 3 | Day finalizes | 165 × 1.05 = 173.25 is credited as 173 Hunter XP; no fraction is stored |
| AC-50 | A day whose multiplied total ends in exactly .5 | Day finalizes | It rounds up (e.g. 152.5 → 153) |
| AC-51 | Today's trading session is logged but the day is not finalized | Status or Quest Board is open | The last finalized streaks are shown, plus "today: in progress"; no multiplier has been applied and Hunter XP shows as pending base values |
| AC-52 | A disciplined session on day D | Day D finalizes | Discipline streak +1, Hunter streak updated, then the multiplier for the updated streak is applied once and the rounded total credited |
| AC-53 | Stop placed at entry with a planned Dollar SL of $18 (approved $20); fill gives an actual loss of $21 | Trade logged | R3a is passed; $3 slippage is recorded; no violation |
| AC-54 | Max daily loss $40; only planned risks within it were taken; slippage takes the day's realized loss to $44 | Session logged | A risk overrun is recorded and must be acknowledged; trading stops for the day; a risk review is required before the next session; reason and slippage share recorded; session status unchanged; Discipline streak and scaling run unaffected |
| AC-55 | The daily loss limit was reached or breached | Another trade is opened that session | R6 Violation |
| AC-56 | A stop is moved further away or removed after entry | Trade logged | R3b Violation |
| AC-57 | Week's Weekly Hunter Review already submitted | An off-schedule incident from that week is reported | The review reopens as amended with the incident in its summary and violation history; original submission time kept and amendment time recorded; no extra review XP; Discipline streak and scaling eligibility recalculated from the incident onward |
| AC-58 | Previous month and this month each have ≥8 eligible Standard opportunities per attribute | Monthly report is generated | "Most improved consistency" = largest percentage-point gain in Standard completion rate; "Most neglected" = lowest rate this month; with fewer than 8 either shows "Insufficient data" |
| AC-59 | At a new tier during probation, a verified no-trade session in the window with the reason recorded and no Violation | Day finalizes | It counts as 1 of the 10 probation sessions; an Unverified session, an off-schedule incident or a Violation doesn't count |
| AC-60 | Stepped down from Tier 2 on 1 Mar | Re-entry assessed on 29 Apr (59 days) vs 1 May (61 days) | 29 Apr: 10 consecutive disciplined eligible sessions needed; 1 May: full Tier 2 assessment |

## 14. Decisions log and approval

| # | Decision | Where applied |
| --- | --- | --- |
| D1 | Hunter Rank never exceeds Discipline rank | 4.4, invariant 6 |
| D2 | Three session statuses: Disciplined / Violation / Unverified. Unverified is not a violation but resets the Discipline streak after grace; Arise never restores the Discipline streak | 5.4, 6.2, section 8 |
| D3 | Day reset 03:00 IST with a 24-hour grace period | 6.1, AC-35 |
| D4 | Every Discipline quest pays 15 / 35 / 45, including weekend quests | 3.2 |
| D5 | **Dollar SL is the single scaling parameter.** Quantity is yours to set and is not tracked. Max daily loss is separate and stays "Not set" until you set it | 5.2, FR-35 |
| D6 | Abstention is disciplined. Patient Hunter credit only for "no valid setup" or "unclear conditions", with no valid setup skipped | 5.4 |
| D7 | Trading Rank = Discipline rank. Rank unlocks the assessment, the assessment unlocks the option, and only approval changes the Dollar SL | 5.7 |
| D8 | Dollar SL tiers are configured by you. Only Tier 1 (maximum $20, lower amounts allowed) is prefilled | 5.7, FR-38 |
| D9 | **P&L enters no check at all.** The drawdown cap from the previous draft was removed; drawdown is shown in the deliberate review only | Principle 1, 5.7 |
| D10 | The default trading schedule is Mon–Fri. Sat/Sun are automatic non-trading days with no session, journal, violation or streak effect | 3.1, 5.1, AC-09 |
| D11 | Saturday Training Day and Sunday Strategy & Recovery templates, five quests each | 3.1, 3.2 |
| D12 | Weekly Hunter Review every Sunday: 8 items + pattern detection. It pays Discipline XP and never touches the Discipline streak | 5.6 |
| D13 | The Discipline streak counts trading sessions. The Hunter and other streaks follow their own day templates | 6.2, AC-10 |

**Resolved on 1 Dec 2026 (all six open questions closed):**

| # | Decision | Where applied |
| --- | --- | --- |
| D14 | Tier 1 enforced Dollar SL is $20. Trades below $15 are allowed, and above $20 needs an approved higher tier | 5.2, AC-17 to AC-19 |
| D15 | Consistency runs of 30 / 40 / 60 / 80 consecutive disciplined sessions, counting eligible Mon–Fri sessions only (weekends and holidays excluded) | 5.7, AC-24 |
| D16 | Scaling needs an assessment, a 24-hour cooling-off and a 10-session probation. Re-entry within 60 calendar days of stepping down needs a 10-session run (D28) | 5.7, AC-26, AC-44 |
| D17 | Any increase to max daily loss needs a trading review, a 24-hour cooling-off and explicit confirmation. The limit stays unset until you configure it | 5.2, FR-47, AC-43 |
| D18 | Any trade actually executed on Saturday or Sunday is recorded as an R1 violation | 5.1, AC-11 |
| D19 | Hesitation (skipping a valid setup) is a Minor slip. Not trading because a setup doesn't meet strategy criteria is disciplined and earns Patient Hunter credit | 5.4, AC-06, AC-42 |
| D20 | **Discipline and exposure are independent.** No rank requires a higher Dollar SL, and S-Rank is reachable at Tier 1 | 5.7, invariant 10, AC-40 |
| D21 | An unset max daily loss locks only Dollar SL scaling. XP, AXP, ranks, achievements and reviews are unaffected | 5.2, invariant 11, AC-41 |

**Status: PRD v1 approved and frozen on 1 Dec 2026.** Any further changes go into a v1.1 changelog.

**v1.1 changelog (1 Dec 2026, from the Stage 4 review):**

- Titles never name a rank: "Awakened" replaces "E-Rank Hunter".
- A no-trade report can use "Other legitimate reason" with a one-line written reason.
- System Analysis (rule-based) is added to the Reports tab (FR-48).
- Trade and no-trade report flows (FR-49) and Profile & Settings (FR-50) are now explicit requirements.

**v1.2 changelog (1 Dec 2026, from the final Stage 4 corrections; each change requested explicitly):**

- Scaling approval is one explicit approval, then a 24-hour cooling-off, activation at 03:00 and a 10-session probation. The two-step confirmation is removed.
- Eligibility no longer expires after 30 days. It lasts while the consecutive run of eligible trading sessions stays unbroken.
- A trade on a non-trading day creates an **off-schedule incident**, not a session. It counts as a major violation, resets the Discipline streak and scaling run, and leaves that day's quests and the Hunter streak unchanged.
- Tier 1 wording: "Maximum approved Dollar SL: $20. Lower amounts are allowed."
- The streak multiplier applies only to daily quest Hunter XP and the Clear Bonus, never to one-off rewards or AXP. There is one Weekly Hunter Review per week and one Discipline Study per day, and neither pays again when edited.
- English Standard requirements are spelled out: revision quiz, 5 new words with meaning and usage, 1 grammar exercise and 3 professional sentence rewrites. The rule is unchanged.
- System Analysis shows "Insufficient data" (was "Not enough data") along with the sample size and observation period.

**v1.2 audit additions (1 Dec 2026, Stage 4 final audit):**

- Removed every $15–$20 "band" phrasing so nothing implies a $15 minimum. The only wording is "maximum $20, lower amounts allowed".
- Dollar SL is defined as planned risk, not a guaranteed maximum loss (slippage and gaps).
- Probation is "10 eligible trading sessions"; a higher Dollar SL is never applied automatically.
- Off-schedule incidents stay in trading history and that week's reports and review, fail that week's Unbroken Blade, and can be reported from the weekend screens and the Discipline dashboard.
- Display rule: base Hunter XP per quest; the multiplier is shown once, on the day total. One-off rewards are Hunter XP only.

**Version register (source of truth: this doc; UI: the Stage 4 UI/UX canvas)**

| Version | Doc revision | State |
| --- | --- | --- |
| v1 | rev 73 | Frozen 1 Dec 2026; recoverable from version history |
| v1.1 | rev 77 | Stage 4 review changes; recoverable from version history |
| v1.2 (pre-audit) | rev 95 | Final Stage 4 corrections; recoverable from version history |
| v1.2 (audited) | current | This text |

**Open decisions from the Stage 4 audit**: all seven resolved by you on 1 Dec 2026 and written in as D22–D28 below

- [ ] OD-1: Rounding of multiplied daily Hunter XP
- [ ] OD-2: Which streak value sets the day's multiplier, and when it is applied
- [ ] OD-3: Slippage beyond the planned Dollar SL (R3a / R3c)
- [ ] OD-4: An incident reported after that week's review is submitted
- [ ] OD-5: Criteria for the Monthly Report's most-improved and most-neglected callouts
- [ ] OD-6: Whether no-trade sessions count toward the 10-session probation
- [ ] OD-7: Confirm the 60-day re-entry window is meant in calendar days

**Resolved on 1 Dec 2026 (open decisions OD-1 to OD-7, approved by you):**

| # | Decision | Where applied |
| --- | --- | --- |
| D22 (OD-1) | Daily Hunter XP is rounded half up to a whole number at reward finalization; no fractional Hunter XP is stored | 3.3, AC-49, AC-50 |
| D23 (OD-2) | A day's rewards and streak changes are pending until it finalizes. The UI shows the last finalized streaks plus "today: in progress". At finalization the streak updates first, then the multiplier is applied once. No multiplier on incomplete or provisional days | 3.3, 6.1, AC-48, AC-51, AC-52 |
| D24 (OD-3) | Slippage alone is never a Dollar SL violation. Widening or removing a stop is (R3b). A daily overrun caused only by slippage is a recorded risk overrun, not misconduct. Trading on after the limit is reached or breached is a violation (R6). Planned risk and actual loss are both kept | 5.2, 5.3, AC-53 to AC-56 |
| D25 (OD-4) | A late incident report reopens and amends that week's review, keeps the original submission time, records the amendment, pays no extra review XP and recalculates Discipline streak and scaling eligibility history | 5.1, invariant 9, AC-57 |
| D26 (OD-5) | Monthly callouts use Standard completion rate: "Most improved consistency" (largest point gain, ≥8 opportunities in both months) and "Most neglected" (lowest rate, ≥8 this month); otherwise "Insufficient data" | Section 9, AC-58 |
| D27 (OD-6) | A disciplined no-trade session counts toward probation if it is in the approved window, submitted, has no Violation and records its reason. Unlogged/Unverified sessions, incidents and violations don't count | 5.7, AC-59 |
| D28 (OD-7) | Re-entry window is 60 calendar days from the step-down date; re-entry inside it needs 10 consecutive disciplined eligible trading sessions. Other scaling requirements count eligible sessions | 5.7, D16, AC-60 |

**v1.2 changelog — final product decisions (1 Dec 2026):** D22–D28 above were written into 3.3, 5.1, 5.2, 5.3 (R3a, R3b, R3c, R6 wording and a new "Planned risk vs actual loss" note), 5.7, 6.1, section 9, invariant 9, D16 and AC-48, and AC-49 to AC-60 were added. No other approved requirement was changed.

**Questions raised by D24–D25: all four resolved by you on 1 Dec 2026 as D29–D32 below**

| # | Decision | Where applied |
| --- | --- | --- |
| D29 (OD-8) | Hunter XP, AXP and completed weekly rewards are never subtracted after recalculation. An achievement whose criteria no longer hold is marked "Historically invalidated", keeping its unlock date and reward record. Reports, streak history and future eligibility are corrected | 5.1, section 9 Achievements screen, AC-61, AC-62 |
| D30 (OD-9) | Invalidated eligibility cancels a pending upgrade during cooling-off, or reverts an active tier immediately. Either way the run resets and you are notified with the reason. The revert is not a violation and changes no XP, AXP or ranks | 5.7, invariant 1, history chart, AC-63, AC-64 |
| D31 (OD-10) | No deadline for late incident reports. A late report is recorded, recalculates history, amends the original week with both timestamps, and applies D29/D30 | 5.1, AC-65 |
| D32 (OD-11) | A risk overrun (actual daily loss above the max) is recorded, acknowledged, stops trading for the day, requires a risk review before the next session, and records the reason and slippage share. Only behavior is a violation (R6, R3b, bypassing risk controls). Visible in history and System Analysis | 5.3, AC-54, AC-66 to AC-69 |

**v1.2 changelog — OD-8 to OD-11 (1 Dec 2026):** D29–D32 were written into 5.1 (new "Historical recalculation" note and no deadline), 5.3 (risk overrun response), 5.7 (new "Eligibility invalidated by a late incident" note), invariant 1 (one recorded exception for the System revert), the Achievements screen, the history chart, and AC-54. AC-61 to AC-69 were added. No other approved rule changed.

**Acceptance criteria for D29–D32**

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-61 | Unbroken Blade and Raid Clear were paid for a week | A late incident from that week is reported | Both rewards stay; Hunter XP total unchanged; the week's report shows the incident and the challenge as failed in its amended record |
| AC-62 | "Master of Discipline" was unlocked on a 30-session streak | A late incident breaks that streak | Achievement shows "Historically invalidated" with its original unlock date; its 100 Hunter XP and reward record stay |
| AC-63 | Tier 2 approved and in cooling-off | A late incident inside the qualifying run is reported | Upgrade cancelled; run reset; notification names the incident |
| AC-64 | Tier 2 active (in or after probation) | A late incident invalidates its qualifying run | Immediate revert to Tier 1; run reset; notification with reason; marked as a System revert; no violation recorded for the revert; XP, AXP and ranks unchanged |
| AC-65 | An incident from 6 weeks ago | Reported today | Accepted; that week amended with original and amendment timestamps; streak and eligibility history recalculated |
| AC-66 | Day's actual loss exceeds the max daily loss | Last trade logged | Risk overrun recorded; acknowledgement required; System shows trading closed for the day; Discipline streak unchanged |
| AC-67 | A risk overrun the previous session | Next session's plan is opened | The risk review must be completed first |
| AC-68 | A risk overrun earlier today | Another trade is logged that day | R6 Violation |
| AC-69 | Any risk overrun | Trading history and System Analysis are open | It is listed with date, amount over the limit, reason and whether slippage contributed |

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-70 | A risk overrun last session and the risk review not done | The next session's plan or report is opened | It is blocked until the review is done; if a trade is reported anyway it is logged accurately and recorded as a risk-control bypass, a major risk-management violation (no new rule ID) |
| AC-71 | "Master of Discipline" is Historically invalidated | A new 30-session Discipline streak is reached | It is marked Restored; no second 100 Hunter XP; its unlock, invalidation and restore history is kept |

**Final decisions D33–D34 and approved interpretations (1 Dec 2026). PRD v1.2 approved for Stage 5; no open product decisions remain:**

- [ ] D33 (OD-12): The next trading session is blocked until an outstanding risk review is completed. If you trade anyway, the trade is logged accurately and recorded as a risk-control bypass under the existing major risk-management violation rules. No new violation category or rule ID. (5.3, AC-70)
- [ ] D34 (OD-13): A Historically invalidated achievement becomes valid again (marked Restored) when its criteria are met later. Its reward is never paid twice, and its unlock and invalidation history is kept. (5.1, AC-71). Approved interpretations: ranks already reached are permanent; an OD-9 System revert starts no 60-day re-entry window; bypassing risk controls is a major risk-management violation.
