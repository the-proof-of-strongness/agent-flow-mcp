import { applyWorkflowEvent, createEmptyState } from "./reducer.js";
import type { Persistence } from "./persistence.js";
import type { WorkflowEvent, WorkflowSession, WorkflowState } from "./types.js";

export type WorkflowSubscriber = (
  event: WorkflowEvent,
  session: WorkflowSession
) => void;

export type WorkflowStore = {
  applyEvent: (event: WorkflowEvent) => WorkflowSession;
  getState: () => WorkflowState;
  getSessions: () => WorkflowSession[];
  getSession: (sessionId: string) => WorkflowSession | undefined;
  subscribe: (subscriber: WorkflowSubscriber) => () => void;
};

export type WorkflowStoreOptions = {
  initialState?: WorkflowState;
  persistence?: Persistence;
};

export function createWorkflowStore(
  options: WorkflowStoreOptions = {}
): WorkflowStore {
  let state = options.initialState ?? createEmptyState();
  const persistence = options.persistence;
  const subscribers = new Set<WorkflowSubscriber>();

  return {
    applyEvent(event) {
      state = applyWorkflowEvent(state, event);
      const session = state.sessions[event.sessionId];

      if (persistence) {
        persistence.persist(event, session);
      }

      for (const subscriber of subscribers) {
        subscriber(event, session);
      }

      return session;
    },
    getState() {
      return state;
    },
    getSessions() {
      return Object.values(state.sessions).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      );
    },
    getSession(sessionId) {
      return state.sessions[sessionId];
    },
    subscribe(subscriber) {
      subscribers.add(subscriber);
      return () => {
        subscribers.delete(subscriber);
      };
    }
  };
}

export const defaultWorkflowStore = createWorkflowStore();
