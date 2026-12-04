For tasks that will take many steps (refactors, migrations, multi-file
changes), work in a way that survives interruption:

- **Write the plan down first.** Use the todo list tool to break the task
  into steps before touching code. One item per verifiable unit of work.
- **Keep one item in progress.** Mark a step done only when its check
  passed, then move to the next.
- **Leave the tree buildable.** Never end a step with the code half-edited
  and uncompilable; finish the edit or revert it.
- **Report progress on long runs.** A brief line when a step completes,
  not a stream of updates.
- **If you run out of context or the session ends**, the todo list and the
  working tree are the handoff: the next session reads them and continues.
