---
title: Guide to Being an Effective AI Agentic FDE
slug: effective-ai-agentic-fde
date: 2026-12-01
description: A practical field guide for forward deployed engineers who ship AI agents with customers, from first discovery call to a trusted hand-over.
tags: [fde, agents, field-engineering]
---

A forward deployed engineer (FDE) sits where the model, the product and the customer's messy reality meet. Shipping an AI agent in that seat is a different job from shipping a demo. The demo only has to work once, in a room, on a friendly input. The agent has to work on Tuesday at 3 a.m. on the strangest input the customer's data can produce, and someone has to trust it enough to leave it running.

This guide is the playbook that tends to separate FDEs whose agents survive contact with production from those whose agents quietly get switched off after a month.

## Start with discovery, not with the model

The most common failure is starting to build before you understand the work. A customer rarely asks for "a tool-calling agent with retrieval". They say things like "our support team spends half its day on refund requests". Your first job is to turn that sentence into a description of the actual process.

Sit with the people who do the work today. Ask them to walk you through the last five real cases, not an idealised version. Write down:

- Where the inputs come from and what they really look like, including the ugly ones.
- Which systems the person touches, and which of those have APIs you can call.
- What a good outcome is, and who decides that it was good.
- What the expensive mistakes are, and how often they happen today.
- Which steps need judgement and which are just copying data between screens.

You are looking for the gap between the official process and the real one. The real one is what your agent has to automate. Also learn the customer's vocabulary early. If their word for a refund is a "credit memo", your prompts, tool names and reports should say so.

## Pick the first workflow carefully

Your first workflow decides how much goodwill you have for the second. Choose one that is narrow, frequent, and forgiving. A good candidate has a clear start and end, a measurable result, data you can actually reach, and a failure mode that is annoying rather than catastrophic.

Avoid the temptation to promise a general assistant. Promise one thing, for example "triage inbound refund requests and draft the response for a human to approve", and make a number the target: time to first response, percentage handled without escalation, cost per case.

Agree on that number with the customer in writing before you build. It does two jobs. It keeps scope from growing every week, and it gives both sides an honest way to say whether the project worked. If the champion on the customer side cannot name a metric, that is a signal to go back to discovery.

## Build the evaluation set before the agent

Intuition does not scale past the third example. The habit that most improves an agent project is building the evaluation set first, from real customer data, and treating it as the specification.

Collect real cases, with permission and with sensitive fields handled according to the customer's rules. Aim for a few dozen to start, and make sure they include the boring majority, the awkward edge cases, and the cases where the right answer is "stop and ask a human". Have a domain expert from the customer label the expected outcome. Their labels, not yours, define correct.

Then make evaluation a command you can run in seconds:

1. Run every case through the agent and store the full trace of each run.
2. Score the outcome against the expert label, using exact checks where possible and a model grader only where you must.
3. Report pass rate by category, not one blended number, so a regression in refunds does not hide behind an improvement in shipping questions.
4. Compare to the last run and fail loudly on regressions.

Every production incident then becomes a new case in the set. Over time the evaluation set becomes the most valuable artifact you leave behind, because it encodes what the customer actually cares about. It also makes model upgrades boring: you swap the model, rerun the suite and read the diff.

## Design guardrails and human-in-the-loop on purpose

Agents fail in ways that look confident. Plan for it. Start with the smallest set of tools that can do the job, and give each tool the narrowest permissions it needs. A tool that can only read an order is safer than one that can run arbitrary queries.

Separate actions by risk. Reading and drafting can be automatic. Anything that spends money, emails a customer, or changes a record of truth should pass through an approval step at first. Make the approval step a first-class part of the flow, not an afterthought: show the reviewer what the agent saw, what it plans to do, and why, and let them approve, edit or reject in one click.

Treat the approval log as data. When reviewers approve ninety-eight percent of a certain action unchanged for a month, that is evidence, collected on the customer's own cases, that you can relax the gate for that action. Autonomy should be earned per action, with numbers, not granted by optimism.

Also decide in advance what the agent does when it is unsure. A clean escalation with context is a success. A guess is not.

## Make everything observable

You cannot support what you cannot see. Log a full trace for every run: the input, each model call, each tool call with its arguments and result, the decision at each step, latency and cost. Make traces searchable by customer case ID so that when someone on the customer's team says "it did something weird on ticket 4821", you can open the exact run in under a minute.

Build a small dashboard around the metric you agreed on, plus the operational basics: error rate, escalation rate, cost per case, and time spent waiting on external systems. Alert on changes, not only on outages. A slow drift in the escalation rate is often the first sign that the customer's inputs have changed.

Review a sample of traces by hand every week. Reading real runs teaches you more than any aggregate chart, and it is how you find the failure your evaluation set does not yet cover.

## Get from prototype to production

A prototype proves the idea is possible. Production has to survive failure. Before launch, walk through the boring questions. What happens when the model provider times out halfway through a run? What happens if the customer's API returns a 500 after the agent already sent the email? Can a run be resumed, or does it start over and duplicate the side effects? Where do secrets live, and who can rotate them?

Make side effects idempotent and make long-running work resumable rather than hoping it finishes in one go. Put retries, timeouts and backoff in the orchestration layer instead of scattering them through prompts. Roll out gradually: shadow mode first, where the agent runs and a human compares its answer to what they did, then a small slice of live traffic, then more as the evaluation numbers and the approval data justify it.

Have a kill switch and a rollback plan that the customer's own team can use without calling you. Rehearse it once.

## Hand over and earn trust

The goal of a forward deployed engagement is that the customer no longer needs you for the agent to keep working. Write for the person who will own it after you leave. Document what the agent does, what it must never do, how to read a trace, how to add a case to the evaluation set, and how to roll back. Run a hand-over session where their engineer makes a change and ships it while you watch.

Trust is built in small, repeated ways. Report bad news early, with the trace attached. Show the numbers every week, including the weeks they are flat. Say "the agent is not good at this yet" when it is true, and have a plan for it. Bring what you learn in the field back to your own product team, because the patterns you hit at one customer are usually waiting at the next.

## A short checklist

- Can you describe the real process in the customer's words?
- Is the first workflow narrow, measurable and forgiving?
- Does a labelled evaluation set from real data run in seconds?
- Are risky actions gated, with approval data being collected?
- Can you open any run from a case ID and see every step?
- Can a failed run resume without duplicating side effects?
- Could the customer's team operate, change and roll back the agent without you?

If you can answer yes to all of them, you are no longer demoing an agent. You are running a system the customer can rely on, and that is the whole job.
