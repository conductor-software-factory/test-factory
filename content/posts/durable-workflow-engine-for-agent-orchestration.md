---
title: Why You Need a Durable Workflow Engine for Agent Orchestration
slug: durable-workflow-engine-for-agent-orchestration
date: 2026-12-03
description: Agent loops are long-running, failure-prone programs, and a durable workflow engine gives them persisted state, retries, human waits and replayable history.
tags: [agents, orchestration, durable-execution]
---

Every agent demo starts the same way: a `while` loop that calls a model, parses a tool request, runs the tool, appends the result to a list and goes around again. It works on a laptop in thirty seconds. It stops working the first time it meets production, where a run takes twenty minutes, a provider returns a 529, a pod gets rescheduled, or a manager needs a day to approve a refund. This post argues that agent orchestration is a durable execution problem, and that you should treat it like one from the start.

## An agent is a long-running distributed program

Look at what one agent run actually does. It makes several calls to a language model, each taking seconds to minutes and each able to fail with a timeout, a rate limit or a malformed answer. It calls tools: HTTP APIs, databases, ticketing systems, code sandboxes. Each tool is another network hop with its own failure modes. It may fan out into parallel sub-tasks, wait for a person, and then continue.

That is a distributed system with several unreliable dependencies and a lifetime far longer than a web request. The properties you want from it are the classic ones: it must survive crashes, make progress exactly as far as it got, never repeat a side effect by accident, and tell you what happened afterwards. An in-process loop gives you none of these by default.

## What breaks with an in-process loop

Consider the failure cases one at a time.

- **Process crash or deploy.** The loop's state lives in memory: the message history, the step counter, which tools already ran. When the process dies, the run dies with it. Worse, you often cannot tell how far it got, so you cannot safely resume.
- **Transient errors.** Model providers throttle. Tools time out. Without a retry policy you either fail the whole run on the first blip or sprinkle ad-hoc `try` blocks and sleeps through business logic.
- **Duplicate side effects.** If the process dies after the "send email" tool succeeds but before the result is recorded, a naive restart sends the email twice.
- **Long waits.** A human approval can take days. Holding a thread, a socket or a process open for that long is wasteful and fragile.
- **Opaque behaviour.** When a run produces a wrong answer, you want to see the exact inputs and outputs of every step. Scattered logs rarely give you that.

Teams usually respond by bolting on pieces: a queue here, a database table there, a cron job to find stuck runs. That is how an ad-hoc workflow engine gets built, one incident at a time.

## What durable execution means

A durable workflow engine separates the definition of what should happen from the machinery that makes sure it happens. The engine persists the state of every execution: which tasks are scheduled, which completed, with what inputs and outputs. Workers are stateless processes that poll for work, do one unit of it, and report back. If a worker dies, the engine notices and reschedules the task. If the engine itself restarts, it reloads state from its datastore and carries on.

This one idea unlocks most of what agents need.

### Persisted state across crashes and deploys

Because the engine records every transition, a run is not tied to any process. You can deploy new worker code in the middle of a run, scale workers to zero, or lose a node, and the execution continues from the last recorded step. The agent's conversation history, intermediate tool results and loop counters belong in this persisted state rather than in a local variable.

### Retry and timeout policies as configuration

In a durable engine, retry behaviour is declared per task: how many attempts, fixed or exponential backoff, and how long a task may run before it is considered lost. A flaky model call gets three retries with backoff. A tool that must not be repeated gets none. A task that hangs gets a timeout and a defined fallback. You stop writing retry loops by hand and start reasoning about policy.

### Idempotency and exactly-once effects

The engine can guarantee at-least-once execution of each task, and that is a good foundation, but side effects need care. Give each task a stable identifier, pass it as an idempotency key to the external API, and a retry after a crash becomes harmless. Because the engine records the task identity and attempt, you have what you need to make that key deterministic.

### Waits that last days

Human-in-the-loop steps are a first-class feature, not a hack. The workflow reaches a wait task and simply parks, costing nothing while it waits. When someone approves or rejects through an API call or a signal, the run resumes with their decision as input. Escalation timers, reminders and expiry fit naturally on top.

### Observability and replay

Every step has a recorded input, output, duration, attempt count and error. That gives you a timeline of exactly what the agent did, which is the first thing you need when debugging a bad run or auditing a sensitive one. You can also restart a failed execution from the failing task, or rerun a whole execution with the same input against fixed code. For agents, where nondeterminism makes reproduction hard, a faithful record is worth a great deal.

### Scaling workers independently

Model calls are slow and I/O bound, while some tools are CPU heavy and others are rate limited. When tasks are queued by type, you can run many workers for one kind and few for another, and apply per-task rate limits to stay within provider quotas. The orchestration layer does not need to scale with the work.

### Versioning

Agent logic changes constantly: prompts, tool sets, routing rules. Runs that started yesterday should finish under the definition they started with, while new runs pick up the new one. Workflow definitions that are versioned data make that straightforward. An in-process loop has no such notion, so every deploy is a gamble for runs in flight.

## Why not just a queue or an agent framework?

A message queue gives you delivery and some retries, but it does not give you the state of the whole run, the ordering and branching between steps, waits, or a view of progress. You end up storing state in a separate database and writing the orchestration logic inside consumers, where it is hard to see and harder to change.

Many agent frameworks are excellent at the reasoning loop, prompts and tool schemas, but run in a single process and keep state in memory unless you add checkpointing. Durable execution is complementary: let the framework or your own code decide what to do next, and let the engine guarantee that each step happens, is recorded and can be resumed.

## A small example

Here is the shape of an agent step expressed as a durable workflow task, with its retry and timeout policy declared next to it:

```json
{
  "name": "call_model",
  "taskReferenceName": "plan_step",
  "type": "SIMPLE",
  "retryCount": 3,
  "retryLogic": "EXPONENTIAL_BACKOFF",
  "retryDelaySeconds": 2,
  "timeoutSeconds": 120,
  "responseTimeoutSeconds": 60
}
```

Nothing in this definition says how to recover from a crashed worker or a rate limit. That is the point: the engine owns recovery, and your worker code only contains the model call.

## How Conductor provides this

Conductor, the open source orchestration engine at conductor-oss, was built for exactly this class of problem. Workflows are defined as JSON, and every execution's state is stored durably, so runs survive restarts of both workers and the server. Tasks carry retry, backoff and timeout settings. Workers are plain processes in any language that poll for tasks, which lets you scale them separately and rate limit each task type. Human steps use wait and human tasks, forks and dynamic tasks express parallel tool calls, and sub-workflows let you compose agents out of smaller pieces. The UI and API expose the full execution history, with the ability to retry from a failed task or restart a run, and workflow definitions are versioned so in-flight runs finish safely.

You do not have to adopt all of it on day one. Start by moving the part of your agent that is most painful, usually the long tool call or the approval step, into a durable workflow, and keep the model loop where it is. As your agents take on more responsibility, the properties you get from a durable engine stop being a luxury and become the reason you can trust them with real work.
