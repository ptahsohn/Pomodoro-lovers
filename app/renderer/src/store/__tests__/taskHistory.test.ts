import { configureStore, createAction } from "@reduxjs/toolkit";
import {
  createTaskHistoryMiddleware,
  diffDone,
} from "store/taskHistory";
import type { TaskList } from "store/tasks/types";

const list = (cards: [string, boolean][]): TaskList[] => [
  {
    _id: "l1",
    title: "WORK",
    priority: true,
    cards: cards.map(([id, done]) => ({
      _id: id,
      text: `Task ${id}`,
      description: "",
      done,
    })),
  },
];

describe("diffDone", () => {
  it("finds newly done cards", () => {
    const { done, undone } = diffDone(
      list([
        ["a", false],
        ["b", false],
      ]),
      list([
        ["a", true],
        ["b", false],
      ])
    );
    expect(done.map((c) => c.cardId)).toEqual(["a"]);
    expect(done[0].listTitle).toBe("WORK");
    expect(undone).toEqual([]);
  });

  it("finds cards marked not done again", () => {
    expect(
      diffDone(list([["a", true]]), list([["a", false]])).undone
    ).toEqual(["a"]);
  });

  it("keeps the history when a done card is deleted", () => {
    expect(diffDone(list([["a", true]]), list([]))).toEqual({
      done: [],
      undone: [],
    });
  });
});

describe("task history middleware", () => {
  const set = createAction<TaskList[]>("set");
  const hydrate = createAction<TaskList[]>("hydrate");

  function setup() {
    const recorded: string[] = [];
    const reducer = (
      state = { tasks: { present: list([["a", false]]) } },
      action: any
    ) =>
      set.match(action) || hydrate.match(action)
        ? { tasks: { present: action.payload } }
        : state;
    const store = configureStore({
      reducer,
      middleware: (d) =>
        d().concat(
          createTaskHistoryMiddleware(
            () => true,
            {
              done: async (c) => recorded.push(`done:${c.cardId}`),
              undone: async (id) => recorded.push(`undone:${id}`),
            },
            (a) => hydrate.match(a as any)
          )
        ),
    });
    return { store, recorded };
  }

  it("records done and undone", () => {
    const { store, recorded } = setup();
    store.dispatch(set(list([["a", true]])));
    store.dispatch(set(list([["a", false]])));
    expect(recorded).toEqual(["done:a", "undone:a"]);
  });

  it("ignores state arriving from the other window", () => {
    const { store, recorded } = setup();
    store.dispatch(hydrate(list([["a", true]])));
    expect(recorded).toEqual([]);
  });
});
