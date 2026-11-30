import { servedType } from "./served-type.server";

export const serverOnlySentinel = "LAUNCH_SERVER_ONLY_DATABASE_SENTINEL";
export const stats = {
  contexts: 0,
  directQueries: 0,
  httpQueries: 0,
  signedInChecks: 0,
  finishedQueries: 0,
  abortedQueries: 0,
  addCalls: 0,
  completeCalls: 0,
  removeCalls: 0,
  writes: 0,
  streamsStarted: 0,
  streamsAborted: 0,
  streamsReturned: 0,
  // The ticks stream's caller left while it waited on a timer, and that timer still fired.
  streamsAbortedWhileWaiting: 0,
  streamsResumedAfterAbort: 0,
  channelsStarted: 0,
  channelsAborted: 0,
  channelsReturned: 0,
  channelCallsSettled: 0,
  // The add channel's raw-probe cleanup, which awaits a timer after its socket closed, finished.
  channelCleanupsAfterClose: 0,
  // Test-only: every filter todos.filter was asked for, in order.
  filterInputs: [] as string[],
  uploadCalls: 0,
  // Test-only: calls that reached the cacheable file procedures' handlers.
  cachedFileCalls: 0,
  scriptFileCalls: 0,
  // Test-only: handleRequest's replies by status, so a refusal is counted even when the
  // client never sees it.
  rpcReplies: {} as Record<string, number>,
};

// Counts one of handleRequest's replies.
export function countReply(status: number): void {
  stats.rpcReplies[status] = (stats.rpcReplies[status] ?? 0) + 1;
}

// Called whenever a user's todos change, for the live list.
const listeners = new Map<string, Set<() => void>>();

function changed(user: string): void {
  for (const listener of listeners.get(user) ?? []) {
    listener();
  }
}

interface Todo {
  id: string;
  title: string;
  completed: boolean;
}

const rows = new Map<string, Todo[]>();

export interface StoredFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly lastModified: number;
  readonly sha256: string;
}

export interface Upload {
  readonly label: string;
  // Whether the procedure middleware saw every file as a File.
  readonly middlewareSawFiles: boolean;
  readonly files: readonly StoredFile[];
}

/** A file of a user's last upload, as the page lists it: no bytes. */
export interface SavedFile {
  readonly id: string;
  readonly name: string;
  // The type the example serves it with, derived from its bytes.
  readonly type: string;
  readonly size: number;
  readonly sha256: string;
}

interface KeptFile extends SavedFile {
  readonly bytes: Uint8Array<ArrayBuffer>;
}

// Each user's last upload, with every file's bytes under a fresh id.
const kept = new Map<string, readonly KeptFile[]>();

function todosForUser(user: string): Todo[] {
  let todos = rows.get(user);

  if (!todos) {
    todos = [{ id: `${user}-initial`, title: `${user}: Review todos`, completed: false }];
    rows.set(user, todos);
  }

  return todos;
}

export const db = {
  todos: {
    async listForUser(user: string, delayed: boolean) {
      let delay = 30;

      if (delayed) {
        delay = 600;
      }

      await new Promise((resolve) => setTimeout(resolve, delay));
      stats.finishedQueries += 1;

      return todosForUser(user);
    },
    async addForUser(user: string, title: string): Promise<Todo> {
      stats.addCalls += 1;

      const todo = { id: crypto.randomUUID(), title, completed: false };

      todosForUser(user).push(todo);
      stats.writes += 1;
      changed(user);

      return todo;
    },
    async snapshotForUser(user: string): Promise<Todo[]> {
      return todosForUser(user).map((todo) => ({ ...todo }));
    },
    // Yields the user's todos now and after every change, until `signal` aborts.
    async *watchForUser(user: string, signal: AbortSignal): AsyncGenerator<Todo[], void> {
      let wake: (() => void) | undefined;
      const notify = () => wake?.();
      let own = listeners.get(user);

      if (!own) {
        own = new Set();
        listeners.set(user, own);
      }

      own.add(notify);
      signal.addEventListener("abort", notify);

      try {
        while (!signal.aborted) {
          const next = new Promise<void>((resolve) => {
            wake = resolve;
          });

          yield todosForUser(user).map((todo) => ({ ...todo }));
          await next;
        }
      } finally {
        own.delete(notify);
        signal.removeEventListener("abort", notify);
      }
    },
    async findForUser(user: string, id: string): Promise<Todo | null> {
      for (const todo of todosForUser(user)) {
        if (todo.id === id) {
          return { ...todo };
        }
      }

      return null;
    },
    async completeForUser(user: string, id: string): Promise<Todo | null> {
      stats.completeCalls += 1;

      for (const todo of todosForUser(user)) {
        if (todo.id !== id) {
          continue;
        }

        if (!todo.completed) {
          todo.completed = true;
          stats.writes += 1;
          changed(user);
        }

        return todo;
      }

      return null;
    },
    async removeForUser(user: string, id: string): Promise<boolean> {
      stats.removeCalls += 1;

      const todos = todosForUser(user);
      const index = todos.findIndex((todo) => todo.id === id);

      if (index === -1) {
        return false;
      }

      todos.splice(index, 1);
      stats.writes += 1;
      changed(user);

      return true;
    },
  },
  uploads: {
    // Keeps only the user's last upload: each file's bytes and what it reports about them.
    async saveForUser(
      user: string,
      upload: Upload,
      contents: readonly Uint8Array<ArrayBuffer>[],
    ): Promise<Upload> {
      const files: KeptFile[] = [];

      for (const [index, file] of upload.files.entries()) {
        const bytes = contents[index];

        files.push({
          id: crypto.randomUUID(),
          name: file.name,
          type: servedType(bytes),
          size: file.size,
          sha256: file.sha256,
          bytes,
        });
      }

      stats.uploadCalls += 1;
      kept.set(user, files);

      return upload;
    },
    lastForUser(user: string): SavedFile[] {
      const files: SavedFile[] = [];

      for (const { id, name, type, size, sha256 } of kept.get(user) ?? []) {
        files.push({ id, name, type, size, sha256 });
      }

      return files;
    },
    // The stored file, or `undefined` for an id this user's last upload doesn't hold.
    fileForUser(user: string, id: string): File | undefined {
      const file = kept.get(user)?.find((candidate) => candidate.id === id);

      if (file === undefined) {
        return undefined;
      }

      return new File([file.bytes], file.name, { type: file.type });
    },
  },
};
