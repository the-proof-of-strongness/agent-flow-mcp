import type {
  WorkflowEdge,
  WorkflowEvent,
  WorkflowNode,
  WorkflowSession,
  WorkflowState,
  WorkflowStatus,
  WorkflowQuestion,
  WorkflowDocRef,
  WorkflowTest
} from "./types.js";

type PlanStep = {
  id?: string;
  title: string;
  summary?: string;
  status?: WorkflowStatus;
  dependsOn?: string[];
};

export function createEmptyState(): WorkflowState {
  return {
    sessions: {}
  };
}

export function applyWorkflowEvent(
  state: WorkflowState,
  event: WorkflowEvent
): WorkflowState {
  const next: WorkflowState = {
    sessions: { ...state.sessions }
  };
  const session = ensureSession(next.sessions[event.sessionId], event);

  switch (event.type) {
    case "session_started":
      next.sessions[event.sessionId] = {
        ...session,
        agent: readAgent(event.payload.agent),
        cwd: readOptionalString(event.payload.cwd),
        goal: readOptionalString(event.payload.goal),
        status: "running",
        updatedAt: event.timestamp,
        events: [...session.events, event]
      };
      return next;
    case "plan_replaced":
      next.sessions[event.sessionId] = replacePlan(session, event);
      return next;
    case "node_updated":
      next.sessions[event.sessionId] = updateNode(session, event);
      return next;
    case "test_recorded":
      next.sessions[event.sessionId] = recordTest(session, event);
      return next;
    case "question_recorded":
      next.sessions[event.sessionId] = recordQuestion(session, event);
      return next;
    case "doc_recorded":
      next.sessions[event.sessionId] = recordDoc(session, event);
      return next;
    case "summary_added":
      next.sessions[event.sessionId] = addSummary(session, event);
      return next;
    case "session_completed":
    case "session_failed":
      next.sessions[event.sessionId] = {
        ...session,
        status: event.type === "session_completed" ? "complete" : "failed",
        updatedAt: event.timestamp,
        events: [...session.events, event]
      };
      return next;
    default:
      next.sessions[event.sessionId] = {
        ...session,
        updatedAt: event.timestamp,
        events: [...session.events, event]
      };
      return next;
  }
}

function addSummary(session: WorkflowSession, event: WorkflowEvent): WorkflowSession {
  const nodeId = readOptionalString(event.payload.nodeId);
  if (!nodeId) {
    return {
      ...session,
      updatedAt: event.timestamp,
      events: [...session.events, event]
    };
  }

  return {
    ...session,
    updatedAt: event.timestamp,
    nodes: session.nodes.map((node) =>
      node.id === nodeId
        ? {
            ...node,
            summary: readRequiredString(event.payload.summary, "summary"),
            updatedAt: event.timestamp
          }
        : node
    ),
    events: [...session.events, event]
  };
}

function ensureSession(
  session: WorkflowSession | undefined,
  event: WorkflowEvent
): WorkflowSession {
  if (session) {
    return session;
  }

  return {
    id: event.sessionId,
    agent: "unknown",
    createdAt: event.timestamp,
    updatedAt: event.timestamp,
    status: "idle",
    nodes: [],
    edges: [],
    events: []
  };
}

function replacePlan(session: WorkflowSession, event: WorkflowEvent): WorkflowSession {
  const steps = readPlanSteps(event.payload.steps);
  const nodes = steps.map((step, index): WorkflowNode => {
    const id = step.id ?? `step-${index + 1}`;
    return {
      id,
      title: step.title,
      kind: "task",
      status: step.status ?? "pending",
      summary: step.summary,
      updatedAt: event.timestamp,
      order: index,
      source: {
        type: "mcp-tool",
        eventName: event.type
      }
    };
  });

  return {
    ...session,
    goal: readOptionalString(event.payload.goal) ?? session.goal,
    updatedAt: event.timestamp,
    status: "running",
    activeNodeId: nodes.find((node) => node.status === "in_progress")?.id,
    nodes,
    edges: buildDependencyEdges(steps, nodes),
    events: [...session.events, event]
  };
}

function updateNode(session: WorkflowSession, event: WorkflowEvent): WorkflowSession {
  const nodeId = readRequiredString(event.payload.nodeId, "nodeId");
  const status = event.payload.status as WorkflowStatus | undefined;
  const nodes = session.nodes.map((node) => {
    if (node.id !== nodeId) {
      return node;
    }

    return {
      ...node,
      status: status ?? node.status,
      summary: readOptionalString(event.payload.summary) ?? node.summary,
      details: readOptionalString(event.payload.details) ?? node.details,
      updatedAt: event.timestamp,
      completedAt: status === "complete" ? event.timestamp : node.completedAt
    };
  });

  return {
    ...session,
    updatedAt: event.timestamp,
    activeNodeId:
      status === "in_progress"
        ? nodeId
        : session.activeNodeId === nodeId && status === "complete"
          ? undefined
          : session.activeNodeId,
    nodes,
    events: [...session.events, event]
  };
}

function recordTest(session: WorkflowSession, event: WorkflowEvent): WorkflowSession {
  const nodeId = readRequiredString(event.payload.nodeId, "nodeId");
  const testId = readOptionalString(event.payload.id) ?? crypto.randomUUID();
  const test: WorkflowTest = {
    id: testId,
    name: readRequiredString(event.payload.name, "name"),
    status: event.payload.status as WorkflowTest["status"],
    ...optionalProp("message", readOptionalString(event.payload.message)),
    ...optionalProp("lastRunAt", readOptionalString(event.payload.lastRunAt)),
    updatedAt: event.timestamp
  };

  const nodes = session.nodes.map((node) => {
    if (node.id !== nodeId) {
      return node;
    }

    const tests = upsertById(node.tests ?? [], test);
    return {
      ...node,
      tests,
      updatedAt: event.timestamp
    };
  });

  return {
    ...session,
    updatedAt: event.timestamp,
    nodes,
    events: [...session.events, event]
  };
}

function recordQuestion(session: WorkflowSession, event: WorkflowEvent): WorkflowSession {
  const nodeId = readRequiredString(event.payload.nodeId, "nodeId");
  const question: WorkflowQuestion = {
    id: readOptionalString(event.payload.id) ?? crypto.randomUUID(),
    text: readRequiredString(event.payload.text, "text"),
    status: readQuestionStatus(event.payload.status),
    ...optionalProp("answer", readOptionalString(event.payload.answer)),
    ...optionalProp("answeredAt", readOptionalString(event.payload.answeredAt)),
    updatedAt: event.timestamp
  };

  return {
    ...session,
    updatedAt: event.timestamp,
    nodes: session.nodes.map((node) =>
      node.id === nodeId
        ? { ...node, questions: upsertById(node.questions ?? [], question), updatedAt: event.timestamp }
        : node
    ),
    events: [...session.events, event]
  };
}

function recordDoc(session: WorkflowSession, event: WorkflowEvent): WorkflowSession {
  const nodeId = readRequiredString(event.payload.nodeId, "nodeId");
  const doc: WorkflowDocRef = {
    id: readOptionalString(event.payload.id) ?? crypto.randomUUID(),
    title: readRequiredString(event.payload.title, "title"),
    ...optionalProp("path", readOptionalString(event.payload.path)),
    ...optionalProp("content", readOptionalString(event.payload.content)),
    updatedAt: event.timestamp
  };

  return {
    ...session,
    updatedAt: event.timestamp,
    nodes: session.nodes.map((node) =>
      node.id === nodeId
        ? { ...node, docs: upsertById(node.docs ?? [], doc), updatedAt: event.timestamp }
        : node
    ),
    events: [...session.events, event]
  };
}

function buildDependencyEdges(
  steps: PlanStep[],
  nodes: WorkflowNode[]
): WorkflowEdge[] {
  const nodeIds = new Set(nodes.map((node) => node.id));
  return steps.flatMap((step, index) => {
    const to = nodes[index].id;
    return (step.dependsOn ?? [])
      .filter((from) => nodeIds.has(from))
      .map((from) => ({
        id: `${from}->${to}`,
        from,
        to,
        kind: "dependency" as const
      }));
  });
}

function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  if (index === -1) {
    return [...items, item];
  }

  return items.map((existing, itemIndex) =>
    itemIndex === index ? item : existing
  );
}

function readPlanSteps(value: unknown): PlanStep[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((step): step is Record<string, unknown> => typeof step === "object" && step !== null)
    .map((step) => ({
      id: readOptionalString(step.id),
      title: readRequiredString(step.title, "title"),
      summary: readOptionalString(step.summary),
      status: step.status as WorkflowStatus | undefined,
      dependsOn: Array.isArray(step.dependsOn)
        ? step.dependsOn.filter((id): id is string => typeof id === "string")
        : undefined
    }));
}

function readAgent(value: unknown): WorkflowSession["agent"] {
  if (value === "codex" || value === "claude-code") {
    return value;
  }
  return "unknown";
}

function readQuestionStatus(value: unknown): WorkflowQuestion["status"] {
  if (value === "answered" || value === "dismissed") {
    return value;
  }
  return "open";
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function readRequiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Expected ${field} to be a non-empty string`);
  }
  return value;
}

function optionalProp<Key extends string, Value>(
  key: Key,
  value: Value | undefined
): Record<Key, Value> | Record<string, never> {
  return value === undefined ? {} : { [key]: value } as Record<Key, Value>;
}
