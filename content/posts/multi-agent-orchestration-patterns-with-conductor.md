---
title: Multi-Agent Orchestration Patterns with Conductor
slug: multi-agent-orchestration-patterns-with-conductor
date: 2026-12-05
description: Build sequential, parallel, router, supervisor, evaluator and human-in-the-loop multi-agent patterns as Conductor workflows.
tags: [conductor, agents, multi-agent, orchestration]
---

Most multi-agent demos are a loop in a single process. That works until an agent takes four minutes, a provider returns a 429, or the pod restarts halfway through a plan. A multi-agent system is a distributed system, and it needs the things distributed systems need: durable state, retries, timeouts and a way to see what happened.

Conductor OSS gives you those for free. Each agent step is a task, each task is persisted before and after it runs, and the whole run is inspectable. If you want the longer argument, read [why agents need a durable workflow engine](/blog/durable-workflow-engine-for-agent-orchestration/). If you want the single-agent version of this post, read [Conductor as an agent harness](/blog/conductor-oss-agent-harness/). Here we go one step further and compose several agents.

Every pattern below is a plain JSON workflow definition. Agents are either `LLM_CHAT_COMPLETE` system tasks or `SIMPLE` tasks served by your own workers. Data moves between them with expressions such as `${researcher.output.result}`.

## Sequential pipeline

Use a pipeline when each agent needs the previous agent's output and the order never changes: a researcher gathers facts, a writer drafts, an editor tightens. It is the simplest pattern and the right default.

```json
{
  "name": "content_pipeline",
  "version": 1,
  "schemaVersion": 2,
  "inputParameters": ["topic"],
  "tasks": [
    {
      "name": "research",
      "taskReferenceName": "researcher",
      "type": "LLM_CHAT_COMPLETE",
      "inputParameters": {
        "llmProvider": "openai",
        "model": "gpt-4o",
        "messages": [
          { "role": "system", "message": "You are a researcher. Return key facts as bullet points." },
          { "role": "user", "message": "Topic: ${workflow.input.topic}" }
        ]
      }
    },
    {
      "name": "write",
      "taskReferenceName": "writer",
      "type": "LLM_CHAT_COMPLETE",
      "inputParameters": {
        "llmProvider": "openai",
        "model": "gpt-4o",
        "messages": [
          { "role": "system", "message": "You are a writer. Draft a short article from these facts." },
          { "role": "user", "message": "${researcher.output.result}" }
        ]
      }
    },
    {
      "name": "edit",
      "taskReferenceName": "editor",
      "type": "LLM_CHAT_COMPLETE",
      "inputParameters": {
        "llmProvider": "openai",
        "model": "gpt-4o",
        "messages": [
          { "role": "system", "message": "You are an editor. Fix clarity and tone." },
          { "role": "user", "message": "${writer.output.result}" }
        ]
      }
    }
  ],
  "outputParameters": { "article": "${editor.output.result}" }
}
```

**Failure handling.** Each task has its own retry policy, so a flaky provider retries one step instead of restarting the pipeline. Set `retryCount`, `retryLogic` and `timeoutSeconds` on the task definition, and mark nice-to-have steps with `"optional": true` so their failure does not fail the run. Because the researcher's output is already persisted, a retry of the writer never repeats the research.

## Parallel fan-out and fan-in

Use fan-out when agents are independent: three reviewers looking at the same document, or one agent per data source. Latency drops to the slowest branch instead of the sum.

`FORK_JOIN` runs a fixed set of branches and `JOIN` waits for the ones you name.

```json
{
  "name": "parallel_review",
  "version": 1,
  "schemaVersion": 2,
  "inputParameters": ["document"],
  "tasks": [
    {
      "name": "fork_reviewers",
      "taskReferenceName": "fork_reviewers",
      "type": "FORK_JOIN",
      "forkTasks": [
        [
          {
            "name": "security_review",
            "taskReferenceName": "security",
            "type": "LLM_CHAT_COMPLETE",
            "inputParameters": {
              "llmProvider": "openai",
              "model": "gpt-4o",
              "messages": [
                { "role": "system", "message": "Review for security problems." },
                { "role": "user", "message": "${workflow.input.document}" }
              ]
            }
          }
        ],
        [
          {
            "name": "style_review",
            "taskReferenceName": "style",
            "type": "LLM_CHAT_COMPLETE",
            "inputParameters": {
              "llmProvider": "openai",
              "model": "gpt-4o",
              "messages": [
                { "role": "system", "message": "Review for style and clarity." },
                { "role": "user", "message": "${workflow.input.document}" }
              ]
            }
          }
        ]
      ]
    },
    {
      "name": "join_reviewers",
      "taskReferenceName": "join_reviewers",
      "type": "JOIN",
      "joinOn": ["security", "style"]
    }
  ],
  "outputParameters": {
    "security": "${security.output.result}",
    "style": "${style.output.result}"
  }
}
```

When the number of agents is only known at run time, switch to `FORK_JOIN_DYNAMIC`. It takes a list of tasks and their inputs, forks one branch per entry, and still pairs with a `JOIN`. We use it in the supervisor section below.

**Failure handling.** A failed branch fails the join by default. Put `"optional": true` on branches whose absence you can tolerate, and give each branch its own `timeoutSeconds` so one slow agent cannot hold the join forever.

## Router

Use a router when different inputs deserve different specialists: billing questions go to one agent, technical questions to another. A cheap classifier agent labels the input and a `SWITCH` task picks the branch.

```json
{
  "name": "support_router",
  "version": 1,
  "schemaVersion": 2,
  "inputParameters": ["question"],
  "tasks": [
    {
      "name": "classify",
      "taskReferenceName": "classifier",
      "type": "LLM_CHAT_COMPLETE",
      "inputParameters": {
        "llmProvider": "openai",
        "model": "gpt-4o-mini",
        "temperature": 0,
        "messages": [
          { "role": "system", "message": "Answer with exactly one word: billing, technical or other." },
          { "role": "user", "message": "${workflow.input.question}" }
        ]
      }
    },
    {
      "name": "route",
      "taskReferenceName": "route",
      "type": "SWITCH",
      "evaluatorType": "value-param",
      "expression": "label",
      "inputParameters": { "label": "${classifier.output.result}" },
      "decisionCases": {
        "billing": [
          { "name": "billing_agent", "taskReferenceName": "billing_agent", "type": "SIMPLE", "inputParameters": { "question": "${workflow.input.question}" } }
        ],
        "technical": [
          { "name": "technical_agent", "taskReferenceName": "technical_agent", "type": "SIMPLE", "inputParameters": { "question": "${workflow.input.question}" } }
        ]
      },
      "defaultCase": [
        { "name": "general_agent", "taskReferenceName": "general_agent", "type": "SIMPLE", "inputParameters": { "question": "${workflow.input.question}" } }
      ]
    }
  ]
}
```

**Failure handling.** Models do not always obey "one word". The `defaultCase` is your safety net: any unexpected label lands on a general agent instead of failing the run. Set the classifier temperature to 0 and keep its timeout short, since it sits on the critical path of every request.

## Supervisor and workers

Use a supervisor when the work cannot be planned up front. A supervisor agent reads the goal and produces a plan, and each planned step is handed to a worker agent. Make every worker its own workflow and call it as a `SUB_WORKFLOW`: workers get their own versioning, their own execution history and can be reused by other supervisors.

```json
{
  "name": "supervisor_workflow",
  "version": 1,
  "schemaVersion": 2,
  "inputParameters": ["goal"],
  "tasks": [
    {
      "name": "plan",
      "taskReferenceName": "supervisor",
      "type": "LLM_CHAT_COMPLETE",
      "inputParameters": {
        "llmProvider": "openai",
        "model": "gpt-4o",
        "jsonOutput": true,
        "messages": [
          { "role": "system", "message": "Split the goal into subtasks. Return JSON: {\"subtasks\": [\"...\"]}." },
          { "role": "user", "message": "${workflow.input.goal}" }
        ]
      }
    },
    {
      "name": "build_fork",
      "taskReferenceName": "build_fork",
      "type": "SIMPLE",
      "inputParameters": { "subtasks": "${supervisor.output.result.subtasks}", "worker": "worker_agent" }
    },
    {
      "name": "fork_workers",
      "taskReferenceName": "fork_workers",
      "type": "FORK_JOIN_DYNAMIC",
      "inputParameters": {
        "dynamicTasks": "${build_fork.output.dynamicTasks}",
        "dynamicTasksInput": "${build_fork.output.dynamicTasksInput}"
      },
      "dynamicForkTasksParam": "dynamicTasks",
      "dynamicForkTasksInputParamName": "dynamicTasksInput"
    },
    {
      "name": "join_workers",
      "taskReferenceName": "join_workers",
      "type": "JOIN"
    },
    {
      "name": "synthesize",
      "taskReferenceName": "synthesizer",
      "type": "LLM_CHAT_COMPLETE",
      "inputParameters": {
        "llmProvider": "openai",
        "model": "gpt-4o",
        "messages": [
          { "role": "system", "message": "Combine the worker results into one answer." },
          { "role": "user", "message": "${join_workers.output}" }
        ]
      }
    }
  ]
}
```

The small `build_fork` worker turns the plan into the list that `FORK_JOIN_DYNAMIC` expects: one entry per subtask, each with `"type": "SUB_WORKFLOW"` and a `subWorkflowParam` naming the worker workflow. The worker workflow is an ordinary definition, for example a researcher that loops over tools. A static call to a worker looks like this:

```json
{
  "name": "worker_agent",
  "taskReferenceName": "worker_call",
  "type": "SUB_WORKFLOW",
  "subWorkflowParam": { "name": "worker_agent", "version": 1 },
  "inputParameters": { "subtask": "${workflow.input.subtask}" }
}
```

**Failure handling.** Workers fail independently. Give the worker workflow its own `timeoutSeconds` and `retryCount`, and let the supervisor decide what to do with a missing result in the synthesis prompt. Because each worker run is a separate execution, you can open exactly the one that failed.

## Evaluator-optimizer loop

Use this loop when quality matters more than speed: a generator drafts, a critic scores, and the generator revises until the critic is happy. `DO_WHILE` runs the body repeatedly while its `loopCondition` holds.

```json
{
  "name": "evaluator_optimizer",
  "version": 1,
  "schemaVersion": 2,
  "inputParameters": ["brief"],
  "tasks": [
    {
      "name": "refine_loop",
      "taskReferenceName": "refine_loop",
      "type": "DO_WHILE",
      "evaluatorType": "graaljs",
      "inputParameters": {
        "refine_loop": "${refine_loop.output}",
        "approved": "${critic.output.result.approved}"
      },
      "loopCondition": "(function(){ return $.approved !== true && $.refine_loop['iteration'] < 3; })();",
      "loopOver": [
        {
          "name": "generate",
          "taskReferenceName": "generator",
          "type": "LLM_CHAT_COMPLETE",
          "inputParameters": {
            "llmProvider": "openai",
            "model": "gpt-4o",
            "messages": [
              { "role": "system", "message": "Write or revise the draft. Apply the critic feedback if present." },
              { "role": "user", "message": "Brief: ${workflow.input.brief}" }
            ]
          }
        },
        {
          "name": "critique",
          "taskReferenceName": "critic",
          "type": "LLM_CHAT_COMPLETE",
          "inputParameters": {
            "llmProvider": "openai",
            "model": "gpt-4o",
            "jsonOutput": true,
            "messages": [
              { "role": "system", "message": "Score the draft. Return JSON: {\"approved\": true or false, \"feedback\": \"...\"}." },
              { "role": "user", "message": "${generator.output.result}" }
            ]
          }
        }
      ]
    }
  ],
  "outputParameters": { "draft": "${generator.output.result}" }
}
```

**Failure handling.** The bound on iterations is the important line. The condition only sees values wired into the task's `inputParameters`, which is why the critic's verdict and the loop's own output are passed in. Without the `iteration < 3` clause a picky critic loops forever and burns tokens. Choose the bound from your budget, and decide what happens when the loop exits unapproved: ship the last draft, or follow the loop with a `SWITCH` that escalates to a person.

## Human in the loop

Use an approval gate before any effectful step: sending an email, merging a pull request, issuing a refund. A `HUMAN` task pauses the workflow durably until someone completes it through the API or UI. Nothing is polling and no worker is holding a thread.

```json
{
  "name": "approved_publish",
  "version": 1,
  "schemaVersion": 2,
  "inputParameters": ["draft"],
  "tasks": [
    {
      "name": "approval",
      "taskReferenceName": "approval",
      "type": "HUMAN",
      "inputParameters": { "draft": "${workflow.input.draft}" }
    },
    {
      "name": "decision",
      "taskReferenceName": "decision",
      "type": "SWITCH",
      "evaluatorType": "value-param",
      "expression": "approved",
      "inputParameters": { "approved": "${approval.output.approved}" },
      "decisionCases": {
        "true": [
          { "name": "publish_post", "taskReferenceName": "publish", "type": "SIMPLE", "inputParameters": { "draft": "${workflow.input.draft}" } }
        ]
      },
      "defaultCase": []
    }
  ]
}
```

A reviewer completes the task by updating it with an output such as `{"approved": true}`. The workflow then resumes exactly where it stopped, even if the server restarted in between.

**Failure handling.** People are slow. Put a `timeoutSeconds` on the task and a `timeoutPolicy` of `TIME_OUT_WF` or `ALERT_ONLY` in its task definition so an unattended approval does not sit forever.

## Putting it together

Real systems combine these patterns. A research assistant might route a request with a `SWITCH`, hand complex ones to a supervisor that fans out workers as `SUB_WORKFLOW` tasks, pass the combined result through an evaluator loop, and stop at a `HUMAN` gate before publishing. Because every pattern is a workflow and every workflow can be a sub-workflow, composition is just nesting:

```json
{
  "name": "research_assistant",
  "version": 1,
  "schemaVersion": 2,
  "inputParameters": ["goal"],
  "tasks": [
    {
      "name": "supervise",
      "taskReferenceName": "supervise",
      "type": "SUB_WORKFLOW",
      "subWorkflowParam": { "name": "supervisor_workflow", "version": 1 },
      "inputParameters": { "goal": "${workflow.input.goal}" }
    },
    {
      "name": "refine",
      "taskReferenceName": "refine",
      "type": "SUB_WORKFLOW",
      "subWorkflowParam": { "name": "evaluator_optimizer", "version": 1 },
      "inputParameters": { "brief": "${supervise.output.result}" }
    },
    {
      "name": "publish_gate",
      "taskReferenceName": "publish_gate",
      "type": "SUB_WORKFLOW",
      "subWorkflowParam": { "name": "approved_publish", "version": 1 },
      "inputParameters": { "draft": "${refine.output.draft}" }
    }
  ]
}
```

To run it, register each definition and start the top-level workflow. With the REST API against a local server:

```bash
curl -X POST http://localhost:8080/api/metadata/workflow \
  -H 'Content-Type: application/json' -d @supervisor_workflow.json

curl -X POST http://localhost:8080/api/workflow/research_assistant \
  -H 'Content-Type: application/json' \
  -d '{"goal": "Compare vector databases for a support bot"}'
```

The second call returns a workflow id. The `conductor` CLI does the same with its workflow create and start commands, if you prefer a terminal flow.

For observability, open the execution in the Conductor UI and you see the whole tree: which agent ran, its exact prompt and response, how long it took and how often it retried. Sub-workflows link to their own executions, so a bad worker is one click away. Search executions by status to find failures, tag runs with a correlation id so you can follow one user request across agents, and watch retry counts: a worker that always needs three attempts is telling you about a prompt or a provider problem.

Start with a pipeline. Add a fan-out when latency hurts, a router when inputs diverge, a supervisor when plans vary, a loop when quality needs a check, and a human gate when the action cannot be undone. Each step is a small change to a JSON file, and none of them costs you durability.
