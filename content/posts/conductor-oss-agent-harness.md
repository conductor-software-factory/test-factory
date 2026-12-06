---
title: Guide to Using Conductor OSS to Build an Agent Harness
slug: conductor-oss-agent-harness
date: 2026-12-05
description: A hands-on tutorial that models an agent's plan, tool call and observe loop as a Conductor OSS workflow, with approvals, retries and recovery built in.
tags: [conductor, agents, tutorial]
---

A model that can call tools is not yet a system you can run in production. Somebody has to run the loop, keep the conversation history, decide which tool to execute, stop the loop when it goes wrong, ask a human before anything risky happens, and pick up the pieces after a crash. That somebody is the **agent harness**. This guide shows how to build one on [Conductor OSS](https://github.com/conductor-oss/conductor), the open source workflow engine, so that the hard parts (durability, retries, timeouts, human approval, observability) come from the engine instead of from code you write and maintain yourself.

By the end you will have a working design: a workflow that runs the agent loop, a worker that implements a tool, a human approval gate for a dangerous action, and the commands to start, watch and repair executions.

## What an agent harness actually is

Strip away the framework branding and every agent is the same loop:

1. **Plan.** The model reads the goal and the history so far, then decides what to do next.
2. **Tool call.** If it wants information or wants to change something, it names a tool and its arguments.
3. **Observe.** The harness runs the tool, appends the result to the history, and goes back to step 1.
4. **Answer.** When the model decides it has enough, it returns a final answer and the loop ends.

The model only does the thinking. Everything around it is the harness, and a production harness needs five things beyond the bare loop:

- **Guardrails.** A hard cap on iterations, a timeout on the whole run, and an allow-list of tools. An unknown tool name must never be executed.
- **Memory.** The message history has to survive restarts, otherwise a crash in iteration seven throws away six paid-for model calls.
- **Human review.** Side-effecting tools such as refunds, deploys or emails should pause until a person approves.
- **Failure handling.** Tools call flaky APIs. You need retries with backoff, timeouts that catch hung workers, and a way to resume rather than start over.
- **Visibility.** When an agent does something strange at 3 a.m., you need to see every prompt, tool input and tool output in order.

A workflow engine already provides all five. Conductor persists every task transition, so the history and the loop position are durable by construction. That is the whole argument for using it here, and the rest of this guide is the practical version.

## Run Conductor OSS locally

You need Node.js or a container runtime, and an API key for a model provider. The Conductor CLI can start a local server for you:

```bash
npm install -g @conductor-oss/conductor-cli
export OPENAI_API_KEY=your-key-here
conductor server start
```

If you prefer not to install globally, run the same commands through `npx @conductor-oss/conductor-cli`. The server listens on port 8080 by default and exposes the REST API under `/api` and a web UI at the root. The provider key is read from the **server's** environment, never from your workflow definition or input. That matters because workflow input is visible in the execution view.

Check that everything is reachable:

```bash
conductor --version
conductor workflow list
```

An empty list with no error means the server is up. Point other tools at it with `CONDUCTOR_SERVER_URL=http://localhost:8080/api`.

## Model the agent loop as a workflow

The mapping from loop to workflow is direct, and each Conductor task type does one job:

- `SET_VARIABLE` seeds the chat history in workflow variables, so it survives restarts and is visible in the UI.
- `DO_WHILE` is the loop. Its condition carries the iteration cap and the "model is done" exit.
- `LLM_CHAT_COMPLETE` is the planning step. It is a built-in task, so you do not write HTTP calls to a model provider or manage keys in your own code.
- `SWITCH` routes on the tool the model chose. Anything unrecognised falls into an empty default case and is never executed.
- `SIMPLE` tasks are your tools. Each one is implemented by a worker process that polls Conductor for work.
- `HUMAN` pauses the workflow until someone signals it, which is how approval works.
- `JSON_JQ_TRANSFORM` appends the tool result to the history.

Here is a compact harness with two tools. `search_docs` is read-only and runs immediately. `issue_refund` moves money, so it waits for approval first.

```json
{
  "name": "agent_harness",
  "version": 1,
  "schemaVersion": 2,
  "inputParameters": ["question", "max_iterations"],
  "variables": { "messages": [], "final_response": "" },
  "tasks": [
    {
      "name": "init_messages",
      "taskReferenceName": "init_messages",
      "type": "SET_VARIABLE",
      "inputParameters": {
        "messages": [
          {
            "role": "system",
            "message": "You are a support agent. Tools: search_docs(query), issue_refund(order_id, amount). Respond ONLY with JSON: {\"action\": \"search_docs\", \"args\": {...}} or {\"action\": \"issue_refund\", \"args\": {...}} or {\"action\": \"answer\", \"answer\": \"...\"}."
          },
          { "role": "user", "message": "${workflow.input.question}" }
        ]
      }
    },
    {
      "name": "agent_loop",
      "taskReferenceName": "agent_loop",
      "type": "DO_WHILE",
      "evaluatorType": "graaljs",
      "loopCondition": "(function(){ return $.agent_loop['iteration'] < $.max_iterations && $.final_response === ''; })();",
      "inputParameters": {
        "agent_loop": "${agent_loop.output}",
        "max_iterations": "${workflow.input.max_iterations}",
        "final_response": "${workflow.variables.final_response}"
      },
      "loopOver": [
        {
          "name": "plan",
          "taskReferenceName": "plan",
          "type": "LLM_CHAT_COMPLETE",
          "inputParameters": {
            "llmProvider": "openai",
            "model": "gpt-4o-mini",
            "messages": "${workflow.variables.messages}",
            "temperature": 0.1,
            "maxTokens": 500,
            "jsonOutput": true
          }
        },
        {
          "name": "route",
          "taskReferenceName": "route",
          "type": "SWITCH",
          "evaluatorType": "graaljs",
          "expression": "$.action",
          "inputParameters": { "action": "${plan.output.result.action}" },
          "decisionCases": {
            "search_docs": [
              {
                "name": "search_docs",
                "taskReferenceName": "search_docs",
                "type": "SIMPLE",
                "inputParameters": { "query": "${plan.output.result.args.query}" }
              },
              {
                "name": "remember_search",
                "taskReferenceName": "remember_search",
                "type": "JSON_JQ_TRANSFORM",
                "inputParameters": {
                  "current": "${workflow.variables.messages}",
                  "tool_result": "${search_docs.output}",
                  "queryExpression": ".current + [{\"role\": \"assistant\", \"message\": \"Called search_docs.\"}, {\"role\": \"user\", \"message\": (\"Tool result: \" + (.tool_result | tojson))}]"
                }
              },
              {
                "name": "save_search",
                "taskReferenceName": "save_search",
                "type": "SET_VARIABLE",
                "inputParameters": { "messages": "${remember_search.output.result}" }
              }
            ],
            "issue_refund": [
              {
                "name": "approve_refund",
                "taskReferenceName": "approve_refund",
                "type": "HUMAN"
              },
              {
                "name": "issue_refund",
                "taskReferenceName": "issue_refund",
                "type": "SIMPLE",
                "inputParameters": {
                  "order_id": "${plan.output.result.args.order_id}",
                  "amount": "${plan.output.result.args.amount}"
                }
              },
              {
                "name": "remember_refund",
                "taskReferenceName": "remember_refund",
                "type": "JSON_JQ_TRANSFORM",
                "inputParameters": {
                  "current": "${workflow.variables.messages}",
                  "tool_result": "${issue_refund.output}",
                  "queryExpression": ".current + [{\"role\": \"assistant\", \"message\": \"Called issue_refund.\"}, {\"role\": \"user\", \"message\": (\"Tool result: \" + (.tool_result | tojson))}]"
                }
              },
              {
                "name": "save_refund",
                "taskReferenceName": "save_refund",
                "type": "SET_VARIABLE",
                "inputParameters": { "messages": "${remember_refund.output.result}" }
              }
            ],
            "answer": [
              {
                "name": "finalize",
                "taskReferenceName": "finalize",
                "type": "SET_VARIABLE",
                "inputParameters": { "final_response": "${plan.output.result.answer}" }
              }
            ]
          },
          "defaultCase": []
        }
      ]
    }
  ],
  "outputParameters": {
    "answer": "${workflow.variables.final_response}",
    "iterations": "${agent_loop.output.iteration}"
  },
  "timeoutSeconds": 900,
  "timeoutPolicy": "TIME_OUT_WF"
}
```

Several details in this definition are deliberate:

- **The iteration cap lives in the loop condition.** `$.agent_loop['iteration'] < $.max_iterations` guarantees the loop ends even if the model never says it is done. The values the condition needs are wired in through `inputParameters`, because workflow input is not in scope inside a loop condition.
- **The default case is empty.** If the model invents a tool called `delete_everything`, no branch matches, nothing runs, and the loop simply plans again. A default branch that did real work would be a hole in your allow-list.
- **Tool results are stringified with `tojson`** before they go back into the history, because the message field must be a string. Appending with `.current + [...]` keeps earlier turns instead of replacing them.
- **The whole run has a timeout.** `timeoutSeconds` with `TIME_OUT_WF` is the backstop against a slow tool hanging an otherwise capped loop.
- **Approval is a task, not an if statement.** The `HUMAN` task sits in front of `issue_refund`, so the refund cannot execute until a person has acted.

Save the definition as `agent_harness.json` and register it:

```bash
conductor workflow create agent_harness.json
```

## Retries and timeouts belong on the task definition

A `SIMPLE` task is only as reliable as its task definition, and that is where retry and timeout policy live. Register one for each tool:

```json
[
  {
    "name": "search_docs",
    "retryCount": 3,
    "retryLogic": "EXPONENTIAL_BACKOFF",
    "retryDelaySeconds": 2,
    "timeoutSeconds": 120,
    "responseTimeoutSeconds": 30,
    "pollTimeoutSeconds": 60,
    "timeoutPolicy": "RETRY"
  },
  {
    "name": "issue_refund",
    "retryCount": 1,
    "retryLogic": "FIXED",
    "retryDelaySeconds": 5,
    "timeoutSeconds": 120,
    "responseTimeoutSeconds": 30,
    "pollTimeoutSeconds": 60,
    "timeoutPolicy": "TIME_OUT_WF"
  }
]
```

Save it as `tools.json` and run `conductor task create tools.json`.

Each field answers a different failure. `retryCount` and `retryLogic` handle transient errors, with exponential backoff for rate-limited APIs. `responseTimeoutSeconds` catches a worker that picked up a task and then died, so the task is redelivered instead of hanging. `pollTimeoutSeconds` catches the case where no worker is running at all. `timeoutSeconds` bounds the total time. The refund tool gets a single fixed retry because retrying a payment demands care, which is why its worker must be idempotent, as the next section shows.

A workflow that references a `SIMPLE` task with no registered definition and no running worker will sit waiting forever, so register the definitions and start the workers before the first run.

## Write a worker for a tool

A worker is a small process that polls Conductor for tasks with a given name, runs your code and reports the result. Here is the refund worker using the Python SDK, installed with `pip install conductor-python`:

```python
from conductor.client.automator.task_handler import TaskHandler
from conductor.client.configuration.configuration import Configuration
from conductor.client.worker.worker_task import worker_task

PROCESSED = {}  # in production this is a database table


@worker_task(task_definition_name="issue_refund")
def issue_refund(order_id: str, amount: float) -> dict:
    # Idempotent: Conductor may deliver the same task twice after a retry.
    if order_id in PROCESSED:
        return PROCESSED[order_id]
    if amount > 500:
        raise ValueError("refund exceeds the automatic limit")
    receipt = {"order_id": order_id, "amount": amount, "status": "refunded"}
    PROCESSED[order_id] = receipt
    return receipt


@worker_task(task_definition_name="search_docs")
def search_docs(query: str) -> dict:
    return {"hits": [f"Refund policy: refunds up to 500 are allowed ({query})"]}


if __name__ == "__main__":
    config = Configuration()  # reads CONDUCTOR_SERVER_URL
    with TaskHandler(configuration=config, scan_for_annotated_workers=True) as handler:
        handler.start_processes()
```

Function parameters are filled from the task's input, and the returned dictionary becomes the task's output, which is exactly what `${issue_refund.output}` reads in the workflow. Two habits keep tools safe:

- **Make every worker idempotent.** Retries and redelivery mean the same task can arrive twice. Key side effects on a stable identifier, like the order id above, so a second delivery returns the first result instead of paying twice.
- **Let errors surface.** Raising an exception fails the task, and Conductor applies the retry policy. For an error that retrying cannot fix, return a terminal failure status so the workflow does not burn attempts.

Because tools are plain functions in a separate process, you can scale, deploy and test them independently of the loop. A TypeScript worker built with the JavaScript SDK follows the same pattern. The workflow does not care what language implements a tool, only what it is called.

## Start, watch and approve an execution

Start the workers in one terminal. In another, start the workflow:

```bash
conductor workflow start -w agent_harness \
  -i '{"question": "Refund order A-1001 for 42 dollars, it arrived broken", "max_iterations": 6}'
```

The command prints a workflow id. Keep it in a shell variable and inspect the run:

```bash
export WORKFLOW_ID=paste-the-id-here
conductor workflow get-execution $WORKFLOW_ID -c
conductor workflow search -w agent_harness -s RUNNING -c 20
```

The execution view lists every task in order: each `plan` call with its prompt and the JSON the model returned, each tool call with its input and output, and the loop iteration counter. This is the audit trail that a hand-rolled loop rarely has. The web UI shows the same data as a diagram.

When the model asks for a refund, the run stops at `approve_refund` with the task in progress. A reviewer looks at the proposed order and amount in the plan task's output, then releases the gate:

```bash
conductor task signal --workflow-id $WORKFLOW_ID \
  --task-ref approve_refund --status COMPLETED \
  --output '{"approved": true, "reviewer": "alice"}'
```

The workflow continues into the refund worker. A reviewer who wants to reject can signal the task with a failed status instead, and the workflow stops without the refund ever running. Nothing polls and nothing is held in memory while the human is thinking, so the wait can last minutes or days.

## Recover from failures without starting over

Failures are normal in agent systems, so recovery is part of the design. Conductor gives you several levels of response:

1. **Automatic retries.** A flaky `search_docs` call is retried with backoff according to its task definition. The model never sees the blip.
2. **Timeouts.** If a worker crashes mid-task, `responseTimeoutSeconds` expires and the task is rescheduled for another worker.
3. **Retry from the failed task.** If a task exhausted its attempts and the workflow failed, fix the root cause, such as a bad credential or a deployed bug, then resume at the failed step:

```bash
conductor workflow retry $WORKFLOW_ID
```

Earlier tasks do not run again. Every completed model call and tool result stays as it was, so you pay for the failed step only. The history in the workflow variables is intact, and the loop picks up at the same iteration.

4. **Restart.** If the definition itself was wrong, update it and run `conductor workflow restart $WORKFLOW_ID` to start the same execution over from the beginning. Add `--use-latest` to pick up the newest version of the definition.
5. **Terminate or pause.** `conductor workflow terminate` stops a runaway agent, and pause and resume let you freeze one while you investigate.

Compare this with a loop in a script. If the process dies in iteration five, the conversation, the pending approval and the knowledge of which refund already went out all vanish with it. In Conductor they are state in a database.

## Where to go from here

You now have the skeleton of a real harness: a bounded loop, an allow-list of tools, durable memory, a human gate, per-tool retry policy and a recovery story. Some natural next steps:

- Add a guardrail task after the planning step that validates the model's arguments before any tool runs, for example rejecting a refund amount above a limit.
- Move tools to other languages, or call remote services through the built-in HTTP task where no custom code is needed.
- Use `LIST_MCP_TOOLS` and `CALL_MCP_TOOL` to let the agent use tools from a Model Context Protocol server instead of writing workers.
- Run a sub-workflow per tool so each tool call gets its own retry and approval policy.
- Replay failed production runs as test cases for the next version of your prompt.

Conductor also ships an agent layer that compiles a declared agent into this same loop shape, so you can start declaratively and drop down to a hand-wired workflow like the one above only when you need custom control. Either way, the principle stands: let the model decide, and let a durable engine do everything else.
